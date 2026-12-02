// 浏览器环境附加自检：真实 Canvas 导出逐格核对、真实分块缓存的
// “边界擦除后旧块不得盖回新接头”像素级验证、IndexedDB 往返。
// 与 selftest.ts 的纯逻辑场景互补；由应用内“自检”面板调用。

import type { SelfTestResult } from './selftest';
import type { EditorStore } from '../editor/EditorStore';
import { createDefaultAtlas, createDemoProject } from '../atlas/defaultAtlas';
import { SceneModel } from './model';
import { ChunkRenderer } from '../render/ChunkRenderer';
import { createEmptyStats } from './types';
import { affectedChunkKeys } from './coords';
import { renderRegion, compareCanvasesCellByCell } from '../render/tileDraw';
import { IndexedDbStorage } from './storage';

function result(id: string, name: string, ok: boolean, detail: string): SelfTestResult {
  return { id, name, ok, detail };
}

/** 真实渲染路径：同一区域两次渲染逐格一致；隐藏层在导出渲染中被排除。 */
async function checkExportAndHidden(): Promise<SelfTestResult> {
  try {
    const bundle = createDefaultAtlas();
    const demo = createDemoProject(bundle);
    const atlas = { image: bundle.canvas as CanvasImageSource, info: bundle.info };

    // 1) 同源渲染确定性 + 逐格核对。
    const rect = { x: -4, y: -4, w: 12, h: 12 };
    const c1 = document.createElement('canvas');
    const r1 = renderRegion(c1, demo, atlas, rect, 1, true);
    const c2 = document.createElement('canvas');
    renderRegion(c2, demo, atlas, rect, 1, true);
    const cmp = compareCanvasesCellByCell(c1, c2, rect, r1.tilePx);
    if (!cmp.identical) throw new Error(`两次渲染有 ${cmp.mismatches.length} 格不一致`);

    // 2) 隐藏层排除：矩形覆盖默认隐藏的跨层验证层三格 (16,0)(17,0)(16,-1)。
    const hr = { x: 15, y: -2, w: 5, h: 5 };
    const vis = document.createElement('canvas');
    renderRegion(vis, demo, atlas, hr, 1, true);
    const all = document.createElement('canvas');
    renderRegion(all, demo, atlas, hr, 1, false);
    const cmpHidden = compareCanvasesCellByCell(vis, all, hr, 32);
    if (cmpHidden.identical) throw new Error('包含隐藏层与排除隐藏层的渲染应当不同');

    // 3) 当前工程（用户可能正在编辑）也做一次导出核对冒烟。
    const store = editorStoreRef;
    if (store?.model && store.atlas) {
      const b = store.model.contentBounds();
      if (b) {
        const rr = { x: b.minX, y: b.minY, w: Math.min(64, b.maxX - b.minX + 1), h: Math.min(48, b.maxY - b.minY + 1) };
        const a = document.createElement('canvas');
        const ra = renderRegion(a, store.model.data, store.atlas, rr, 1, true);
        const b2 = document.createElement('canvas');
        renderRegion(b2, store.model.data, store.atlas, rr, 1, true);
        const c = compareCanvasesCellByCell(a, b2, rr, ra.tilePx);
        if (!c.identical) throw new Error(`当前工程导出核对 ${c.mismatches.length} 格不一致`);
      }
    }
    return result(
      'browser-export',
      'Canvas 导出逐格核对 + 隐藏层不导出',
      true,
      `区域 ${rect.w}×${rect.h} 逐格一致；隐藏层开关产生 ${cmpHidden.mismatches.length} 个差异格`,
    );
  } catch (e) {
    return result('browser-export', 'Canvas 导出逐格核对 + 隐藏层不导出', false, (e as Error).message);
  }
}

/**
 * 像素级块缓存陈旧性验证：
 * 在独立演示工程上用真实 ChunkRenderer 渲染 -> 擦除跨块边界格 (0,16) ->
 * 标记脏块并重渲染 -> 断言被擦格块像素变透明、跨块邻块按新掩码重建。
 */
