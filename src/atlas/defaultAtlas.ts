// 内置“虚构地形”图集：纯代码绘制的同尺寸正方形贴片网格。
// 布局为 16 列 × 8 行，单片 32px：
//   第 0..3 行是草地/泥土/石板/河水的静态 16 掩码变体（行内列 == 掩码和）；
//   第 3 行同时是河水动画的第 0 帧，第 4、5 行是河水动画的第 1、2 帧；
//   第 6、7 行是火把动画的两帧（透明背景，叠在其它图层之上）。
// 水的每帧 4 拍（慢、长帧），火把每帧 1 拍（快、短帧），用于验证同屏多速率动画。

import type { AnimClip, AtlasInfo, MappingEntry, TerrainDef } from '../core/types';
import { bresenhamLine } from '../core/ops';

export const ATLAS_TILE = 32;
export const ATLAS_COLS = 16;
export const ATLAS_ROWS = 8;

// 动画帧行号。
const WATER_FRAME_ROWS = [3, 4, 5] as const;
const TORCH_FRAME_ROWS = [6, 7] as const;
const WATER_BEATS = 4;
const TORCH_BEATS = 1;

export interface DefaultAtlasBundle {
  canvas: HTMLCanvasElement;
  info: AtlasInfo;
  terrains: TerrainDef[];
}

/** 确定性随机（同一个掩码每次画出同样的贴片，便于逐格核对）。 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Palette {
  base: string;
  baseDark: string;
  edge: string;
  specks: string[];
}

const PALETTES: Record<string, Palette> = {
  grass: {
    base: '#5ea84e',
    baseDark: '#4c8f3e',
    edge: '#3c7331',
    specks: ['#6cbb5a', '#4a8a3c', '#7cc968', '#3f7a34', '#8ed47a'],
  },
  dirt: {
    base: '#b0824f',
    baseDark: '#9a6f40',
    edge: '#74502c',
    specks: ['#c39a63', '#96683c', '#7d5530', '#d8b57e', '#8a5f36'],
  },
  stone: {
    base: '#9aa3ad',
    baseDark: '#87909b',
    edge: '#5f6872',
    specks: ['#aab3bd', '#98a2ad', '#b6bfc9', '#7e8791'],
  },
  water: {
    base: '#3f7fb9',
    baseDark: '#356ea3',
    edge: '#23507c',
    specks: ['#5b97d1', '#79b0e0', '#2f6699', '#9cc8ec'],
  },
};

const TERRAIN_META = [
  { id: 'grass', name: '青草地', color: '#5ea84e' },
  { id: 'dirt', name: '泥土路', color: '#b0824f' },
  { id: 'stone', name: '石板路', color: '#9aa3ad' },
  { id: 'water', name: '河水（动画）', color: '#3f7fb9' },
] as const;

/** 火把不是一个可绘制的“地形”（无 16 映射），仅用于动画装饰层；此 id 只作数据身份。 */
export const TORCH_TERRAIN_ID = 'torch';

/** 构造某掩码对应的连通形状路径（中心圆 + 朝各连接方向的臂）。 */
function connectedPath(mask: number, halfW: number, centerR: number, overshoot: number): Path2D {
  const T = ATLAS_TILE;
  const C = T / 2;
  const p = new Path2D();
  p.arc(C, C, centerR, 0, Math.PI * 2);
  if (mask & 1) p.rect(C - halfW, -overshoot, halfW * 2, C + overshoot); // 上
  if (mask & 2) p.rect(C - overshoot, C - halfW, T + overshoot, halfW * 2); // 右
  if (mask & 4) p.rect(C - halfW, C - overshoot, halfW * 2, T + overshoot); // 下
  if (mask & 8) p.rect(-overshoot, C - halfW, C + overshoot, halfW * 2); // 左
  return p;
}

