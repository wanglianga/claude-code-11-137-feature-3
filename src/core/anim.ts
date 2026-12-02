// 动画片段求帧与分相位调度（纯逻辑、无 DOM，可在 Node 测试中直接验证）。
//
// 题目硬性公式：
//   durationMs = Σ 各帧拍数（拍为整数，每拍固定帧时长）
//   p          = 非负余数(t + phase, durationMs)          // t 为全局整数拍，phase 为整格相位偏移
//   按「左闭右开」累计区间 [0, beats0) [beats0, beats0+beats1) ... 选中一个帧
//  - t、phase 均可为负：p 必须是数学上的非负余数，而不是 JS 的 %（负数会给负值）。
//  - 时间只由 t 决定：暂停、拖跳、重开、进入视口都按同一公式求值，绝不按绘制次数推进。
//  - 邻接变化可能让某格换到另一个片段（另一个 mapping 项），但其相位偏移不变；
//    换片段后用新片段的周期重新求值，不沿用旧帧下标。

import type { AnimClip, AnimClipFrame, MappingEntry, TerrainDef } from './types';

/** 每拍固定的墙钟时长（毫秒）。整数拍号与真实时间的唯一桥接点，不参与求帧逻辑。 */
export const MS_PER_BEAT = 250;

/** 数学上的非负余数：对负被除数返回 [0, m)。 */
export function nonNegativeMod(a: number, m: number): number {
  if (!Number.isInteger(m) || m <= 0) throw new Error(`模数必须是正整数: ${m}`);
  const r = a % m;
  return r < 0 ? r + m : r + 0; // +0 把 -0 归一为 0
}

/** 映射项的累计拍数（Clips 与 Frames 两种形态统一展开为帧列表）。 */
export function mappingBeats(clip: AnimClip): number[] {
  return clip.kind === 'clips' ? clip.clips.map((f) => f.beats) : clip.frames.map((f) => f.beats);
}

/** 映射项的总时长（拍）。 */
export function clipDuration(clip: AnimClip): number {
  let total = 0;
  for (const b of mappingBeats(clip)) {
    if (!Number.isInteger(b) || b <= 0) throw new Error(`片段的帧拍数必须是正整数: ${String(b)}`);
    total += b;
  }
  return total;
}

/** 按左闭右开累计区间选帧下标。 */
export function frameIndexAtPhase(clip: AnimClip, phase: number): number {
  const beats = mappingBeats(clip);
  let p = nonNegativeMod(phase, clipDuration(clip));
  for (let i = 0; i < beats.length; i++) {
    if (p < beats[i]) return i;
    p -= beats[i];
  }
  return beats.length - 1; // 理论上不可达（p < duration）
}

/** 区间 [start,end) 描述当前拍所在帧。 */
export function frameInterval(clip: AnimClip, phase: number): { start: number; end: number; index: number } {
  const beats = mappingBeats(clip);
  const index = frameIndexAtPhase(clip, phase);
  let start = 0;
  for (let i = 0; i < index; i++) start += beats[i];
  return { start, end: start + beats[index], index };
}

/** Frames 形态的帧列表；Clips 形态返回其扁平的片段帧。 */
export function clipFrameList(clip: AnimClip): AnimClipFrame[] {
  return clip.kind === 'clips' ? clip.clips : clip.frames;
}

/** 取当前拍应显示的帧。 */
export function resolveFrame(clip: AnimClip, t: number, phase: number): AnimClipFrame {
  const frames = clipFrameList(clip);
  return frames[frameIndexAtPhase(clip, t + phase)];
}

/** 求给定拍下应显示的帧「下标」（不取帧对象，供热路径使用）。 */
export function frameIndexOf(clip: AnimClip, t: number, phase: number): number {
  return frameIndexAtPhase(clip, t + phase);
}

/** 从全局拍 t 起，下一次会换帧的拍号（含 t 之前的最近边界）。 */
export function nextTickAtOrAfter(clip: AnimClip, t: number, phase: number): number {
  const beats = mappingBeats(clip);
  const dur = clipDuration(clip);
  const total = t + phase;
  const p = nonNegativeMod(total, dur);
  let acc = 0;
  for (const b of beats) {
    acc += b;
    if (p < acc) {
      // t 距下一个换帧边界 ticksRemain 拍。
      const remain = acc - p;
      return t + remain;
    }
  }
  return t + (dur - p);
}

/** 映射项是否为动画（拥有 ≥2 个不同贴片帧或显式动画片段）。 */
export function mappingIsAnimated(entry: MappingEntry | null | undefined): entry is AnimClip {
  if (!entry || typeof entry === 'number') return false;
  if (entry.kind === 'clips') return entry.clips.length > 1;
  return entry.frames.length > 1;
}