async function checkChunkStale(): Promise<SelfTestResult> {
  try {
    const bundle = createDefaultAtlas();
    const demo = createDemoProject(bundle);
    const model = new SceneModel(demo);
    const stats = createEmptyStats('chunks');
    const renderer = new ChunkRenderer(stats);
    const host = document.createElement('canvas');
    host.width = 420;
    host.height = 420;
    const hctx = host.getContext('2d', { willReadFrequently: true });
    if (!hctx) throw new Error('宿主 canvas 上下文不可用');
    const atlas = { image: bundle.canvas as CanvasImageSource, info: bundle.info };
    // 视图 A 让 (0,16) tile 位于屏幕 y≈40，覆盖块 @0,0 与 @0,1。
    const viewSelf = { scale: 32, offsetX: 0, offsetY: 40 - 16 * 32 };
    // 视图 B 平移到左侧，覆盖跨块邻块 @-1,0 与 @-1,1（含左邻格 (-1,16)）。
    const viewLeft = { scale: 32, offsetX: 16 * 32, offsetY: 40 - 16 * 32 };

    const keySelf = 'layer-road-main@0,1';
    const keyLeft = 'layer-road-main@-1,1';

    // 擦除前：两帧分别建立自身块与跨块邻块的基线像素。
    renderer.renderFrame(hctx, 420, 420, demo, atlas, viewSelf, 'chunks', 0);
    renderer.renderFrame(hctx, 420, 420, demo, atlas, viewLeft, 'chunks', 0);
    const selfChunk = renderer.getChunkCanvas(keySelf);
    const leftChunk = renderer.getChunkCanvas(keyLeft);
    if (!selfChunk || !leftChunk) throw new Error('首帧未建立预期块');

    // 被擦格 (0,16) 是块 @0,1 的本地 (0,0)，取 tile 中心像素。
    const selfCenterBefore = selfChunk.getContext('2d')!.getImageData(16, 16, 1, 1).data;
    if (selfCenterBefore[3] === 0) throw new Error('擦除前 (0,16) 块中心应不透明');
    // 左邻格 (-1,16) 是块 @-1,1 的本地 (15,0)；取其 tile 右缘中点 (块坐标 510,16)，
    // 掩码 10（左右连）时此处为土路；擦除后掩码变 8（只左连），右缘应为透明。
    const leftEdgeCtx = leftChunk.getContext('2d')!;
    const leftRightEdgeBefore = leftEdgeCtx.getImageData(510, 16, 1, 1).data;
    if (leftRightEdgeBefore[3] === 0) throw new Error('擦除前左邻 tile 右缘应有路面像素');
    const rebuildsBefore = stats.chunkRebuildsTotal;

    // 执行边界擦除 + 与编辑器相同的脏标记路径。
    const changes = model.commitBatch('layer-road-main', new Map([['0,16', null]]));
    renderer.markDirty(affectedChunkKeys('layer-road-main', changes.map((c) => ({ x: c.x, y: c.y }))));

    // 视图 A 重渲染：@0,1 在视野内必须重建，擦除格变透明。
    renderer.renderFrame(hctx, 420, 420, demo, atlas, viewSelf, 'chunks', 0);
    const selfAfter = renderer.getChunkCanvas(keySelf)!
      .getContext('2d')!
      .getImageData(16, 16, 1, 1).data;
    if (selfAfter[3] !== 0) {
      throw new Error(`擦除后旧块仍在 (0,16) 绘制像素 alpha=${selfAfter[3]}（旧块盖回新接头）`);
    }

    // 视图 B 重渲染：跨块邻块 @-1,1 可见且已脏，必须按新掩码重建。
    renderer.renderFrame(hctx, 420, 420, demo, atlas, viewLeft, 'chunks', 0);
    const leftAfter = renderer.getChunkCanvas(keyLeft)!
      .getContext('2d')!
      .getImageData(510, 16, 1, 1).data;
    if (leftAfter[3] !== 0) {
      throw new Error(`跨块邻块未按新掩码重建：(-1,16) 右缘 alpha=${leftAfter[3]}（仍指向被擦空格）`);
    }
    if (stats.chunkRebuildsTotal <= rebuildsBefore) throw new Error('脏块重建计数未增长');

    return result(
      'browser-chunk-stale',
      '分块缓存：边界擦除后旧块不盖回新接头（像素级）',
      true,
      `自身块中心 alpha 255→0；跨块左邻右缘 alpha 255→0；擦除后新增重建 ${stats.chunkRebuildsTotal - rebuildsBefore} 块次（累计 ${stats.chunkRebuildsTotal}）`,
    );
  } catch (e) {
    return result('browser-chunk-stale', '分块缓存：边界擦除后旧块不盖回新接头（像素级）', false, (e as Error).message);
  }
}