function paintGrassTile(ctx: CanvasRenderingContext2D, mask: number, seed: number): void {
  const T = ATLAS_TILE;
  const rnd = mulberry32(seed * 7919 + mask * 131 + 17);
  const grad = ctx.createLinearGradient(0, 0, 0, T);
  grad.addColorStop(0, PALETTES.grass.base);
  grad.addColorStop(1, PALETTES.grass.baseDark);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, T, T);
  // 草叶：确定性散布的短笔画。
  for (let i = 0; i < 64; i++) {
    const x = rnd() * T;
    const y = rnd() * T;
    const len = 2 + rnd() * 3;
    ctx.strokeStyle = PALETTES.grass.specks[Math.floor(rnd() * PALETTES.grass.specks.length)];
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rnd() - 0.5) * 2, y - len);
    ctx.stroke();
  }
  // 零星小花。
  for (let i = 0; i < 3; i++) {
    if (rnd() > 0.55) {
      const x = 3 + rnd() * (T - 6);
      const y = 3 + rnd() * (T - 6);
      ctx.fillStyle = rnd() > 0.5 ? '#f2e6a0' : '#f4f4f0';
      ctx.fillRect(x, y, 1.6, 1.6);
    }
  }
}

function paintDirtTexture(ctx: CanvasRenderingContext2D, mask: number, seed: number): void {
  const rnd = mulberry32(seed * 104729 + mask * 977 + 5);
  for (let i = 0; i < 30; i++) {
    const x = rnd() * ATLAS_TILE;
    const y = rnd() * ATLAS_TILE;
    const r = 0.6 + rnd() * 1.5;
    ctx.fillStyle = PALETTES.dirt.specks[Math.floor(rnd() * PALETTES.dirt.specks.length)];
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.3, r, rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // 几块小石子。
  for (let i = 0; i < 4; i++) {
    const x = 4 + rnd() * (ATLAS_TILE - 8);
    const y = 4 + rnd() * (ATLAS_TILE - 8);
    ctx.fillStyle = '#8d8578';
    ctx.beginPath();
    ctx.ellipse(x, y, 1.8, 1.4, rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    ctx.ellipse(x - 0.4, y - 0.5, 0.7, 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function paintStoneTexture(ctx: CanvasRenderingContext2D, mask: number, seed: number): void {
  const rnd = mulberry32(seed * 15485863 + mask * 31 + 11);
  // 鹅卵石网格（交错排列），裁剪由调用方保证。
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 5; col++) {
      const gx = 3 + col * 7 + (row % 2) * 3.2 + (rnd() - 0.5) * 1.2;
      const gy = 3 + row * 7 + (rnd() - 0.5) * 1.2;
      const w = 6.4 + rnd() * 1.4;
      const h = 5.4 + rnd() * 1.2;
      ctx.fillStyle = PALETTES.stone.specks[Math.floor(rnd() * PALETTES.stone.specks.length)];
      ctx.strokeStyle = PALETTES.stone.edge;
      ctx.lineWidth = 1;
      roundRect(ctx, gx - w / 2, gy - h / 2, w, h, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      roundRect(ctx, gx - w / 2 + 1, gy - h / 2 + 0.8, w - 2, 1.4, 0.7);
      ctx.fill();
    }
  }
}

function paintWaterTexture(ctx: CanvasRenderingContext2D, mask: number, seed: number, variant = 0): void {
  const rnd = mulberry32(seed * 32452843 + mask * 6151 + 23 + variant * 101);
  // 波峰在相邻帧之间水平/垂直轻微移动，形成缓慢起伏，而不是整片同时闪烁。
  const phase = variant * 2.1;
  ctx.strokeStyle = 'rgba(255,255,255,0.42)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 4; i++) {
    const y = 6 + i * 7 + Math.sin(phase + i) * 1.6 + rnd() * 1.2;
    const x0 = 2 + ((variant * 3 + i * 2) % 8) + rnd() * 4;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.quadraticCurveTo(x0 + 5, y - 2.4, x0 + 10, y);
    ctx.quadraticCurveTo(x0 + 15, y + 2.4, x0 + 22 + rnd() * 4, y);
    ctx.stroke();
  }
  // 高光点随帧漂移。
  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = PALETTES.water.specks[(Math.floor(rnd() * 3) + variant) % 4];
    const sx = (rnd() * ATLAS_TILE + variant * 5) % ATLAS_TILE;
    const sy = (rnd() * ATLAS_TILE + variant * 7) % ATLAS_TILE;
    ctx.fillRect(sx, sy, 1.5, 1.5);
  }
}

function paintWaterFrameTile(ctx: CanvasRenderingContext2D, mask: number, variant: number): void {
  const pal = PALETTES.water;
  const T = ATLAS_TILE;
  if (mask === 15) {
    const grad = ctx.createLinearGradient(0, 0, T, T);
    grad.addColorStop(0, pal.base);
    grad.addColorStop(1, pal.baseDark);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, T, T);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, T, T);
    ctx.clip();
    paintWaterTexture(ctx, mask, 4, variant);
    ctx.restore();
    return;
  }
  // 非满格掩码沿用同一形状，只替换纹理相位，保证接头几何在动画中完全不变。
  const outline = connectedPath(mask, 11.5, 12.5, 2);
  ctx.fillStyle = pal.edge;
  ctx.fill(outline);
  const inner = connectedPath(mask, 9, 10, 0);
  const grad = ctx.createLinearGradient(0, 0, T, T);
  grad.addColorStop(0, pal.base);
  grad.addColorStop(1, pal.baseDark);
  ctx.fillStyle = grad;
  ctx.fill(inner);
  ctx.save();
  ctx.clip(inner);
  paintWaterTexture(ctx, mask, 4, variant);
  ctx.restore();
}

