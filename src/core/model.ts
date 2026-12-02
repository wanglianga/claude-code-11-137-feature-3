// 场景模型：持有 ProjectData，所有格写入都经过批量提交。
// 模型只保存地形身份；接头掩码在渲染/检查时由 masks.computeMask 现算。

import type {
  CellChange,
  LayerData,
  MappingEntry,
  ProjectData,
  RegionRect,
  TerrainDef,
} from './types';
import { cellKey, parseCellKey } from './coords';

let uidCounter = 0;
/** 生成工程/图层 id；优先用平台 crypto，测试环境回退计数器。 */
export function uid(prefix = 'id'): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === 'function') {
    return `${prefix}_${c.randomUUID()}`;
  }
  uidCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${uidCounter}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function createLayer(name: string, cells: Record<string, string> = {}): LayerData {
  return { id: uid('layer'), name, visible: true, opacity: 1, cells };
}

export class SceneModel {
  data: ProjectData;

  constructor(data: ProjectData) {
    this.data = data;
  }

  get id(): string {
    return this.data.id;
  }

  getLayer(layerId: string): LayerData | undefined {
    return this.data.layers.find((l) => l.id === layerId);
  }

  requireLayer(layerId: string): LayerData {
    const layer = this.getLayer(layerId);
    if (!layer) throw new Error(`图层不存在: ${layerId}`);
    return layer;
  }

  getTerrain(terrainId: string): TerrainDef | undefined {
    return this.data.terrains.find((t) => t.id === terrainId);
  }

  /** 读取某层某格的地形身份（不存在返回 null）。 */
  getCell(layerId: string, x: number, y: number): string | null {
    return this.requireLayer(layerId).cells[cellKey(x, y)] ?? null;
  }

  /**
   * 批量提交最终格集合。
   * @param targets key -> 地形身份或 null（擦除）
   * @returns 实际发生变化的 CellChange 列表（用于撤销栈与脏块规划）
   *
   * 先对整个集合做 diff（形成最终结果），再统一写入；
   * 调用方随后应使用 affectedChunkKeys(layerId, changes 坐标) 刷新块。
   */
  commitBatch(
    layerId: string,
    targets: Map<string, string | null>,
  ): CellChange[] {
    const layer = this.requireLayer(layerId);
    const changes: CellChange[] = [];
    for (const [key, after] of targets) {
      const { x, y } = parseCellKey(key);
      const before = layer.cells[key] ?? null;
      if (before === after) continue;
      if (after === null) {
        delete layer.cells[key];
      } else {
        layer.cells[key] = after;
      }
      changes.push({ layerId, x, y, before, after });
    }
    if (changes.length > 0) {
      this.data.updatedAt = nowIso();
    }
    return changes;
  }

  /** 删除若干格（撤销到空格）。 */
  applyChanges(changes: ReadonlyArray<CellChange>, direction: 'undo' | 'redo'): void {
    for (const ch of changes) {
      const layer = this.requireLayer(ch.layerId);
      const value = direction === 'undo' ? ch.before : ch.after;
      const key = cellKey(ch.x, ch.y);
      if (value === null) {
        delete layer.cells[key];
        if (layer.phases) delete layer.phases[key];
      } else {
        layer.cells[key] = value;
      }
    }
    if (changes.length > 0) this.data.updatedAt = nowIso();
  }

  /** 读取某格整数相位偏移（缺省 0）。 */
  getPhase(layerId: string, x: number, y: number): number {
    const ph = this.requireLayer(layerId).phases?.[cellKey(x, y)];
    return typeof ph === 'number' && Number.isSafeInteger(ph) ? ph : 0;
  }

  /** 设置某格整数相位偏移；设为 0 时删除该键（保持数据精简）。 */
  setPhase(layerId: string, x: number, y: number, phase: number): void {
    const layer = this.requireLayer(layerId);
    if (!Number.isSafeInteger(phase)) throw new Error(`相位偏移必须是整数: ${String(phase)}`);
    const key = cellKey(x, y);
    if (phase === 0) {
      if (layer.phases) delete layer.phases[key];
    } else {
      if (!layer.phases) layer.phases = {};
      layer.phases[key] = phase;
    }
    this.data.updatedAt = nowIso();
  }