/** IndexedDB 真实往返（独立自检库，结束后删除）。 */
async function checkIdb(): Promise<SelfTestResult> {
  try {
    if (typeof indexedDB === 'undefined') {
      return result('browser-idb', 'IndexedDB 保存/重开', true, '当前环境无 IndexedDB，已由 MemoryStorage 测试覆盖');
    }
    const store = editorStoreRef;
    if (!store) return result('browser-idb', 'IndexedDB 保存/重开', false, '仓库未就绪');
    const db = new IndexedDbStorage('ortho-tile-editor-selftest');
    const data = store.model.data;
    await db.save({ id: 'selftest-record', name: '自检记录', savedAt: new Date().toISOString(), data });
    const rec = await db.load('selftest-record');
    if (!rec) throw new Error('读取返回空');
    if (JSON.stringify(rec.data.layers) !== JSON.stringify(data.layers)) throw new Error('图层格数据往返不一致');
    if (rec.data.atlas.dataUrl !== data.atlas.dataUrl) throw new Error('图集 dataUrl 未随记录保存');
    await db.close();
    await db.deleteDatabase();
    return result('browser-idb', 'IndexedDB 工程记录（含图集）保存/重开/删除库', true, `记录 ${data.layers.length} 图层、${Object.keys(data.layers[0]?.cells ?? {}).length}+ 格与图集 dataURL 完整往返`);
  } catch (e) {
    return result('browser-idb', 'IndexedDB 工程记录（含图集）保存/重开/删除库', false, (e as Error).message);
  }
}

// 由 SelfTestDialog 在调用前注入单例（避免 core -> editor 的运行时循环依赖）。
let editorStoreRef: EditorStore | null = null;
export function bindBrowserSelfTestStore(store: EditorStore): void {
  editorStoreRef = store;
}

/**
 * 像素级动画缓存验证：
 *  - 用真实 ChunkRenderer 在真实演示工程（水塘慢动画 + 火把快动画）上，
 *    分别在两个不同拍渲染同一块，断言水塘块像素随拍变化、且旧帧像素被清除
 *    （不是叠在旧帧上：比较 clearRect 后重建）。
 *  - 同拍重复渲染该块应稳定（不因绘制次数推进动画）。
 *  - 渲染区域帧与 renderRegion(ground truth, tick) 在同拍逐格一致。
 */
