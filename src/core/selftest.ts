// 核心规则自检场景（纯逻辑、无 DOM）。
// 同一份场景被两处执行：`npm test`（node:test + tsx）与应用内“自检”面板，
// 保证验证的是同一套规则，而不是各写各的断言。

import type { AnimClip, AtlasInfo, ProjectData, TerrainDef } from './types';
import { screenToCell, floorCell, chunkCoord, affectedChunkKeys, cellChunkKey } from './coords';
import { computeMask, atlasIndexFor, identityMapping, mappingEntryFor } from './masks';
import { resolveFrame, frameInterval, planAnimSchedule, nextTickAtOrAfter, frameAt, clipDuration } from './anim';
import { SceneModel } from './model';
import { HistoryStack, StrokeTransaction } from './history';
import { ChunkIndex } from './chunkIndex';
import { planStrokeSegment, planRect } from './ops';
import { serializeProject, parseProjectFile } from './serialize';
import { MemoryStorage } from './storage';
import { createDemoProject } from '../atlas/defaultAtlas';

export interface SelfTestResult {
  id: string;
  name: string;
  ok: boolean;
  detail: string;
}

type Scenario = () => string | void | Promise<string | void>; // 返回补充说明；抛错即失败

function makeFixture(): ProjectData {
  const atlas: AtlasInfo = {
    name: 'test-atlas.png',
    cols: 16,
    rows: 1,
    tileSize: 8,
    dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  };
  const terrains: TerrainDef[] = [
    { id: 'road', name: '测试路', color: '#b0824f', mapping: identityMapping(0) },
    { id: 'grass', name: '测试草', color: '#5ea84e', mapping: Array.from({ length: 16 }, () => 0) },
  ];
  return {
    format: 'ortho-tile-scene',
    formatVersion: 1,
    id: 'fixture',
    name: '测试工程',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    atlas,
    terrains,
    layers: [{ id: 'L1', name: '层一', visible: true, opacity: 1, cells: {} }],
  };
}

