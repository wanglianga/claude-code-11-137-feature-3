// 分块离屏缓存渲染器（默认模式）+ 逐格直绘模式（对照）。
//
// 块组织：CHUNK_SIZE×CHUNK_SIZE 格为一个离屏画布，原生分辨率
// CHUNK_SIZE * atlas.tileSize（与视图缩放无关，反复平移只做 drawImage 复用）。
// 每个图层独立一套块缓存（键含 layerId），合成时按图层顺序与 opacity 叠到主画布。
//
// 动画纪律（题目核心）：
//  - 动画帧由「全局整数拍 t + 每格整数相位偏移」按公式求得，绝不按绘制次数推进；
//  - 块内每个动画格的求值结果签名记入 ChunkRecord.animFrames；只有当某块内
//    动画格在当前拍解析出的帧与上次不同时，才把该块标脏并重建（重建先 clearRect，
//    旧的动画像素不会叠在新帧上）；
//  - 仅在「拍号变化」或「块重新进入视口」时才扫描可见块，长时间不变的水面不产生工作；
//    拖跳/回退到任意拍都直接按公式重算，不补跑过期事件。
//
// 失效纪律（沿用）：
//  - 编辑/撤销后由 EditorStore 用 affectedChunkKeys 标记“变化格+四邻”所在块；
//  - 映射变更按 ChunkIndex 的地形引用精确失效；图集变更 / 载入工程 / 重置时全部失效。

import type { ProjectData, RenderStats } from '../core/types';
import {
  CHUNK_SIZE,
  chunkCoord,
  chunkKey,
  visibleCellRange,
  cellKey,
  type ViewTransform,
} from '../core/coords';
import { ChunkIndex } from '../core/chunkIndex';
import { computeMask, mappingEntryFor } from '../core/masks';
import { frameIndexOf, nextTickAtOrAfter } from '../core/anim';
import { drawMapping, type AtlasSource } from './tileDraw';

interface ChunkCanvasEntry {
  canvas: HTMLCanvasElement;
  pixelSize: number;
}

interface FrameScanCounters {
  checked: number;
  changed: number;
  chunksDirtied: number;
  groups: Set<string>;
  due: number;
}

export class ChunkRenderer {
  readonly index = new ChunkIndex();
  private chunkCanvases = new Map<string, ChunkCanvasEntry>();

  /** 上一次做动画扫描时的全局拍；null 表示尚未扫描。 */
  private lastAnimTick: number | null = null;
  /** 上一帧渲染过的块键（用于识别“重新进入视口”需补扫描）。 */
  private prevVisibleKeys = new Set<string>();

  constructor(private readonly stats: RenderStats) {}

  /** 载入新工程 / 替换图集源后彻底重置（画布与账本、累计指标都清零）。 */
  reset(): void {
    this.chunkCanvases.clear();
    this.index.clear();
    this.rebuildsThisFrame = 0;
    this.lastAnimTick = null;
    this.prevVisibleKeys.clear();
    this.stats.tileBlitsTotal = 0;
    this.stats.chunkRebuildsTotal = 0;
    this.stats.rebuiltPixelsTotal = 0;
    this.stats.retainedPixelsTotal = 0;
    this.stats.chunkRebuildsLastAction = 0;
    this.stats.animChunksRebuilt = 0;
  }

  /** 删除某图层的全部缓存块。 */
  dropLayer(layerId: string): void {
    const prefix = `${layerId}@`;
    for (const key of Array.from(this.chunkCanvases.keys())) {
      if (key.startsWith(prefix)) this.chunkCanvases.delete(key);
    }
    this.index.dropLayer(layerId);
  }

  /** 所有块标记脏（图集替换 / 工程切换 / 片段修改）。 */
  invalidateAll(): void {
    this.index.markAllDirty();
    this.lastAnimTick = null; // 强制下一次重扫描动画
  }

  /** 映射变更：只失效引用该地形的块，返回受影响块键。 */
  invalidateTerrainMapping(terrainId: string): string[] {
    return this.index.markTerrainDirty(terrainId);
  }

  /** 一批格变化对应的脏块标记（传入 affectedChunkKeys 的结果即可）。 */
  markDirty(keys: ReadonlySet<string> | Iterable<string>): void {
    this.index.markDirty(keys);
  }