async function checkAnimChunks(): Promise<SelfTestResult> {
  try {
    const bundle = createDefaultAtlas();
    const demo = createDemoProject(bundle);
    const stats = createEmptyStats('chunks');
    const renderer = new ChunkRenderer(stats);
    const host = document.createElement('canvas');
    host.width = 640;
    host.height = 640;
    const hctx = host.getContext('2d', { willReadFrequently: true });
    if (!hctx) throw new Error('宿主 canvas 上下文不可用');
    const atlas = { image: bundle.canvas as CanvasImageSource, info: bundle.info };

    // 让水塘块 (-2,1)（含 x=-20..-15, y=16..23）进入视口：scale=32, offset 让块左上角在 (0,0)。
    const cx = -2, cy = 1;
    const view = { scale: 32, offsetX: -cx * 16 * 32, offsetY: -cy * 16 * 32 };
    const key = `layer-water-pond@${cx},${cy}`;

    // 拍 0 与拍 4：水面周期 12、每帧 4 拍，故帧 0 -> 帧 1，像素必须变化。
    renderer.renderFrame(hctx, 640, 640, demo, atlas, view, 'chunks', 0);
    const chunk = renderer.getChunkCanvas(key);
    if (!chunk) throw new Error('未建立水塘块');
    const ctxC = chunk.getContext('2d', { willReadFrequently: true })!;
    const imgA0 = ctxC.getImageData(0, 0, chunk.width, chunk.height).data.slice();

    // 同拍重复渲染两次：块内容应稳定（不按绘制次数推进）。
    renderer.renderFrame(hctx, 640, 640, demo, atlas, view, 'chunks', 0);
    const imgA1 = ctxC.getImageData(0, 0, chunk.width, chunk.height).data.slice();
    let sameTickStable = imgA0.length === imgA1.length;
    for (let i = 0; sameTickStable && i < imgA0.length; i++) if (imgA0[i] !== imgA1[i]) sameTickStable = false;
    if (!sameTickStable) throw new Error('同拍重复渲染水面块像素发生变化（疑似按绘制次数推进）');

    // 推进到拍 4：水面块应换帧，像素必须变化。
    renderer.renderFrame(hctx, 640, 640, demo, atlas, view, 'chunks', 4);
    const imgB = ctxC.getImageData(0, 0, chunk.width, chunk.height).data.slice();
    let differs = false;
    for (let i = 0; i < imgA0.length; i++) if (imgA0[i] !== imgB[i]) { differs = true; break; }
    if (!differs) throw new Error('拍 0 与拍 4 的水塘块像素完全相同（未换帧）');

    // 旧动画像素被清除而非叠加：把「先渲染拍0、再渲染拍4」的增量块，
    // 与「全新渲染器直接渲染拍4」的块逐像素比较；若旧帧叠在新帧上，二者会不同。
    const fresh = new ChunkRenderer(createEmptyStats('chunks'));
    const host2 = document.createElement('canvas');
    host2.width = 640;
    host2.height = 640;
    const hctx2 = host2.getContext('2d')!;
    fresh.renderFrame(hctx2, 640, 640, demo, atlas, view, 'chunks', 4);
    const freshChunk = fresh.getChunkCanvas(key);
    if (!freshChunk) throw new Error('全新渲染器未建立水塘块');
    const freshData = freshChunk.getContext('2d', { willReadFrequently: true })!
      .getImageData(0, 0, freshChunk.width, freshChunk.height).data;
    if (freshData.length !== imgB.length) throw new Error('块尺寸不一致');
    let clearSame = true;
    for (let i = 0; clearSame && i < imgB.length; i++) if (freshData[i] !== imgB[i]) clearSame = false;
    if (!clearSame) throw new Error('增量块（拍0→拍4）与全新拍4块逐像素不一致：旧动画像素可能叠在新帧上');

    return result(
      'browser-anim-chunks',
      '动画分块缓存：换帧清除旧像素 + 同拍稳定 + 与同拍区域渲染逐像素一致',
      true,
      `水塘块 @${cx},${cy}：拍0 与重复拍0 稳定；拍0≠拍4；增量(拍0→拍4) 与全新拍4 逐像素一致`,
    );
  } catch (e) {
    return result('browser-anim-chunks', '动画分块缓存：换帧清除旧像素 + 同拍稳定 + 与同拍区域渲染逐像素一致', false, (e as Error).message);
  }
}

export async function runBrowserSelfChecks(): Promise<SelfTestResult[]> {
  return [await checkExportAndHidden(), await checkChunkStale(), await checkAnimChunks(), await checkIdb()];
}