/** 火把动画帧：透明背景，仅中央火焰；与水面同尺寸贴片，叠在上层合成。 */
function paintTorchTile(ctx: CanvasRenderingContext2D, variant: number): void {
  const T = ATLAS_TILE;
  const C = T / 2;
  // 木杆（两帧一致，使闪烁集中在火焰上）。
  ctx.fillStyle = '#5a3d24';
  ctx.fillRect(C - 1.5, C + 3, 3, 11);
  ctx.fillStyle = '#3d2917';
  ctx.fillRect(C - 1.5, C + 3, 1, 11);
  // 火焰外焰 / 内焰：帧 1 更高更亮。
  const flick = variant === 1;
  const outerH = flick ? 15 : 11;
  const outerW = flick ? 6.5 : 8;
  ctx.fillStyle = flick ? 'rgba(255,150,40,0.95)' : 'rgba(232,110,30,0.95)';
  ctx.beginPath();
  ctx.ellipse(C, C - 3, outerW, outerH, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = flick ? '#ffd873' : '#ffb347';
  ctx.beginPath();
  ctx.ellipse(C, C - 2, outerW * 0.55, outerH * 0.62, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = flick ? '#fff4c2' : '#ffe08a';
  ctx.beginPath();
  ctx.ellipse(C, C - 1, outerW * 0.28, outerH * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** 绘制一种“连通型”地形（泥土/石板/水）的单个掩码变体到本地 32×32 坐标系。 */
function paintConnectedTerrain(
  ctx: CanvasRenderingContext2D,
  terrainId: string,
  mask: number,
): void {
  const pal = PALETTES[terrainId] ?? PALETTES.dirt;
  const T = ATLAS_TILE;

  if (terrainId === 'grass') {
    paintGrassTile(ctx, mask, TERRAIN_META.findIndex((t) => t.id === terrainId) + 1);
    return;
  }

  // mask=15：四向全连，整块铺满（路口/广场内部），避免角隙。
  if (mask === 15) {
    const grad = ctx.createLinearGradient(0, 0, T, T);
    grad.addColorStop(0, pal.base);
    grad.addColorStop(1, pal.baseDark);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, T, T);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, T, T);
    ctx.clip();
    if (terrainId === 'dirt') paintDirtTexture(ctx, mask, 2);
    else if (terrainId === 'stone') paintStoneTexture(ctx, mask, 3);
    else paintWaterTexture(ctx, mask, 4);
    ctx.restore();
    return;
  }

  // mask=0：孤立贴片，画一个不触及任何边的小圆斑（断头/孤格）。
  if (mask === 0) {
    ctx.fillStyle = pal.edge;
    ctx.beginPath();
    ctx.ellipse(16, 16, 11, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.base;
    ctx.beginPath();
    ctx.ellipse(16, 16, 8.6, 7.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(16, 16, 8.6, 7.6, 0, 0, Math.PI * 2);
    ctx.clip();
    if (terrainId === 'dirt') paintDirtTexture(ctx, mask, 2);
    else if (terrainId === 'stone') paintStoneTexture(ctx, mask, 3);
    else paintWaterTexture(ctx, mask, 4);
    ctx.restore();
    return;
  }

  // 常规接头：先画外描边形状（扩张），再画主色形状，最后在主形状内贴纹理。
  const outline = connectedPath(mask, 11.5, 12.5, 2);
  ctx.fillStyle = pal.edge;
  ctx.fill(outline);

  const inner = connectedPath(mask, 9, 10, 0);
  const grad = ctx.createLinearGradient(0, 0, T, T);
  grad.addColorStop(0, pal.base);
  grad.addColorStop(1, pal.baseDark);
  ctx.fillStyle = grad;
  ctx.fill(inner);

  ctx.save();
  ctx.clip(inner);
  if (terrainId === 'dirt') paintDirtTexture(ctx, mask, 2);
  else if (terrainId === 'stone') paintStoneTexture(ctx, mask, 3);
  else paintWaterTexture(ctx, mask, 4);
  ctx.restore();
}

/** 生成默认图集（canvas + 元信息 + 4 个地形的完整 16 项映射 + 水/火把动画帧）。 */
export function createDefaultAtlas(): DefaultAtlasBundle {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_COLS * ATLAS_TILE;
  canvas.height = ATLAS_ROWS * ATLAS_TILE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建 2D canvas 上下文');
  ctx.imageSmoothingEnabled = false;

  const terrains: TerrainDef[] = TERRAIN_META.map((meta, row) => {
    for (let mask = 0; mask < 16; mask++) {
      const ox = (mask % ATLAS_COLS) * ATLAS_TILE;
      const oy = row * ATLAS_TILE;
      ctx.save();
      // 严格裁剪到本贴片方格，防止过伸笔画污染相邻图集格。
      ctx.beginPath();
      ctx.rect(ox, oy, ATLAS_TILE, ATLAS_TILE);
      ctx.clip();
      ctx.translate(ox, oy);
      paintConnectedTerrain(ctx, meta.id, mask);
      ctx.restore();
    }
    if (meta.id === 'water') {
      // 水分帧：第 4、5 行为动画帧 1、2；第 3 行（原静态水）即帧 0。
      for (let variant = 1; variant < WATER_FRAME_ROWS.length; variant++) {
        const rowIndex = WATER_FRAME_ROWS[variant];
        for (let mask = 0; mask < 16; mask++) {
          const ox = (mask % ATLAS_COLS) * ATLAS_TILE;
          const oy = rowIndex * ATLAS_TILE;
          ctx.save();
          ctx.beginPath();
          ctx.rect(ox, oy, ATLAS_TILE, ATLAS_TILE);
          ctx.clip();
          ctx.translate(ox, oy);
          paintWaterFrameTile(ctx, mask, variant);
          ctx.restore();
        }
      }
    }
    return {
      id: meta.id,
      name: meta.name,
      color: meta.color,
      // 默认布局：静态行内列号 == 掩码和；河水额外映射为 3 帧动画片段。
      mapping:
        meta.id === 'water'
          ? waterAnimatedMapping()
          : Array.from({ length: 16 }, (_, mask): MappingEntry => row * ATLAS_COLS + mask),
    };
  });

  // 火把的 2 帧（第 6、7 行，透明背景）。
  for (let variant = 0; variant < TORCH_FRAME_ROWS.length; variant++) {
    const rowIndex = TORCH_FRAME_ROWS[variant];
    for (let mask = 0; mask < 16; mask++) {
      const ox = (mask % ATLAS_COLS) * ATLAS_TILE;
      const oy = rowIndex * ATLAS_TILE;
      ctx.save();
      ctx.beginPath();
      ctx.rect(ox, oy, ATLAS_TILE, ATLAS_TILE);
      ctx.clip();
      ctx.translate(ox, oy);
      paintTorchTile(ctx, variant);
      ctx.restore();
    }
  }

  // 火把地形：所有掩码槽都指向同一个 2 帧快速片段（每帧 1 拍）。
  terrains.push({
    id: TORCH_TERRAIN_ID,
    name: '火把（动画装饰）',
    color: '#f5a623',
    mapping: Array.from({ length: 16 }, () => torchClip()),
  });

  const dataUrl = canvas.toDataURL('image/png');
  const info: AtlasInfo = {
    name: 'fictional-terrain-atlas.png',
    cols: ATLAS_COLS,
    rows: ATLAS_ROWS,
    tileSize: ATLAS_TILE,
    dataUrl,
  };
  return { canvas, info, terrains };
}

/** 河水动画映射：每个掩码一个 3 帧片段，行 3/4/5 各一帧，每帧 4 拍（共 12 拍周期）。 */
export function waterAnimatedMapping(): MappingEntry[] {
  return Array.from({ length: 16 }, (_, mask): MappingEntry => ({
    kind: 'clips',
    id: `water#${mask}`,
    clips: [
      { frame: WATER_FRAME_ROWS[0] * ATLAS_COLS + mask, beats: WATER_BEATS },
      { frame: WATER_FRAME_ROWS[1] * ATLAS_COLS + mask, beats: WATER_BEATS },
      { frame: WATER_FRAME_ROWS[2] * ATLAS_COLS + mask, beats: WATER_BEATS },
    ],
  }));
}

/** 火把 animate clip：2 帧，每帧 1 拍（共 2 拍周期，快速闪动）。 */
export function torchClip(): AnimClip {
  return {
    kind: 'clips',
    id: 'torch',
    clips: [
      { frame: TORCH_FRAME_ROWS[0] * ATLAS_COLS, beats: TORCH_BEATS },
      { frame: TORCH_FRAME_ROWS[1] * ATLAS_COLS, beats: TORCH_BEATS },
    ],
  };
}

/** 从 dataURL 加载为图像元素（用于重开工程 / 导入 JSON / 上传图集）。 */
export function loadImageFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图集图像加载失败'));
    img.src = dataUrl;
  });
}

/** 供测试 / 自检使用：不依赖 document 的映射断言辅助（映射本身在 terrains 中）。 */
export function defaultTerrainIds(): string[] {
  return TERRAIN_META.map((t) => t.id);
}

// ---- 演示工程：跨块拐弯 + 边界擦除点 + 跨层同类验证层 ----

import type { ProjectData } from '../core/types';
import { uid, nowIso } from '../core/model';

function paintSegment(cells: Record<string, string>, terrain: string, x0: number, y0: number, x1: number, y1: number): void {
  for (const p of bresenhamLine(x0, y0, x1, y1)) {
    cells[`${p.x},${p.y}`] = terrain;
  }
}

function paintRect(cells: Record<string, string>, terrain: string, x0: number, y0: number, x1: number, y1: number): void {
  for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) {
      cells[`${x},${y}`] = terrain;
    }
  }
}

