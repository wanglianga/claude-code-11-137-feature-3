// 16 项邻接掩码与地形映射。
// 位权约定（题目硬性规定）：同一图层内，上方同类=1，右方=2，下方=4，左方=8。
// 掩码和 0..15 直接作为该地形 mapping 数组的下标，得到真实图集贴片索引。
// 空格（该格无地形）或相邻格是“不同地形身份”都不产生连接位。
// 跨图层永远不参与：computeMask 只接收单个 LayerData。

import type { AnimClip, LayerData, MappingEntry, TerrainDef } from './types';
import { cellKey } from './coords';

export const BIT_UP = 1;
export const BIT_RIGHT = 2;
export const BIT_DOWN = 4;
export const BIT_LEFT = 8;

export interface DirectionInfo {
  bit: number;
  dx: number;
  dy: number;
  /** 中文名（上/右/下/左）。 */
  label: string;
  /** 掩码位名（U/R/D/L）。 */
  short: 'U' | 'R' | 'D' | 'L';
}

/** 顺序固定为 上、右、下、左，位权分别 1/2/4/8。 */
export const DIRECTIONS: readonly DirectionInfo[] = [
  { bit: BIT_UP, dx: 0, dy: -1, label: '上', short: 'U' },
  { bit: BIT_RIGHT, dx: 1, dy: 0, label: '右', short: 'R' },
  { bit: BIT_DOWN, dx: 0, dy: 1, label: '下', short: 'D' },
  { bit: BIT_LEFT, dx: -1, dy: 0, label: '左', short: 'L' },
];

export const MASK_COUNT = 16;

/** 计算某层某格对指定地形身份的邻接掩码。 */
export function computeMask(
  layer: LayerData,
  x: number,
  y: number,
  terrainId: string,
): number {
  const cells = layer.cells;
  let mask = 0;
  if (cells[cellKey(x, y - 1)] === terrainId) mask |= BIT_UP;
  if (cells[cellKey(x + 1, y)] === terrainId) mask |= BIT_RIGHT;
  if (cells[cellKey(x, y + 1)] === terrainId) mask |= BIT_DOWN;
  if (cells[cellKey(x - 1, y)] === terrainId) mask |= BIT_LEFT;
  return mask;
}

/** 从掩码展开四个方向的连接状态。 */
export function maskDirections(mask: number): {
  up: boolean;
  right: boolean;
  down: boolean;
  left: boolean;
} {
  return {
    up: (mask & BIT_UP) !== 0,
    right: (mask & BIT_RIGHT) !== 0,
    down: (mask & BIT_DOWN) !== 0,
    left: (mask & BIT_LEFT) !== 0,
  };
}

/** 掩码的可读字符串，如 mask=6 -> "R+D (2+4)"。 */
export function describeMask(mask: number): string {
  const parts: string[] = [];
  const sumParts: string[] = [];
  for (const d of DIRECTIONS) {
    if ((mask & d.bit) !== 0) {
      parts.push(d.label);
      sumParts.push(String(d.bit));
    }
  }
  if (parts.length === 0) return `孤立 (0)`;
  return `${parts.join('')} (${sumParts.join('+')}=${mask})`;
}

/**
 * 取某地形在给定掩码下应使用的映射项（静态图集索引或动画片段）。
 * 映射是编辑来源的一部分；掩码只是派生下标。
 */
export function mappingEntryFor(terrain: TerrainDef, mask: number): MappingEntry {
  if (!Number.isInteger(mask) || mask < 0 || mask > 15) {
    throw new Error(`掩码越界: ${mask}`);
  }
  const entry = terrain.mapping[mask];
  if (entry === undefined) {
    throw new Error(`地形 ${terrain.id} 的 mapping[${mask}] 缺失`);
  }
  if (typeof entry === 'number') {
    if (!Number.isInteger(entry) || entry < 0) {
      throw new Error(`地形 ${terrain.id} 的 mapping[${mask}] 不是合法图集索引: ${String(entry)}`);
    }
    return entry;
  }
  return entry;
}

/** 映射项若是动画片段则返回之，否则 null。 */
export function animatedClipAt(terrain: TerrainDef, mask: number): AnimClip | null {
  const entry = mappingEntryFor(terrain, mask);
  return typeof entry === 'number' ? null : entry;
}

/** 静态映射项的图集索引；对动画片段返回其首帧索引（仅用于缩略图等展示）。 */
export function staticFrameIndex(terrain: TerrainDef, mask: number): number {
  const entry = mappingEntryFor(terrain, mask);
  if (typeof entry === 'number') return entry;
  const frames = entry.kind === 'clips' ? entry.clips : entry.frames;
  return frames.length > 0 ? frames[0].frame : 0;
}

/**
 * 取某地形在给定掩码下应使用的真实图集索引（仅静态映射项）。
 * 动画映射项需要按当前拍求值，请改用 animatedClipAt + resolveFrame。
 */
export function atlasIndexFor(terrain: TerrainDef, mask: number): number {
  const entry = mappingEntryFor(terrain, mask);
  if (typeof entry !== 'number') {
    throw new Error(`地形 ${terrain.id} 的 mapping[${mask}] 是动画片段，需按拍号求值`);
  }
  return entry;
}

/** 校验一份 16 项映射：每项为非负整数或合法动画片段（片段内部由 validateAnimClip 校验）。 */
export function validateMapping(mapping: unknown): mapping is MappingEntry[] {
  return (
    Array.isArray(mapping) &&
    mapping.length === MASK_COUNT &&
    mapping.every(
      (v) => (typeof v === 'number' && Number.isInteger(v) && v >= 0) ||
        (typeof v === 'object' && v !== null),
    )
  );
}

/** 生成默认映射：第 m 项直接指向图集内按行排列的第 m 格（配合默认图集布局）。 */
export function identityMapping(rowBaseIndex: number): number[] {
  return Array.from({ length: MASK_COUNT }, (_, mask) => rowBaseIndex + mask);
}