/** 该地形的全部动画映射项，按掩码顺序。 */
export function terrainAnimatedEntries(terrain: TerrainDef): Array<{ mask: number; entry: AnimClip }> {
  const out: Array<{ mask: number; entry: AnimClip }> = [];
  for (let mask = 0; mask < 16; mask++) {
    const e = terrain.mapping[mask];
    if (mappingIsAnimated(e)) out.push({ mask, entry: e });
  }
  return out;
}

// ---- 分相位调度 ----

export interface AnimInstance {
  layerId: string;
  x: number;
  y: number;
  terrainId: string;
  clip: AnimClip;
  phase: number;
  /** 当前应显示帧的图集索引（由调用方按当前拍 t 求值后传入）。 */
  frame: number;
}

export interface AnimGroup {
  clipId: string;
  phase: number;
  /** 当前拍该分组统一显示的帧。 */
  frame: number;
  members: AnimInstance[];
  /** 下次换帧对应的全局拍号。 */
  nextTick: number;
}

export interface AnimPlan {
  /** 当前拍下需要换帧的实例（分组后应在这一拍绘制新帧）。 */
  changed: AnimInstance[];
  /** 保留不变的调度项：下次应换帧的分组。 */
  groups: AnimGroup[];
}

/**
 * 把可见动画实例按 (clipId, phase) 分组，并算出每组的下一换帧拍。
 * 返回调度计划：跳到 t=nextTick 时才需要检查这些分组，无需遍历长时间不变的水面。
 */
export function planAnimSchedule(instances: ReadonlyArray<AnimInstance>, t: number): AnimPlan {
  const groups = new Map<string, AnimGroup>();
  const changed: AnimInstance[] = [];
  for (const inst of instances) {
    const key = `${inst.clip.id}::${inst.phase}`;
    const g = groups.get(key);
    if (g) {
      g.members.push(inst);
    } else {
      groups.set(key, {
        clipId: inst.clip.id,
        phase: inst.phase,
        frame: inst.frame,
        members: [inst],
        nextTick: nextTickAtOrAfter(inst.clip, t, inst.phase),
      });
    }
    changed.push(inst);
  }
  return { changed, groups: Array.from(groups.values()) };
}

/** 提示：某拍某个分组是否会发生换帧（供调度器在 t=nextTick 时判定）。 */
export function groupWillChange(group: AnimGroup, fromTick: number, toTick: number): boolean {
  if (toTick < fromTick) return true; // 远跳/回退直接重算，不补跑过期事件
  return group.nextTick <= toTick;
}

/** 拖跳/回退直接重算：给定片段相位与任意目标拍，等价于无状态地求该拍的帧。 */
export function frameAt(clip: AnimClip, t: number, phase: number): AnimClipFrame {
  return resolveFrame(clip, t, phase);
}

// ---- 校验 ----

export function validateAnimClip(raw: unknown, atlasTileCount: number): AnimClip {
  if (typeof raw === 'string') return { kind: 'clips', id: raw, clips: [] };
  if (typeof raw !== 'object' || raw === null) throw new Error('动画片段必须是对象');
  const o = raw as Record<string, unknown>;
  if (o.kind === 'clips') {
    if (!Array.isArray(o.clips) || o.clips.length === 0) throw new Error('clips 形态必须有非空 clips 数组');
    const clips = o.clips.map((c, i) => {
      const cc = c as Record<string, unknown>;
      const frame = expectInt(cc.frame, `clips[${i}].frame`);
      const beats = expectInt(cc.beats, `clips[${i}].beats`);
      if (frame < 0 || frame >= atlasTileCount) throw new Error(`clips[${i}].frame 超出图集`);
      if (beats <= 0) throw new Error(`clips[${i}].beats 必须为正整数`);
      return { frame, beats };
    });
    return { kind: 'clips', id: typeof o.id === 'string' ? o.id : 'clip', clips };
  }
  if (!Array.isArray(o.frames) || o.frames.length === 0) throw new Error('frames 形态必须有非空 frames 数组');
  const frames = o.frames.map((c, i) => {
    const cc = c as Record<string, unknown>;
    const frame = expectInt(cc.frame, `frames[${i}].frame`);
    const beats = expectInt(cc.beats, `frames[${i}].beats`);
    if (frame < 0 || frame >= atlasTileCount) throw new Error(`frames[${i}].frame 超出图集`);
    if (beats <= 0) throw new Error(`frames[${i}].beats 必须为正整数`);
    return { frame, beats };
  });
  return { kind: 'frames', id: typeof o.id === 'string' ? o.id : 'clip', frames };
}

function expectInt(v: unknown, name: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v)) throw new Error(`字段 ${name} 必须是整数`);
  return v;
}