/**
 * 构造题目要求的同一工程：
 *  - 负坐标草地基底（x -48..47, y -36..35，跨多个 16 格块）；
 *  - 泥土路网络含多个恰在分块边界上的拐弯 / 十字（如 (16,16) 角点同时邻接三个块）；
 *  - 水塘跨 x=-16 块边界；石板广场 + 不与土路相连的异质石板引道；
 *  - 一个默认隐藏的“跨层同类”验证层（与主干道同坐标重叠的小段泥路）；
 *  - 文档/自检会指定边界格 (0,16) 作为边界擦除演练点。
 */
export function createDemoProject(bundle: DefaultAtlasBundle): ProjectData {
  const now = nowIso();

  // 层 0：草地基底（大矩形，覆盖负坐标与多个块）。
  const grassCells: Record<string, string> = {};
  paintRect(grassCells, 'grass', -48, -36, 47, 35);

  // 层 1：水塘（大片同相长帧水面，相间错开相位；跨 x=-16 块边界）。
  const waterCells: Record<string, string> = {};
  paintRect(waterCells, 'water', -20, 18, -14, 23);
  delete waterCells['-20,18'];
  delete waterCells['-14,18'];
  delete waterCells['-20,23'];
  delete waterCells['-14,23'];
  // 相位阶梯：相邻列错开 1 拍，整片水呈缓慢行波而不是同一瞬间齐闪。
  const waterPhases: Record<string, number> = {};
  for (const key of Object.keys(waterCells)) {
    const x = Number(key.slice(0, key.indexOf(',')));
    waterPhases[key] = ((x + 20) % 4) - 2; // -2..1 的小整数偏移，含负数。
  }

  // 层 2：石板广场 + 引道（引道末端 (8,-1) 与土路 (8,0) 异质相邻，绝不连接）。
  const stoneCells: Record<string, string> = {};
  paintRect(stoneCells, 'stone', 4, -10, 10, -6);
  paintSegment(stoneCells, 'stone', 8, -6, 8, -1);

  // 层 3：泥土主干道网络（跨块拐弯 / 边界十字 / 断头）。
  const roadCells: Record<string, string> = {};
  paintSegment(roadCells, 'dirt', -40, 0, -2, 0);    // S1 水平西段
  paintSegment(roadCells, 'dirt', -2, 0, -2, 22);     // S2 竖直下，跨 y=16 块界
  paintSegment(roadCells, 'dirt', -2, 16, 20, 16);    // S3 水平，跨 x=0/16 块界
  paintSegment(roadCells, 'dirt', 16, -12, 16, 16);   // S4 竖直，(16,16) 为跨块角
  paintSegment(roadCells, 'dirt', -1, 0, 24, 0);      // S5 水平东段（与 S1 在 -2/-1 相接成 T）
  paintSegment(roadCells, 'dirt', 24, 0, 24, 8);      // S6 右端断头分支
  paintSegment(roadCells, 'dirt', 16, -12, 30, -12);  // S7 顶部横支

  // 层 4：火把装饰层（少量、快速闪动）。沿主干道少量撒点，与大片慢水面形成对比。
  const torchCells: Record<string, string> = {
    '-30,1': TORCH_TERRAIN_ID,
    '-12,1': TORCH_TERRAIN_ID,
    '6,1': TORCH_TERRAIN_ID,
    '18,-13': TORCH_TERRAIN_ID,
    '25,1': TORCH_TERRAIN_ID,
  };
  // 火把相位各异：每个火焰独立闪动，但都由同一全局拍公式求值。
  const torchPhases: Record<string, number> = {
    '-30,1': 0,
    '-12,1': 1,
    '6,1': -1,
    '18,-13': 3,
    '25,1': -3,
  };

  // 层 5：跨层同类验证层（默认隐藏）。与道路层在 (16,0)/(17,0)/(16,-1) 重叠，
  // 但掩码只在本层三格之间计算，绝不会把下层道路当邻居。
  const crossLayerCells: Record<string, string> = {
    '16,0': 'dirt',
    '17,0': 'dirt',
    '16,-1': 'dirt',
  };

  return {
    format: 'ortho-tile-scene',
    formatVersion: 2,
    id: 'demo-crosschunk-verification',
    name: '跨块验证工程（拐弯·边界擦除·反复平移·动画）',
    createdAt: now,
    updatedAt: now,
    timeTick: 0,
    timePlaying: true,
    atlas: bundle.info,
    terrains: bundle.terrains.map((t) => ({
      ...t,
      mapping: t.mapping.map((m): MappingEntry =>
        typeof m === 'number'
          ? m
          : m.kind === 'clips'
            ? { kind: 'clips', id: m.id, clips: m.clips.map((f) => ({ ...f })) }
            : { kind: 'frames', id: m.id, frames: m.frames.map((f) => ({ ...f })) },
      ),
    })),
    layers: [
      { id: 'layer-grass-base', name: '草地基底', visible: true, opacity: 1, cells: grassCells },
      { id: 'layer-water-pond', name: '河水塘（慢·长帧动画）', visible: true, opacity: 0.95, cells: waterCells, phases: waterPhases },
      { id: 'layer-stone-plaza', name: '石板广场', visible: true, opacity: 1, cells: stoneCells },
      { id: 'layer-road-main', name: '泥土主干道', visible: true, opacity: 1, cells: roadCells },
      { id: 'layer-torch', name: '火把（快·短帧动画）', visible: true, opacity: 1, cells: torchCells, phases: torchPhases },
      { id: 'layer-crosscheck', name: '跨层同类验证（默认隐藏）', visible: false, opacity: 1, cells: crossLayerCells },
    ],
  };
}

/** 演示工程建议的初始视图包围盒（内容范围加边距）。 */
export function demoViewBounds(): { minX: number; minY: number; maxX: number; maxY: number } {
  return { minX: -48, minY: -36, maxX: 47, maxY: 35 };
}

export { uid };