  // ---- 图层结构操作 ----

  addLayer(name: string): LayerData {
    const layer = createLayer(name);
    this.data.layers.push(layer);
    this.data.updatedAt = nowIso();
    return layer;
  }

  removeLayer(layerId: string): void {
    const i = this.data.layers.findIndex((l) => l.id === layerId);
    if (i < 0) return;
    this.data.layers.splice(i, 1);
    this.data.updatedAt = nowIso();
  }

  /** 移动图层顺序；delta=-1 向底层（数组前移），+1 向顶层。 */
  moveLayer(layerId: string, delta: -1 | 1): boolean {
    const i = this.data.layers.findIndex((l) => l.id === layerId);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= this.data.layers.length) return false;
    const [l] = this.data.layers.splice(i, 1);
    this.data.layers.splice(j, 0, l);
    this.data.updatedAt = nowIso();
    return true;
  }

  duplicateLayer(layerId: string): LayerData | null {
    const src = this.getLayer(layerId);
    if (!src) return null;
    const copy: LayerData = {
      ...src,
      id: uid('layer'),
      name: `${src.name} 副本`,
      cells: { ...src.cells },
      ...(src.phases ? { phases: { ...src.phases } } : {}),
    };
    const i = this.data.layers.indexOf(src);
    this.data.layers.splice(i + 1, 0, copy);
    this.data.updatedAt = nowIso();
    return copy;
  }

  // ---- 地形 / 映射 ----

  addTerrain(def: TerrainDef): void {
    this.data.terrains.push(def);
    this.data.updatedAt = nowIso();
  }

  /** 修改某个掩码位对应的图集索引（静态项）；返回是否命中。 */
  setMappingEntry(terrainId: string, mask: number, atlasIndex: number): boolean {
    const t = this.getTerrain(terrainId);
    if (!t || mask < 0 || mask > 15) return false;
    t.mapping[mask] = atlasIndex;
    this.data.updatedAt = nowIso();
    return true;
  }

  /** 修改某个掩码位对应的映射项（索引或动画片段）；返回是否命中。 */
  setMapping(terrainId: string, mask: number, entry: MappingEntry): boolean {
    const t = this.getTerrain(terrainId);
    if (!t || mask < 0 || mask > 15) return false;
    t.mapping[mask] = entry;
    this.data.updatedAt = nowIso();
    return true;
  }

  // ---- 时间位置 ----

  get timeTick(): number {
    return this.data.timeTick ?? 0;
  }

  set timeTick(v: number) {
    this.data.timeTick = Number.isSafeInteger(v) ? v : 0;
  }

  get timePlaying(): boolean {
    return this.data.timePlaying ?? true;
  }

  set timePlaying(v: boolean) {
    this.data.timePlaying = v;
  }

  /** 替换整个图集（元信息 + dataURL）。 */
  replaceAtlas(atlas: ProjectData['atlas']): void {
    this.data.atlas = atlas;
    this.data.updatedAt = nowIso();
  }

  // ---- 范围与统计 ----

  /** 所有图层全部格的整数包围盒（不存在时返回 null）。 */
  contentBounds(): { minX: number; minY: number; maxX: number; maxY: number } | null {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const layer of this.data.layers) {
      for (const key of Object.keys(layer.cells)) {
        const { x, y } = parseCellKey(key);
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    if (!Number.isFinite(minX)) return null;
    return { minX, minY, maxX, maxY };
  }

  /** 把用户给的矩形归一化为 w/h 正整数形式。 */
  static normalizeRect(r: { x: number; y: number; w: number; h: number }): RegionRect | null {
    const w = Math.floor(r.w);
    const h = Math.floor(r.h);
    if (!Number.isInteger(r.x) || !Number.isInteger(r.y) || w <= 0 || h <= 0) return null;
    return { x: r.x, y: r.y, w, h };
  }

  cellCount(): number {
    return this.data.layers.reduce((n, l) => n + Object.keys(l.cells).length, 0);
  }
}
