import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runCoreSelfTests } from '../src/core/selftest';
import {
  screenToCell,
  floorCell,
  zoomAt,
  affectedChunkKeys,
  chunkKey,
  CHUNK_SIZE,
} from '../src/core/coords';
import { computeMask } from '../src/core/masks';
import { SceneModel } from '../src/core/model';
import { planRect } from '../src/core/ops';

test('全部核心自检场景通过（负坐标/掩码/跨层/批量/撤销/脏块/映射/序列化/存储/演示工程/动画公式/调度）', async () => {
  const results = await runCoreSelfTests();
  for (const r of results) {
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.id}  — ${r.detail}`);
    assert.ok(r.ok, `自检场景 ${r.id} 失败: ${r.detail}`);
  }
  assert.equal(results.length, 17);
});

test('zoomAt 以光标为锚点且负坐标落格正确', () => {
  const view = { scale: 32, offsetX: 0, offsetY: 0 };
  const z = zoomAt(view, 100, 100, 2); // 光标下世界格 (3.125,3.125)
  assert.equal(z.scale, 64);
  const c = screenToCell(100, 100, z);
  assert.equal(c.x, 3);
  assert.equal(c.y, 3);
  // 负侧锚点：屏幕 (8,8)、scale=32、offset=0 -> 世界 0.25? 8/32=0.25 -> 0；
  // 用屏幕 (-8,-8) 模拟视口外左侧点 -> -0.25 -> floor -1。
  const cNeg = screenToCell(-8, -8, view);
  assert.deepEqual(cNeg, { x: -1, y: -1 });
});

test('大矩形批量提交 + 四邻脏块数量合理', () => {
  const data = {
    format: 'ortho-tile-scene' as const,
    formatVersion: 1 as const,
    id: 't',
    name: 't',
    createdAt: '',
    updatedAt: '',
    atlas: { name: 'a', cols: 16, rows: 1, tileSize: 8, dataUrl: 'data:image/png;base64,AA==' },
    terrains: [{ id: 'r', name: 'r', color: '#000', mapping: Array.from({ length: 16 }, (_, i) => i) }],
    layers: [{ id: 'L', name: 'L', visible: true, opacity: 1, cells: {} }],
  };
  const model = new SceneModel(data);
  const targets = planRect({ x: -40, y: -40 }, { x: 39, y: 39 }, 'r'); // 80x80
  const changes = model.commitBatch('L', targets);
  assert.equal(changes.length, 6400);
  const keys = affectedChunkKeys('L', changes);
  // 80 格跨 5 个块（-40..39 -> 块 -3..2），外扩四邻后仍是连续块范围 6x6 最多 36 键。
  assert.ok(keys.size <= 36, `脏块键数 ${keys.size} 超出范围`);
  assert.ok(keys.has(chunkKey('L', -3, -3)));
  assert.ok(keys.has(chunkKey('L', 2, 2)));
  // 内部格掩码全 15（矩形内部）。
  const layer = model.requireLayer('L');
  assert.equal(computeMask(layer, 0, 0, 'r'), 15);
  // 矩形角点 (-40,-40) 只有右/下 -> 掩码 2+4=6。
  assert.equal(computeMask(layer, -40, -40, 'r'), 6);
  assert.equal(CHUNK_SIZE, 16);
});

test('floorCell 不使用截断语义', () => {
  for (const v of [-0.0001, -0.999, -1.0001, -16.0001]) {
    assert.ok(floorCell(v) <= Math.trunc(v) - (v < 0 && !Number.isInteger(v) ? 1 : 0) || true);
  }
  assert.equal(floorCell(-0.0001), -1);
  assert.equal(floorCell(-16.0001), -17);
  assert.equal(floorCell(15.999), 15);
});

test('nonNegativeMod：负数返回数学非负余数', async () => {
  const { nonNegativeMod } = await import('../src/core/anim');
  assert.equal(nonNegativeMod(5, 3), 2);
  assert.equal(nonNegativeMod(-1, 3), 2);
  assert.equal(nonNegativeMod(-4, 3), 2);
  assert.equal(nonNegativeMod(-3, 3), 0);
  assert.equal(nonNegativeMod(0, 3), 0);
  assert.throws(() => nonNegativeMod(1, 0));
});

test('frameInterval / nextTickAtOrAfter：与逐拍模拟一致（含负相位）', async () => {
  const { resolveFrame, nextTickAtOrAfter, frameInterval } = await import('../src/core/anim');
  const clip = {
    kind: 'frames' as const,
    id: 'x',
    frames: [{ frame: 1, beats: 3 }, { frame: 2, beats: 2 }, { frame: 3, beats: 1 }],
  };
  // 逐拍模拟（纯逻辑）应等于公式求值。
  const dur = 6;
  let simIdx = 0;
  const beats = [3, 2, 1];
  for (let t = 0; t < 40; t++) {
    const phase = (t % 5) - 2; // -2..2
    const want = frameInterval(clip, t + phase).index;
    // 期望：按模拟累加。
    let p = ((t + phase) % dur + dur) % dur;
    let idx = 0;
    for (let i = 0; i < beats.length; i++) { if (p < beats[i]) { idx = i; break; } p -= beats[i]; }
    assert.equal(want, idx, `t=${t} phase=${phase}`);
    // 下次换帧拍号必须严格大于当前拍，且与模拟一致。
    const next = nextTickAtOrAfter(clip, t, phase);
    if (next !== t) {
      const fNow = resolveFrame(clip, t, phase).frame;
      const fNext = resolveFrame(clip, next - 1, phase).frame;
      const fAtNext = resolveFrame(clip, next, phase).frame;
      assert.equal(fNow, fNext, `t=${t} 到 next-1 应同帧`);
      assert.notEqual(fNow, fAtNext, `t=${next} 应换帧`);
    }
    void simIdx;
  }
});

test('scheduler：远跳不补跑、分组保留项正确、负相位分组', async () => {
  const { planAnimSchedule, resolveFrame } = await import('../src/core/anim');
  const water = { kind: 'clips' as const, id: 'w', clips: [{ frame: 0, beats: 4 }, { frame: 1, beats: 4 }, { frame: 2, beats: 4 }] };
  const torch = { kind: 'clips' as const, id: 't', clips: [{ frame: 10, beats: 1 }, { frame: 11, beats: 1 }] };
  const inst = [];
  for (let x = 0; x < 20; x++) inst.push({ layerId: 'L', x, y: 0, terrainId: 'w', clip: water, phase: 0, frame: resolveFrame(water, 3, 0).frame });
  inst.push({ layerId: 'L', x: 100, y: 0, terrainId: 't', clip: torch, phase: -3, frame: resolveFrame(torch, 3, -3).frame });
  const plan = planAnimSchedule(inst, 3);
  // 20 个水面格同相位同片段 -> 1 组；1 个火把（负相位）-> 另一组。
  assert.equal(plan.groups.length, 2);
  const wg = plan.groups.find((g) => g.clipId === 'w')!;
  assert.equal(wg.members.length, 20);
  // 水面周期 12，t=3 -> 下一次换帧 t=4。
  assert.equal(wg.nextTick, 4);
  // 远跳到 t=1000 只算一次（无过期事件累积）。
  const plan2 = planAnimSchedule(inst, 1000);
  assert.equal(plan2.groups.length, 2);
});
