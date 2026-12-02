// 编辑操作的“最终格集合”规划（纯函数，不触碰模型）。
// 纪律：任何批量操作（笔划段 / 矩形填充 / 擦除）都先在这里算出最终目标格集合，
// 再由 Model.commitBatch 一次性 diff 写入，并统一刷新这些格与四邻对应的脏块。

export interface GridPoint {
  x: number;
  y: number;
}

/**
 * 两点之间的格序列（Bresenham 超级覆盖近似），保证快速拖动时相邻采样格之间不留空。
 * 返回包含起点与终点的有序去重前序列（调用方再并入 Set 去重）。
 */
export function bresenhamLine(x0: number, y0: number, x1: number, y1: number): GridPoint[] {
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  const out: GridPoint[] = [];
  let x = x0;
  let y = y0;
  // 保护性上限：异常坐标也不会死循环。
  for (let guard = 0; guard < 1_000_000; guard++) {
    out.push({ x, y });
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x += sx;
    }
    if (e2 < dx) {
      err += dx;
      y += sy;
    }
  }
  return out;
}

/** 方形笔刷足迹：radius=0 为 1×1，1 为 3×3，2 为 5×5（以指针格为中心）。 */
export function brushFootprint(cx: number, cy: number, radius: number): GridPoint[] {
  const r = Math.max(0, Math.min(4, Math.floor(radius)));
  const out: GridPoint[] = [];
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      out.push({ x: cx + dx, y: cy + dy });
    }
  }
  return out;
}

/** 矩形格集合（两端包含，自动归一化负坐标与反向拖拽）。 */
export function rectCells(x0: number, y0: number, x1: number, y1: number): GridPoint[] {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const out: GridPoint[] = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      out.push({ x, y });
    }
  }
  return out;
}

/**
 * 规划一个笔划段（从上一采样格到当前格）的最终目标集合。
 * 返回 Map<cellKey, terrainId | null>：terrainId 为落笔，null 为擦除。
 * 同一批内重复格只保留一个目标值（集合语义）。
 */
export function planStrokeSegment(
  prev: GridPoint | null,
  current: GridPoint,
  radius: number,
  targetTerrain: string | null,
): Map<string, string | null> {
  const targets = new Map<string, string | null>();
  const line = prev ? bresenhamLine(prev.x, prev.y, current.x, current.y) : [current];
  for (const p of line) {
    for (const f of brushFootprint(p.x, p.y, radius)) {
      targets.set(`${f.x},${f.y}`, targetTerrain);
    }
  }
  return targets;
}

/** 规划矩形填充/擦除的最终目标集合。 */
export function planRect(
  start: GridPoint,
  end: GridPoint,
  targetTerrain: string | null,
): Map<string, string | null> {
  const targets = new Map<string, string | null>();
  for (const p of rectCells(start.x, start.y, end.x, end.y)) {
    targets.set(`${p.x},${p.y}`, targetTerrain);
  }
  return targets;
}

/** 统计目标集合规模（用于指标/调试）。 */
export function targetCount(targets: Map<string, string | null>): number {
  return targets.size;
}