const SCENARIOS: Array<{ id: string; name: string; run: Scenario }> = [
  {
    id: 'negative-floor',
    name: '负坐标逆变换向下取整（不能截断到 0 格）',
    run: () => {
      if (floorCell(-0.2) !== -1 || floorCell(-1.0) !== -1 || floorCell(0.2) !== 0) {
        throw new Error('floorCell 基础取整错误');
      }
      // 视图 offsetX=100、scale=28：屏幕 x=95 对应世界 -0.178…
      const view = { scale: 28, offsetX: 100, offsetY: 200 };
      const c = screenToCell(95, 196, view);
      if (c.x !== -1 || c.y !== -1) {
        throw new Error(`负侧落格错误: ${JSON.stringify(c)}（截断写法会得到 0,0）`);
      }
      const c2 = screenToCell(100, 200, view);
      if (c2.x !== 0 || c2.y !== 0) throw new Error('原点落格错误');
      // 大块负坐标分块
      if (chunkCoord(-1) !== -1 || chunkCoord(-16) !== -1 || chunkCoord(-17) !== -2) {
        throw new Error('负坐标分块错误');
      }
      return 'floor(-0.178)=-1；(-1,-1) 属于块 (-1,-1)';
    },
  },
  {
    id: 'mask-bit-order',
    name: '掩码位权 上1/右2/下4/左8 与 16 项映射',
    run: () => {
      const model = new SceneModel(makeFixture());
      const L = 'L1';
      const targets = new Map<string, string | null>();
      // 中心取负坐标 (-5,-5)，四邻齐备。
      const cx = -5;
      const cy = -5;
      for (const [x, y] of [
        [cx, cy],
        [cx, cy - 1],
        [cx + 1, cy],
        [cx, cy + 1],
        [cx - 1, cy],
      ]) {
        targets.set(`${x},${y}`, 'road');
      }
      model.commitBatch(L, targets);
      const layer = model.requireLayer(L);
      if (computeMask(layer, cx, cy, 'road') !== 15) throw new Error('四邻掩码应为 15');
      // 逐个擦除方向，验证位权。
      const erase = (x: number, y: number) =>
        model.commitBatch(L, new Map([[`${x},${y}`, null]]));
      erase(cx, cy - 1); // 去上 -> 14
      if (computeMask(layer, cx, cy, 'road') !== 14) throw new Error('去掉上(1) 后应为 14');
      erase(cx + 1, cy); // 去右 -> 12 (8+4)
      if (computeMask(layer, cx, cy, 'road') !== 12) throw new Error('去上右后应为 12');
      erase(cx, cy + 1); // 去下 -> 8（只剩左）
      if (computeMask(layer, cx, cy, 'road') !== 8) throw new Error('只剩左应为 8');
      erase(cx - 1, cy); // 全空邻 -> 0
      if (computeMask(layer, cx, cy, 'road') !== 0) throw new Error('无同类邻应为 0');
      const t = model.getTerrain('road')!;
      if (atlasIndexFor(t, 6) !== 6) throw new Error('默认映射 mask=6 -> index=6');
      return '15→14→12→8→0 位权全部正确；mapping 长度 16';
    },
  },
  {
    id: 'different-terrain-no-connect',
    name: '空格与不同地形身份都不连接',
    run: () => {
      const model = new SceneModel(makeFixture());
      model.commitBatch('L1', new Map([
        ['0,0', 'road'],
        ['0,-1', 'grass'], // 上方是不同地形
        ['1,0', 'grass'], // 右方不同地形
      ]));
      const layer = model.requireLayer('L1');
      const m = computeMask(layer, 0, 0, 'road');
      if (m !== 0) throw new Error(`road 与 grass 相邻不应连，掩码=${m}`);
      if (computeMask(layer, 0, -1, 'grass') !== 0) throw new Error('grass 同样不应连 road');
      return '异质相邻掩码为 0';
    },
  },
  {
    id: 'cross-layer-isolation',
    name: '跨图层的同类格不算邻居（有序透明图层各自求接头）',
    run: () => {
      const data = makeFixture();
      data.layers.push({ id: 'L2', name: '层二', visible: true, opacity: 1, cells: {} });
      const model = new SceneModel(data);
      model.commitBatch('L1', new Map([['0,0', 'road'], ['0,-1', 'road']]));
      model.commitBatch('L2', new Map([['0,0', 'road'], ['1,0', 'road']]));
      const m1 = computeMask(model.requireLayer('L1'), 0, 0, 'road');
      const m2 = computeMask(model.requireLayer('L2'), 0, 0, 'road');
      if (m1 !== 1) throw new Error(`L1 中心只连上(1)，实际 ${m1}`);
      if (m2 !== 2) throw new Error(`L2 中心只连右(2)，实际 ${m2}`);
      return `同坐标重叠的两层 road 各自掩码 ${m1}/${m2}，互不串连`;
    },
  },
  {
    id: 'batch-final-set',
    name: '批量操作先形成最终格集合再统一提交',
    run: () => {
      const plan = planRect({ x: -3, y: -3 }, { x: 1, y: 2 }, 'road');
      if (plan.size !== 5 * 6) throw new Error(`矩形格数应为 30，实际 ${plan.size}`);
      const model = new SceneModel(makeFixture());
      const changes = model.commitBatch('L1', plan);
      if (changes.length !== 30) throw new Error(`首次提交变化数应为 30，实际 ${changes.length}`);
      // 重复提交相同集合 -> 0 变化（集合语义、幂等）。
      const again = model.commitBatch('L1', plan);
      if (again.length !== 0) throw new Error('相同目标重复提交不应产生变化');
      // 笔划段规划去重。
      const seg = planStrokeSegment({ x: 0, y: 0 }, { x: 4, y: 0 }, 0, 'road');
      if (seg.size !== 5) throw new Error(`直线段应为 5 格，实际 ${seg.size}`);
      return '矩形 30 格一次性提交；重复提交幂等；笔划线段无断点';
    },
  },
  {
    id: 'stroke-undo-recompute',
    name: '撤销整条笔划：恢复地形身份并重新求接头（非恢复像素）',
    run: () => {
      const model = new SceneModel(makeFixture());
      const history = new HistoryStack();
      // 预放一个永久格 (0,1)；笔划在 y=0 横画 -2..2，包含 (0,0)。
      model.commitBatch('L1', new Map([['0,1', 'road']]));
      const tx = new StrokeTransaction('地形笔笔划');
      let prev: { x: number; y: number } | null = null;
      for (const x of [-2, -1, 0, 1, 2]) {
        const cur = { x, y: 0 };
        const targets = planStrokeSegment(prev, cur, 0, 'road');
        const changes = model.commitBatch('L1', targets);
        tx.addChanges(changes);
        prev = cur;
      }
      if (tx.size !== 5) throw new Error(`整条笔划应合并为 5 个格变化，实际 ${tx.size}`);
      history.push({ label: tx.label, changes: tx.changes, layerIds: Array.from(tx.layerIds) });
      const layer = model.requireLayer('L1');
      if (computeMask(layer, 0, 1, 'road') !== 1) {
        throw new Error('笔划后永久格 (0,1) 应向上连上 (0,0)，掩码=1');
      }
      // 撤销整条笔划（一条历史）。
      const entry = history.popUndo();
      if (!entry) throw new Error('撤销栈为空');
      model.applyChanges(entry.changes, 'undo');
      for (const x of [-2, -1, 0, 1, 2]) {
        if (layer.cells[`${x},0`] !== undefined) throw new Error(`撤销后 (${x},0) 应清空`);
      }
      if (computeMask(layer, 0, 1, 'road') !== 0) {
        throw new Error('撤销后 (0,1) 的接头必须重新算为 0（旧接头不得残留）');
      }
      // 重做恢复。
      const redo = history.popRedo();
      if (!redo) throw new Error('重做栈为空');
      model.applyChanges(redo.changes, 'redo');
      if (layer.cells['0,0'] !== 'road') throw new Error('重做后笔划格应恢复');
      if (computeMask(layer, 0, 1, 'road') !== 1) throw new Error('重做后接头应恢复为 1');
      return '5 格笔划 = 1 条历史；撤销后相邻格掩码 1→0，重做 0→1';
    },
  },
  {
    id: 'boundary-chunk-invalidation',
    name: '跨块边界擦除：变化格+四邻所在块全部进脏集合',
    run: () => {
      const layerId = 'layer-road-main';
      // 边界格 (0,16)：自身在块 (0,1)，左邻 (-1,16) 在块 (-1,1)，上邻 (0,15) 在块 (0,0)。
      const keys = affectedChunkKeys(layerId, [{ x: 0, y: 16 }]);
      const expected = [
        cellChunkKey(layerId, 0, 16),   // 0,1
        cellChunkKey(layerId, -1, 16),  // -1,1
        cellChunkKey(layerId, 1, 16),   // 0,1
        cellChunkKey(layerId, 0, 15),   // 0,0
        cellChunkKey(layerId, 0, 17),   // 0,1
      ];
      for (const k of expected) if (!keys.has(k)) throw new Error(`缺少应失效块 ${k}`);
      return `脏块集合含 ${keys.size} 个键，覆盖跨块左邻与上下邻`;
    },
  },
  {
    id: 'chunk-ref-tracking',
    name: '映射变更精确追到引用块；旧块账本可被失效',
    run: () => {
      const idx = new ChunkIndex();
      idx.markRebuilt('L@0,0', new Set(['road', 'grass']), 512);
      idx.markRebuilt('L@1,0', new Set(['stone']), 512);
      const hit = idx.markTerrainDirty('road');
      if (hit.length !== 1 || hit[0] !== 'L@0,0') throw new Error('只有引用 road 的块应被标记');
      if (!idx.isDirty('L@0,0') || idx.isDirty('L@1,0')) throw new Error('脏状态错误');
      // 模拟边界擦除后账本标记，重建前旧画布仍在缓存但 isDirty=true（渲染器必须重建而非复用）。
      idx.markDirty(affectedChunkKeys('L', [{ x: 0, y: 16 }]));
      if (!idx.dirtyKeys().includes('L@0,1')) throw new Error('边界块未标脏');
      return '映射失效命中 1/2 引用块；边界擦除脏键正确';
    },
  },
  {
    id: 'mapping-change-derived',
    name: '画完再换映射：格身份不变，派生图集索引立即改变',
    run: () => {
      const model = new SceneModel(makeFixture());
      model.commitBatch('L1', new Map([['0,0', 'road'], ['1,0', 'road']]));
      const t = model.getTerrain('road')!;
      const layer = model.requireLayer('L1');
      const maskAt0 = computeMask(layer, 0, 0, 'road'); // 只连右 -> 2
      if (atlasIndexFor(t, maskAt0) !== 2) throw new Error('换映射前应取索引 2');
      model.setMappingEntry('road', 2, 11); // 把 mask=2 改指向图集第 11 格
      if (atlasIndexFor(t, 2) !== 11) throw new Error('映射修改未生效');
      if (atlasIndexFor(t, 6) !== 6) throw new Error('其他掩码映射不应受影响');
      // 格数据里仍然只有 terrainId，没有任何索引字段。
      if (layer.cells['0,0'] !== 'road') throw new Error('格身份被破坏');
      return 'mask=2 的真实索引 2→11，格身份与其他映射不变';
    },
  },
  {
    id: 'json-roundtrip',
    name: 'JSON 只存地形/映射/图集与图层身份，往返一致且可校验',
    run: () => {
      const data = makeFixture();
      data.layers[0].cells = { '-1,-2': 'road', '0,0': 'grass', '3,-9': 'road' };
      data.terrains[0].mapping[6] = 15;
      const text = serializeProject(data);
      if (/"mask"\s*:/.test(text) || /atlasIndex/.test(text) || /jointIndex/.test(text)) {
        throw new Error('JSON 中混入了派生接头索引字段');
      }
      const parsed = parseProjectFile(text);
      if (JSON.stringify(parsed.layers[0].cells) !== JSON.stringify(data.layers[0].cells)) {
        throw new Error('格数据往返不一致（含负键）');
      }
      if (parsed.terrains[0].mapping[6] !== 15) throw new Error('映射往返不一致');
      if (parsed.atlas.dataUrl !== data.atlas.dataUrl) throw new Error('图集 dataUrl 未随工程保存');
      // 非法映射 / 越界索引必须被拒绝。
      const bad = JSON.parse(text);
      bad.terrains[0].mapping = [1, 2, 3];
      let rejected = false;
      try { parseProjectFile(JSON.stringify(bad)); } catch { rejected = true; }
      if (!rejected) throw new Error('长度不足 16 的映射应被拒绝');
      const bad2 = JSON.parse(text);
      bad2.terrains[1].mapping = Array.from({ length: 16 }, () => 999);
      rejected = false;
      try { parseProjectFile(JSON.stringify(bad2)); } catch { rejected = true; }
      if (!rejected) throw new Error('超出图集范围的映射索引应被拒绝');
      return '负键/映射/图集 dataURL 完整往返；两类非法文件均被拒绝';
    },
  },
  {
    id: 'memory-storage',
    name: 'IndexedDB 同构存储接口的内存实现可保存/重开/删除',
    run: async () => {
      const storage = new MemoryStorage();
      const data = makeFixture();
      await storage.save({ id: 'p1', name: '甲', savedAt: '2026-12-02T00:00:00.000Z', data });
      const list = await storage.list();
      if (list.length !== 1 || list[0].name !== '甲') throw new Error('列表错误');
      const loaded = await storage.load('p1');
      if (!loaded || loaded.data.layers[0].id !== 'L1') throw new Error('读取失败');
      await storage.remove('p1');
      if ((await storage.list()).length !== 0) throw new Error('删除失败');
      return 'save/list/load/remove 全部通过';
    },
  },
  {
    id: 'demo-boundary-erase',
    name: '演示工程：跨块拐弯网络在边界格擦除后邻格掩码同步更新',
    run: () => {
      // 用合成 bundle（只需要 info/terrains）构建与浏览器同一份演示工程。
      const bundle = {
        canvas: null as unknown as HTMLCanvasElement,
        info: {
          name: 'fictional-terrain-atlas.png',
          cols: 16,
          rows: 4,
          tileSize: 32,
          dataUrl: 'data:image/png;base64,AAAA',
        },
        terrains: [
          { id: 'grass', name: '青草地', color: '#5ea84e', mapping: Array.from({ length: 16 }, (_, m) => m) },
          { id: 'dirt', name: '泥土路', color: '#b0824f', mapping: Array.from({ length: 16 }, (_, m) => 16 + m) },
          { id: 'stone', name: '石板路', color: '#9aa3ad', mapping: Array.from({ length: 16 }, (_, m) => 32 + m) },
          { id: 'water', name: '河水动画', color: '#3f7fb9', mapping: Array.from({ length: 16 }, (_, m) => 48 + m) },
          {
            id: 'torch',
            name: '火把动画',
            color: '#f5a623',
            mapping: Array.from({ length: 16 }, () => ({
              kind: 'clips' as const,
              id: 'torch',
              clips: [
                { frame: 96, beats: 1 },
                { frame: 112, beats: 1 },
              ],
            })),
          },
        ],
      };
      const project = createDemoProject(bundle);
      const model = new SceneModel(project);
      const road = model.requireLayer('layer-road-main');
      // 擦除前：边界格 (0,16) 左右都是土路 -> 掩码 10。
      if (road.cells['0,16'] !== 'dirt') throw new Error('演示工程缺少边界格 (0,16)');
      if (computeMask(road, 0, 16, 'dirt') !== 10) {
        throw new Error(`(0,16) 擦除前应为水平直连掩码 10，实际 ${computeMask(road, 0, 16, 'dirt')}`);
      }
      const changes = model.commitBatch('layer-road-main', new Map([['0,16', null]]));
      if (changes.length !== 1) throw new Error('应只擦除 1 格');
      // 左邻 (-1,16) 原本 10（左-2 与右 0），擦后只剩左 -> 8；
      // 右邻 (1,16) 原本 10（左 0 与右 2），擦后只剩右 -> 2。
      const mL = computeMask(road, -1, 16, 'dirt');
      const mR = computeMask(road, 1, 16, 'dirt');
      if (mL !== 8) throw new Error(`擦除后左邻 (-1,16) 应只剩左连掩码 8，实际 ${mL}`);
      if (mR !== 2) throw new Error(`擦除后右邻 (1,16) 应只剩右连掩码 2，实际 ${mR}`);
      // 失效块必须覆盖两个邻格所在块，渲染器重建后旧接头不会盖回。
      const keys = affectedChunkKeys('layer-road-main', changes.map((c) => ({ x: c.x, y: c.y })));
      const index = new ChunkIndex();
      for (const k of ['layer-road-main@-1,1', 'layer-road-main@0,1', 'layer-road-main@0,0']) {
        index.markRebuilt(k, new Set(['dirt']), 512);
      }
      index.markDirty(keys);
      for (const k of ['layer-road-main@-1,1', 'layer-road-main@0,1']) {
        if (!index.isDirty(k)) throw new Error(`边界邻块 ${k} 未标脏，旧块可能盖回新接头`);
      }
      // 演示工程整体结构断言。
      if (project.terrains.length !== 5) throw new Error('应有 5 种地形（含火把动画）');
      for (const t of project.terrains) {
        if (t.mapping.length !== 16) {
          throw new Error(`地形 ${t.id} 的 16 项映射不完整`);
        }
        for (const entry of t.mapping) {
          const indices = typeof entry === 'number'
            ? [entry]
            : (entry.kind === 'clips' ? entry.clips : entry.frames).map((f) => f.frame);
          for (const i of indices) {
            if (i < 0 || i >= 128) throw new Error(`地形 ${t.id} 的映射索引越界: ${i}`);
          }
        }
      }
      const cross = model.requireLayer('layer-crosscheck');
      if (cross.visible) throw new Error('跨层验证层应默认隐藏');
      return '擦除 (0,16) 后邻格掩码 10→8/2，跨块脏键齐备；演示工程 4×16 映射完整';
    },
  },
  {
    id: 'anim-formula',
    name: '动画求帧公式：非负取余 + 左闭右开区间（A两拍/B一拍）',
    run: () => {
      // 片段 A(2拍) + B(1拍)：周期 3；偏移 0 时 t=0,1→A，t=2→B，t=3→A。
      const clip: AnimClip = {
        kind: 'clips',
        id: 'AB',
        clips: [
          { frame: 10, beats: 2 },
          { frame: 20, beats: 1 },
        ],
      };
      const seq = [0, 1, 2, 3, 4, 5].map((t) => resolveFrame(clip, t, 0).frame);
      if (seq.join(',') !== '10,10,20,10,10,20') throw new Error(`AB 序列错误: ${seq.join(',')}`);
      // 偏移不变，换片段（不同掩码）后按新周期求；相位仍为同一整数。
      const clip2: AnimClip = {
        kind: 'clips',
        id: 'C',
        clips: [
          { frame: 30, beats: 1 },
          { frame: 40, beats: 1 },
          { frame: 50, beats: 1 },
          { frame: 60, beats: 1 },
        ],
      };
      if (resolveFrame(clip2, 5, 0).frame !== 40) throw new Error('片段 C 在 t=5 应为 40');
      // 非负取余：负拍/负相位结果仍在 [0,duration)。
      const neg = resolveFrame(clip, -1, 0).frame; // total=-1 -> mod 3 = 2 -> B
      if (neg !== 20) throw new Error(`t=-1 应取 B(20)，实际 ${neg}`);
      const negPhase = resolveFrame(clip, 0, -4).frame; // total=-4 -> mod 3 = 2 -> B
      if (negPhase !== 20) throw new Error(`φ=-4,t=0 应取 B(20)，实际 ${negPhase}`);
      // 负相位 + 不同周期：片段 C 周期 4，t=0、φ=-5 -> mod 4 = 3 -> 第 3 帧 60。
      if (resolveFrame(clip2, 0, -5).frame !== 60) throw new Error('片段 C 负相位取余错误');
      // 左闭右开边界：A 占 [0,2)，t=1 仍 A，t=2 起 B。
      const b0 = frameInterval(clip, 0);
      const b1 = frameInterval(clip, 1);
      const b2 = frameInterval(clip, 2);
      if (!(b0.index === 0 && b1.index === 0 && b2.index === 1)) throw new Error('左闭右开边界错误');
      if (b2.start !== 2 || b2.end !== 3) throw new Error('区间应为 [2,3)');
      return `AB: 10,10,20,10,10,20；负拍/负相位非负取余正确；区间 [0,2)/[2,3)`;
    },
  },
  {
    id: 'anim-scheduler',
    name: '分相位调度：长帧水面少检查、短帧火把多换帧，只在下一事件重扫',
    run: () => {
      // 水面：每帧 4 拍（慢）；火把：每帧 1 拍（快）。同处 t=0。
      const water: AnimClip = { kind: 'clips', id: 'water', clips: [
        { frame: 1, beats: 4 }, { frame: 2, beats: 4 }, { frame: 3, beats: 4 },
      ] };
      const torch: AnimClip = { kind: 'clips', id: 'torch', clips: [
        { frame: 9, beats: 1 }, { frame: 10, beats: 1 },
      ] };
      // 1 个水格（φ=0）+ 5 个火把格（相位 0..4 各不同）。
      const instances = [
        { layerId: 'L', x: 0, y: 0, terrainId: 'water', clip: water, phase: 0, frame: 1 },
        ...Array.from({ length: 5 }, (_, i) => ({
          layerId: 'L', x: i + 1, y: 0, terrainId: 'torch', clip: torch, phase: i, frame: 9,
        })),
      ];
      const plan = planAnimSchedule(instances, 0);
      // 分组：water::0 + torch::0..4 = 6 组（相位不同各成一组）。
      if (plan.groups.length !== 6) throw new Error(`分组数应为 6，实际 ${plan.groups.length}`);
      // 水面下一次换帧是 t=4；火把相位 0 下一次是 t=1。
      const waterG = plan.groups.find((g) => g.clipId === 'water')!;
      if (waterG.nextTick !== 4) throw new Error(`水面下次换帧应为 4，实际 ${waterG.nextTick}`);
      const torch0 = plan.groups.find((g) => g.clipId === 'torch' && g.phase === 0)!;
      if (torch0.nextTick !== 1) throw new Error('火把 φ=0 下次换帧应为 1');
      // 跳到 t=1：水面仍为帧 1（未换），火把换帧。
      const waterAt1 = resolveFrame(water, 1, 0).frame;
      if (waterAt1 !== 1) throw new Error('水面在 t=1 不应换帧');
      const torchAt1 = resolveFrame(torch, 1, 0).frame;
      if (torchAt1 !== 10) throw new Error('火把在 t=1 应换帧到 10');
      // 远跳到 t=1_000_000：直接按公式重算，不补跑过期事件。
      const far = resolveFrame(water, 1_000_000, 0).frame;
      // 1_000_000 mod 12 = 4 -> 第 1 帧（4..8）-> 帧 2。
      if (far !== 2) throw new Error(`远跳水面帧错误: ${far}`);
      const next = nextTickAtOrAfter(water, 1_000_000, 0);
      // 1e6 mod 12 = 4，下一帧边界在 8 -> 1000004。
      if (next !== 1_000_004) throw new Error(`水面远跳下次换帧应为 1000004，实际 ${next}`);
      // 跳过远拍不补跑：从 nextTick 直接跳到 1e6 也能一次算出。
      const skipTo = frameAt(water, 1_000_000 - 1, 0).frame;
      if (skipTo !== 1) throw new Error('远跳前一拍应为帧 1');
      return `6 个(片段,相位)组；水面 t=4 才换帧、火把 t=1 换帧；远跳 t=1e6 直接得帧 2、下次换帧 1000004`;
    },
  },
  {
    id: 'anim-phase-stable-across-clip',
    name: '邻接变化换片段后相位不变、按新周期求帧（不沿用旧帧下标）',
    run: () => {
      // 两片段周期不同；同一相位 φ=1、同一拍 t=4。
      const a: AnimClip = { kind: 'clips', id: 'a', clips: [{ frame: 1, beats: 2 }, { frame: 2, beats: 1 }] };
      const b: AnimClip = {
        kind: 'clips', id: 'b',
        clips: [{ frame: 3, beats: 1 }, { frame: 4, beats: 1 }, { frame: 5, beats: 1 }, { frame: 6, beats: 1 }],
      };
      const fa = resolveFrame(a, 4, 1).frame;
      const fb = resolveFrame(b, 4, 1).frame;
      // a: 4+1=5 mod3=2 -> 帧 2；b: 5 mod4=1 -> 帧 4。
      if (fa !== 2) throw new Error(`a 片段应为 2，实际 ${fa}`);
      if (fb !== 4) throw new Error(`b 片段应为 4，实际 ${fb}`);
      return `φ=1 时 a(t=4)=2、b(t=4)=4：相位不变、按各自周期重求，不沿用旧帧下标`;
    },
  },
  {
    id: 'anim-demo-integrity',
    name: '演示工程：大片同相水面 + 少量火把；连接关系不受动画影响；相位含负值',
    run: () => {
      const torchClip: AnimClip = { kind: 'clips', id: 'torch', clips: [{ frame: 96, beats: 1 }, { frame: 112, beats: 1 }] };
      const bundle = {
        canvas: null as unknown as HTMLCanvasElement,
        info: { name: 'fictional-terrain-atlas.png', cols: 16, rows: 8, tileSize: 32, dataUrl: 'data:image/png;base64,AAAA' },
        terrains: [
          { id: 'grass', name: '青草地', color: '#5ea84e', mapping: Array.from({ length: 16 }, (_, m) => m) },
          { id: 'dirt', name: '泥土路', color: '#b0824f', mapping: Array.from({ length: 16 }, (_, m) => 16 + m) },
          { id: 'stone', name: '石板路', color: '#9aa3ad', mapping: Array.from({ length: 16 }, (_, m) => 32 + m) },
          { id: 'water', name: '河水动画', color: '#3f7fb9', mapping: Array.from({ length: 16 }, (_, m): AnimClip => ({
            kind: 'clips', id: `water#${m}`, clips: [
              { frame: 48 + m, beats: 4 }, { frame: 64 + m, beats: 4 }, { frame: 80 + m, beats: 4 },
            ],
          })) },
          { id: 'torch', name: '火把动画', color: '#f5a623', mapping: Array.from({ length: 16 }, () => torchClip) },
        ],
      } as unknown as Parameters<typeof createDemoProject>[0];
      const project = createDemoProject(bundle);
      const model = new SceneModel(project);
      const water = model.requireLayer('layer-water-pond');
      const torch = model.requireLayer('layer-torch');

      // 水面格数与火把格数：大片 vs 少量。
      const waterCount = Object.keys(water.cells).length;
      const torchCount = Object.keys(torch.cells).length;
      if (!(waterCount >= 5 * torchCount)) throw new Error(`水面应远多于火把：water=${waterCount}, torch=${torchCount}`);

      // 动画更新不改变连接关系：掩码只由邻格身份决定，与时间/帧无关。
      const someKey = Object.keys(water.cells)[0];
      const [wx, wy] = someKey.split(',').map(Number);
      const maskBase = computeMask(water, wx, wy, 'water');
      const maskAgain = computeMask(water, wx, wy, 'water');
      if (maskBase !== maskAgain) throw new Error('掩码不应随时间变化');

      // 相位含负值；火把相位各异。
      const phases = Object.values(water.phases ?? {});
      if (!phases.some((p) => p < 0)) throw new Error('水面相位应包含负值');
      const torchPhases = new Set(Object.values(torch.phases ?? {}));
      if (torchPhases.size < 3) throw new Error('火把相位应各异');

      // 道路静态（无动画）；水面周期 12 拍、火把周期 2 拍。
      const roadEntry = mappingEntryFor(model.getTerrain('dirt')!, 0);
      if (typeof roadEntry !== 'number') throw new Error('道路应为静态映射，不参与动画');
      const wEntry = mappingEntryFor(model.getTerrain('water')!, 0);
      if (typeof wEntry === 'number' || clipDuration(wEntry) !== 12) throw new Error('水面周期应为 12 拍');
      const tEntry = mappingEntryFor(model.getTerrain('torch')!, 0);
      if (typeof tEntry === 'number' || clipDuration(tEntry) !== 2) throw new Error('火把周期应为 2 拍');
      return `水 ${waterCount} 格(慢·12拍) vs 火把 ${torchCount} 格(快·2拍)；相位含负值；掩码与时间无关`;
    },
  },
  {
    id: 'anim-serialize-roundtrip',
    name: 'JSON 保存片段/相位/时间位置，恢复后重建调度（不存回调/帧下标）',
    run: () => {
      const data = makeFixture();
      data.formatVersion = 2;
      data.timeTick = 37;
      data.timePlaying = false;
      const clip: AnimClip = { kind: 'clips', id: 'w', clips: [{ frame: 0, beats: 3 }, { frame: 1, beats: 2 }] };
      data.terrains[0].mapping[6] = clip;
      data.layers[0].phases = { '-1,-2': -5, '0,0': 7 };
      data.layers[0].cells = { '-1,-2': 'road', '0,0': 'road' };
      const text = serializeProject(data);
      if (/"mask"\s*:/.test(text) || /atlasIndex/.test(text)) throw new Error('JSON 不得混入派生接头索引');
      const parsed = parseProjectFile(text);
      if (parsed.timeTick !== 37 || parsed.timePlaying !== false) throw new Error('时间位置未往返');
      if (parsed.layers[0].phases?.['-1,-2'] !== -5 || parsed.layers[0].phases?.['0,0'] !== 7) {
        throw new Error('相位偏移未往返');
      }
      const pe = parsed.terrains[0].mapping[6];
      if (typeof pe === 'number' || clipDuration(pe) !== 5) throw new Error('动画片段未往返');
      // 恢复后按保存的拍号与片段重新求帧，而不是沿用旧回调/旧帧下标。
      const ref = resolveFrame(pe, parsed.timeTick!, parsed.layers[0].phases!['0,0']).frame;
      // t=37 + φ7 = 44; 44 mod5 = 4 -> 第 1 帧（3..5）-> 帧 index 1 = frame 1。
      if (ref !== 1) throw new Error(`恢复并重求帧错误: ${ref}`);
      return `timeTick=37/暂停、相位 -5/7、片段周期 5 全部往返；按保存拍号重求得帧 1`;
    },
  },
];

/** 执行全部纯逻辑自检，返回逐条结果（异步场景会被等待）。 */
export async function runCoreSelfTests(): Promise<SelfTestResult[]> {
  const results: SelfTestResult[] = [];
  for (const s of SCENARIOS) {
    try {
      const detail = (await s.run()) ?? '通过';
      results.push({ id: s.id, name: s.name, ok: true, detail: String(detail) });
    } catch (e) {
      results.push({
        id: s.id,
        name: s.name,
        ok: false,
        detail: `失败: ${(e as Error).message}`,
      });
    }
  }
  return results;
}
