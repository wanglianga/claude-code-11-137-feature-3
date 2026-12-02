// 整数格坐标、键、视图逆变换与分块坐标。
// 特别注意：负坐标落格必须使用 Math.floor，不能用 |0 / parseInt / 截断，
// 否则 -0.2 这类屏幕逆变换结果会被错误地落到 0 格而不是 -1 格。

export const CELL_KEY_SEP = ',';

export function cellKey(x: number, y: number): string {
  return `${x}${CELL_KEY_SEP}${y}`;
}

export function parseCellKey(key: string): { x: number; y: number } {
  const i = key.indexOf(CELL_KEY_SEP);
  // 键形如 "-16,-3"；x 可能带负号，分隔符是第一个逗号。
  const x = Number(key.slice(0, i));
  const y = Number(key.slice(i + 1));
  if (!Number.isInteger(x) || !Number.isInteger(y)) {
    throw new Error(`非法格坐标键: ${key}`);
  }
  return { x, y };
}

/**
 * 世界浮点格坐标 -> 整数格。向负无穷取整（floor），
 * 保证负侧：floor(-0.2) = -1，floor(-1.0) = -1。
 */
export function floorCell(worldCellCoord: number): number {
  return Math.floor(worldCellCoord);
}

/**
 * 视图变换：screenCss = worldCell * scale + offset。
 * scale = 每格屏幕像素（CSS px）；offset 是世界格 (0,0) 左上角在屏幕上的位置。
 */
export interface ViewTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export const MIN_SCALE = 4;
export const MAX_SCALE = 200;

export function clampScale(s: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));
}

/** 屏幕 CSS 像素 -> 整数格坐标（逆变换后向下取整）。 */
export function screenToCell(
  screenX: number,
  screenY: number,
  view: ViewTransform,
): { x: number; y: number } {
  const wx = (screenX - view.offsetX) / view.scale;
  const wy = (screenY - view.offsetY) / view.scale;
  return { x: floorCell(wx), y: floorCell(wy) };
}

/** 格左上角 / 尺寸在屏幕上的矩形（CSS px）。 */
export function cellScreenRect(
  x: number,
  y: number,
  view: ViewTransform,
): { left: number; top: number; size: number } {
  return {
    left: x * view.scale + view.offsetX,
    top: y * view.scale + view.offsetY,
    size: view.scale,
  };
}

/** 以屏幕点为锚点缩放，保持该点对应的世界格坐标不动。 */
export function zoomAt(
  view: ViewTransform,
  screenX: number,
  screenY: number,
  factor: number,
): ViewTransform {
  const wx = (screenX - view.offsetX) / view.scale;
  const wy = (screenY - view.offsetY) / view.scale;
  const scale = clampScale(view.scale * factor);
  return {
    scale,
    offsetX: screenX - wx * scale,
    offsetY: screenY - wy * scale,
  };
}

/** 视口（CSS 像素宽高）内可见的整数格范围（含边界外扩 0，调用方按需裁剪）。 */
export function visibleCellRange(
  cssWidth: number,
  cssHeight: number,
  view: ViewTransform,
): { minX: number; minY: number; maxX: number; maxY: number } {
  const topLeft = screenToCell(0, 0, view);
  const bottomRight = screenToCell(cssWidth, cssHeight, view);
  return {
    minX: Math.min(topLeft.x, bottomRight.x),
    minY: Math.min(topLeft.y, bottomRight.y),
    maxX: Math.max(topLeft.x, bottomRight.x),
    maxY: Math.max(topLeft.y, bottomRight.y),
  };
}

// ---- 分块（离屏块缓存）坐标 ----

export const CHUNK_SIZE = 16;

/** 格坐标 -> 块坐标；对负数同样是向负无穷分块（x=-1 属于块 -1）。 */
export function chunkCoord(cellCoord: number): number {
  return Math.floor(cellCoord / CHUNK_SIZE);
}

export function chunkKey(layerId: string, cx: number, cy: number): string {
  return `${layerId}@${cx},${cy}`;
}

export function cellChunkKey(layerId: string, x: number, y: number): string {
  return chunkKey(layerId, chunkCoord(x), chunkCoord(y));
}

/** 块内本地格坐标 0..CHUNK_SIZE-1。 */
export function localChunkCoord(cellCoord: number, chunkC: number): number {
  return cellCoord - chunkC * CHUNK_SIZE;
}

/**
 * 计算一批“发生变化的格”所影响的全部脏块键。
 * 一个块的贴片取决于块内格及其四邻：变化格 S 会改变 S ∪ 四邻 的掩码，
 * 因此所有包含这些重算格的块都必须重建。这天然覆盖跨块边界（边缘格的邻居在邻块）。
 */
export function affectedChunkKeys(
  layerId: string,
  changed: ReadonlyArray<{ x: number; y: number }>,
): Set<string> {
  const keys = new Set<string>();
  const touch = (x: number, y: number) => {
    keys.add(cellChunkKey(layerId, x, y));
  };
  for (const c of changed) {
    touch(c.x, c.y);
    touch(c.x - 1, c.y);
    touch(c.x + 1, c.y);
    touch(c.x, c.y - 1);
    touch(c.x, c.y + 1);
  }
  return keys;
}
