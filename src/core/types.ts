// 正交瓦片编辑器的核心数据模型。
// 关键约定：
//  - 地图坐标为可负整数格坐标；cell (x,y) 占据世界矩形 [x,x+1) × [y,y+1)，y 向下为正。
//  - 图层数组顺序即渲染顺序：index 0 为最底层，数组靠后为上层。
//  - 单元只保存“地形身份”(terrainId)；当前接头掩码与图集索引永远是派生值，不入库。

export type TerrainId = string;
export type LayerId = string;

/** 工具标识 */
export type ToolId = 'brush' | 'rect' | 'erase' | 'pick' | 'inspect' | 'pan';

/** 动画片段中的一帧：图集索引 + 正整数持续拍数。 */
export interface AnimClipFrame {
  frame: number;
  beats: number;
}

/** 动画片段：列图集帧及其持续拍数（"clips" 别名形态）。 */
export interface AnimClipClips {
  kind: 'clips';
  id: string;
  clips: AnimClipFrame[];
}

/** 动画片段："frames" 形态（与 clips 同义，便于外部/文档使用）。 */
export interface AnimClipFrames {
  kind: 'frames';
  id: string;
  frames: AnimClipFrame[];
}

/** 一个动画片段：两种等价形态之一。 */
export type AnimClip = AnimClipClips | AnimClipFrames;

/** 动画片段中的一帧：图集索引 + 正整数持续拍数。 */
export interface AnimClipFrame {
  frame: number;
  beats: number;
}

/**
 * 一个掩码槽对应的映射项：可直接是静态图集索引（number），
 * 也可以是动画片段（AnimClip）。静态项不做动画求值。
 */
export type MappingEntry = number | AnimClip;

/** 一种地形的完整 16 项映射：mapping[mask] = 静态图集索引或动画片段。 */
export interface TerrainDef {
  id: TerrainId;
  name: string;
  /** 长度必须为 16；下标为邻接掩码和（上=1 右=2 下=4 左=8）。 */
  mapping: MappingEntry[];
  /** UI 标识色（不参与渲染）。 */
  color: string;
}

/** 一个有序透明图层；cells 的键为 `${x},${y}`，值为地形身份。 */
export interface LayerData {
  id: LayerId;
  name: string;
  visible: boolean;
  /** 0..1，合成到主画布时的 globalAlpha。 */
  opacity: number;
  cells: Record<string, TerrainId>;
  /** 每格整数相位偏移（键同 cells）。缺省视为 0。 */
  phases?: Record<string, number>;
}

/** 图集元信息 + 原始 PNG dataURL（图集随工程一起保存）。 */
export interface AtlasInfo {
  name: string;
  /** 图集网格列数 / 行数（所有贴片同尺寸正方形）。 */
  cols: number;
  rows: number;
  /** 源图集单片边长（像素）。 */
  tileSize: number;
  /** 原始图集 PNG 的 dataURL，保存/重开时据此重建图像。 */
  dataUrl: string;
}

/** 可序列化的工程文件（IndexedDB 记录与 .tileproj.json 同构）。 */
export interface ProjectData {
  format: 'ortho-tile-scene';
  /** 1 = 旧版（映射全为静态索引）；2 = 支持动画片段/相位/时间位置。 */
  formatVersion: 1 | 2;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  atlas: AtlasInfo;
  terrains: TerrainDef[];
  layers: LayerData[];
  /** 时间位置：暂停时保留的全局整数拍（默认 0）。 */
  timeTick?: number;
  /** 时间位置：动画是否处于播放状态（默认 true）。 */
  timePlaying?: boolean;
}

export interface CellRef {
  layerId: LayerId;
  x: number;
  y: number;
}

/** 动画片段清单（导出录制时附带，便于核对拍号与片段定义）。 */
export interface AnimationManifest {
  msPerBeat: number;
  tick: number;
  playing: boolean;
  terrains: Array<{
    terrainId: string;
    terrainName: string;
    masks: Array<
      | { mask: number; kind: 'static'; atlasIndex: number }
      | {
          mask: number;
          kind: 'animated';
          clipId: string;
          duration: number;
          frames: Array<{ frame: number; beats: number }>;
        }
    >;
  }>;
}

/** 单个格的一次值变化；before/after 为 null 表示该格在该层不存在（空）。 */
export interface CellChange {
  layerId: LayerId;
  x: number;
  y: number;
  before: TerrainId | null;
  after: TerrainId | null;
}

/** 用户指定的导出格矩形（含起点，宽高均为正整数格数）。 */
export interface RegionRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RenderStats {
  mode: 'chunks' | 'direct';
  /** 本帧可见格数量（视口内、所有图层中存在的格去重前的绘制候选数）。 */
  frameVisibleCells: number;
  /** 本帧对图集的 drawImage 贴片次数。 */
  frameTileBlits: number;
  /** 累计贴片绘制次数（块重建内绘制 + 直绘）。 */
  tileBlitsTotal: number;
  /** 累计块重建次数。 */
  chunkRebuildsTotal: number;
  /** 本帧实际重建的块数（编辑后下一帧可见）。 */
  chunkRebuildsLastAction: number;
  /** 当前缓存中的块画布数。 */
  chunksCached: number;
  /** 本帧合成时实际 blit 的缓存块数。 */
  chunksDrawnFrame: number;
  /** 本帧从缓存块画布取用的像素总数（块原生像素）。 */
  retainedPixelsFrame: number;
  /** 累计从缓存块复用的像素数。 */
  retainedPixelsTotal: number;
  /** 累计重建块时重绘的块原生像素数。 */
  rebuiltPixelsTotal: number;
  fps: number;

  // ---- 动画调度指标（分相位分组，只调度下次应换帧的组）----
  /** 当前全局拍号。 */
  animTick: number;
  /** 本帧检查过的动画实例数（分组后只计被调度组内的实例）。 */
  animInstancesChecked: number;
  /** 本帧实际换帧并重绘的实例数。 */
  animFramesChanged: number;
  /** 当前保留的调度分组数（(片段, 相位) 组合）。 */
  animGroupsRetained: number;
  /** 本帧已到期需要检查的分组数。 */
  animGroupsDue: number;
  /** 最近一次因换帧而重建的块数。 */
  animChunksRebuilt: number;
}

export function createEmptyStats(mode: 'chunks' | 'direct'): RenderStats {
  return {
    mode,
    frameVisibleCells: 0,
    frameTileBlits: 0,
    tileBlitsTotal: 0,
    chunkRebuildsTotal: 0,
    chunkRebuildsLastAction: 0,
    chunksCached: 0,
    chunksDrawnFrame: 0,
    retainedPixelsFrame: 0,
    retainedPixelsTotal: 0,
    rebuiltPixelsTotal: 0,
    fps: 0,
    animTick: 0,
    animInstancesChecked: 0,
    animFramesChanged: 0,
    animGroupsRetained: 0,
    animGroupsDue: 0,
    animChunksRebuilt: 0,
  };
}