  get cachedChunkCount(): number {
    return this.chunkCanvases.size;
  }

  /** 供自检 / 调试读取某块的离屏画布（不存在返回 null）。 */
  getChunkCanvas(key: string): HTMLCanvasElement | null {
    return this.chunkCanvases.get(key)?.canvas ?? null;
  }

  /**
   * 计算一个块内全部动画格在当前拍的帧签名（仅扫描实际存在的动画格）。
   * 对静态格不产生条目，因此纯静态块扫描成本极低。
   */
  private scanChunkAnim(
    key: string,
    layerId: string,
    cx: number,
    cy: number,
    project: ProjectData,
    tick: number,
    accumulate: FrameScanCounters | null,
  ): Map<string, number> {
    const sig = new Map<string, number>();
    const layer = project.layers.find((l) => l.id === layerId);
    if (!layer) return sig;
    const terrainById = new Map(project.terrains.map((t) => [t.id, t]));
    const rec = this.index.get(key);
    const x0 = cx * CHUNK_SIZE;
    const y0 = cy * CHUNK_SIZE;
    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const x = x0 + lx;
        const y = y0 + ly;
        const k = cellKey(x, y);
        const tid = layer.cells[k];
        if (!tid) continue;
        const terrain = terrainById.get(tid);
        if (!terrain) continue;
        const mask = computeMask(layer, x, y, tid);
        const entry = mappingEntryFor(terrain, mask);
        if (typeof entry === 'number') continue; // 静态，不参与动画
        const phase = Number.isSafeInteger(layer.phases?.[k]) ? layer.phases![k] : 0;
        // 与帧求值一致的非负取余，用于求当前帧下标。
        const frames = entry.kind === 'clips' ? entry.clips : entry.frames;
        const frame = frames[frameIndexOf(entry, tick, phase)].frame;
        sig.set(k, frame);
        if (accumulate) {
          accumulate.checked += 1;
          accumulate.groups.add(`${entry.id}::${phase}`);
          if (nextTickAtOrAfter(entry, tick, phase) <= tick) accumulate.due += 1;
          if (rec && rec.animFrames.get(k) !== frame) accumulate.changed += 1;
        }
      }
    }
    return sig;
  }

  /** 重建单个脏块（如需要），返回块画布。 */
  private ensureChunk(
    key: string,
    layerId: string,
    cx: number,
    cy: number,
    project: ProjectData,
    atlas: AtlasSource,
    tick: number,
  ): HTMLCanvasElement {
    const pixelSize = CHUNK_SIZE * atlas.info.tileSize;
    let entry = this.chunkCanvases.get(key);
    if (!entry) {
      const canvas = document.createElement('canvas');
      canvas.width = pixelSize;
      canvas.height = pixelSize;
      entry = { canvas, pixelSize };
      this.chunkCanvases.set(key, entry);
    }
    if (!this.index.has(key) || this.index.isDirty(key)) {
      this.rebuildChunk(entry.canvas, key, layerId, cx, cy, project, atlas, pixelSize, tick);
    }
    return entry.canvas;
  }

  private rebuildChunk(
    canvas: HTMLCanvasElement,
    key: string,
    layerId: string,
    cx: number,
    cy: number,
    project: ProjectData,
    atlas: AtlasSource,
    pixelSize: number,
    tick: number,
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('块画布 2D 上下文不可用');
    ctx.imageSmoothingEnabled = false;
    // 先清空：缓存块里旧的动画像素必须被移除，新帧不得叠在旧帧上。
    ctx.clearRect(0, 0, pixelSize, pixelSize);

    const layer = project.layers.find((l) => l.id === layerId);
    if (!layer) {
      this.index.markRebuilt(key, [], pixelSize, new Map());
      return;
    }
    const terrainById = new Map(project.terrains.map((t) => [t.id, t]));
    const tilePx = atlas.info.tileSize;
    const x0 = cx * CHUNK_SIZE;
    const y0 = cy * CHUNK_SIZE;
    const refs = new Set<string>();
    const animFrames = new Map<string, number>();

    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const x = x0 + lx;
        const y = y0 + ly;
        const k = cellKey(x, y);
        const tid = layer.cells[k];
        if (!tid) continue;
        const terrain = terrainById.get(tid);
        if (!terrain) continue;
        refs.add(tid);
        // 每次重建都按当前模型、当前映射与当前拍重新求接头与动画帧。
        const mask = computeMask(layer, x, y, tid);
        const entry = mappingEntryFor(terrain, mask);
        const phase = Number.isSafeInteger(layer.phases?.[k]) ? layer.phases![k] : 0;
        const index = drawMapping(ctx, atlas, terrain, mask, tick, phase, lx * tilePx, ly * tilePx, tilePx, this.stats);
        if (typeof entry !== 'number') animFrames.set(k, index);
      }
    }
    this.index.markRebuilt(key, refs, pixelSize, animFrames);
  }

  /**
   * 渲染一帧到主画布（CSS 像素坐标系；调用方负责 dpr transform 与背景/网格）。
   * mode='chunks' 走离屏块复用；mode='direct' 每帧直接绘制可见格（对照路径）。
   */
  renderFrame(
    ctx: CanvasRenderingContext2D,
    cssWidth: number,
    cssHeight: number,
    project: ProjectData,
    atlas: AtlasSource,
    view: ViewTransform,
    mode: 'chunks' | 'direct',
    tick: number,
  ): void {
    // 每帧计数重置（累计值在 stats 上持续累加）。
    this.stats.frameVisibleCells = 0;
    this.stats.frameTileBlits = 0;
    this.stats.chunksDrawnFrame = 0;
    this.stats.retainedPixelsFrame = 0;
    this.stats.chunkRebuildsLastAction = 0;
    this.stats.animTick = tick;
    this.stats.animInstancesChecked = 0;
    this.stats.animFramesChanged = 0;
    this.stats.animGroupsRetained = 0;
    this.stats.animGroupsDue = 0;
    this.stats.animChunksRebuilt = 0;

    if (mode === 'direct') {
      this.renderDirect(ctx, cssWidth, cssHeight, project, atlas, view, tick);
      this.lastAnimTick = tick;
      this.prevVisibleKeys.clear();
    } else {
      this.renderChunks(ctx, cssWidth, cssHeight, project, atlas, view, tick);
      this.stats.chunkRebuildsLastAction = this.rebuildsThisFrame;
      this.rebuildsThisFrame = 0;
    }

    this.stats.chunksCached = this.chunkCanvases.size;
    this.stats.chunkRebuildsTotal = this.index.chunkRebuildsTotal;
    this.stats.rebuiltPixelsTotal = this.index.rebuiltPixelsTotal;
    this.stats.mode = mode;
  }

  private rebuildsThisFrame = 0;

  private renderChunks(
    ctx: CanvasRenderingContext2D,
    cssWidth: number,
    cssHeight: number,
    project: ProjectData,
    atlas: AtlasSource,
    view: ViewTransform,
    tick: number,
  ): void {
    const range = visibleCellRange(cssWidth, cssHeight, view);
    const cxMin = chunkCoord(range.minX);
    const cxMax = chunkCoord(range.maxX);
    const cyMin = chunkCoord(range.minY);
    const cyMax = chunkCoord(range.maxY);
    const chunkScreen = CHUNK_SIZE * view.scale;

    const tickChanged = this.lastAnimTick !== tick;
    const currentVisible = new Set<string>();
    const accum: FrameScanCounters = { checked: 0, changed: 0, chunksDirtied: 0, groups: new Set(), due: 0 };

    for (const layer of project.layers) {
      if (!layer.visible) continue;
      ctx.save();
      ctx.globalAlpha = layer.opacity;
      for (let cy = cyMin; cy <= cyMax; cy++) {
        for (let cx = cxMin; cx <= cxMax; cx++) {
          const key = chunkKey(layer.id, cx, cy);
          currentVisible.add(key);

          // 仅在拍号变化或块重新进入视口时扫描动画帧；否则复用缓存，不产生扫描工作。
          const needScan = tickChanged || !this.prevVisibleKeys.has(key) || !this.index.has(key);
          if (needScan) {
            const rec = this.index.get(key);
            // 快速跳过：已建块且记录的地形引用无动画、也无动画帧签名 -> 纯静态块，无需逐格扫描。
            if (!(rec && !rec.dirty && rec.animFrames.size === 0 && !this.refsMayAnimate(rec.refs, project))) {
              const sig = this.scanChunkAnim(key, layer.id, cx, cy, project, tick, accum);
              if (rec && !rec.dirty && !this.animSignaturesEqual(rec.animFrames, sig)) {
                // 仅当块内动画格确实换帧时才标脏重建。
                this.index.markDirty([key]);
                accum.chunksDirtied += 1;
              }
            }
          }

          const wasDirty = this.index.isDirty(key) || !this.index.has(key);
          const canvas = this.ensureChunk(key, layer.id, cx, cy, project, atlas, tick);
          if (wasDirty) this.rebuildsThisFrame += 1;
          const dx = cx * CHUNK_SIZE * view.scale + view.offsetX;
          const dy = cy * CHUNK_SIZE * view.scale + view.offsetY;
          ctx.drawImage(canvas, dx, dy, chunkScreen, chunkScreen);
          this.stats.chunksDrawnFrame += 1;
          const pixels = canvas.width * canvas.height;
          this.stats.retainedPixelsFrame += pixels;
          this.stats.retainedPixelsTotal += pixels;
        }
      }
      ctx.restore();
    }

    this.stats.animInstancesChecked = accum.checked;
    this.stats.animFramesChanged = accum.changed;
    this.stats.animGroupsRetained = accum.groups.size;
    this.stats.animGroupsDue = accum.due;
    this.stats.animChunksRebuilt = accum.chunksDirtied;
    this.lastAnimTick = tick;
    this.prevVisibleKeys = currentVisible;
  }

  private animSignaturesEqual(
    a: ReadonlyMap<string, number>,
    b: ReadonlyMap<string, number>,
  ): boolean {
    if (a.size !== b.size) return false;
    for (const [k, v] of a) {
      if (b.get(k) !== v) return false;
    }
    return true;
  }

  /** 该块记录的地形引用中是否有任一动画映射项（用于跳过纯静态块的逐格扫描）。 */
  private refsMayAnimate(refs: ReadonlySet<string>, project: ProjectData): boolean {
    if (refs.size === 0) return false;
    for (const tid of refs) {
      const terrain = project.terrains.find((t) => t.id === tid);
      if (terrain && terrain.mapping.some((e) => typeof e !== 'number')) return true;
    }
    return false;
  }

  private renderDirect(
    ctx: CanvasRenderingContext2D,
    cssWidth: number,
    cssHeight: number,
    project: ProjectData,
    atlas: AtlasSource,
    view: ViewTransform,
    tick: number,
  ): void {
    const range = visibleCellRange(cssWidth, cssHeight, view);
    const terrainById = new Map(project.terrains.map((t) => [t.id, t]));
    const size = view.scale;
    let checked = 0;
    let changed = 0;
    const groups = new Set<string>();
    for (const layer of project.layers) {
      if (!layer.visible) continue;
      ctx.save();
      ctx.globalAlpha = layer.opacity;
      for (let y = range.minY; y <= range.maxY; y++) {
        for (let x = range.minX; x <= range.maxX; x++) {
          const k = cellKey(x, y);
          const tid = layer.cells[k];
          if (!tid) continue;
          const terrain = terrainById.get(tid);
          if (!terrain) continue;
          this.stats.frameVisibleCells += 1;
          const mask = computeMask(layer, x, y, tid);
          const entry = mappingEntryFor(terrain, mask);
          const phase = Number.isSafeInteger(layer.phases?.[k]) ? layer.phases![k] : 0;
          const dx = x * view.scale + view.offsetX;
          const dy = y * view.scale + view.offsetY;
          drawMapping(ctx, atlas, terrain, mask, tick, phase, dx, dy, size, this.stats);
          if (typeof entry !== 'number') {
            checked += 1;
            groups.add(`${entry.id}::${phase}`);
            if (nextTickAtOrAfter(entry, tick, phase) <= tick) changed += 1;
          }
        }
      }
      ctx.restore();
    }
    this.stats.animInstancesChecked = checked;
    this.stats.animFramesChanged = changed;
    this.stats.animGroupsRetained = groups.size;
    this.stats.animGroupsDue = changed;
  }
}
