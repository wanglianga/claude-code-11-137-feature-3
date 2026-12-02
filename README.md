# 正交瓦片场景编辑器 · Ortho Tile Scene Editor

用 **React 18 + TypeScript + Vite + Canvas 2D + IndexedDB** 实现的正交瓦片（tile）场景编辑器。
核心是题目要求的 **16 项邻接掩码自动接头**：沿草地画路时，转弯、十字、断头和接头会随四邻
自动换成正确贴片；擦掉一格后，相邻格不会再保留指向空格的路口。内置一套纯代码绘制的虚构地形
图集（4 种地形 × 16 个掩码变体，外加河水/火把动画帧），工程、图集、映射均可保存、重开、导入导出。
本轮新增 **动画贴片**：映射项可扩展为多帧片段，按全局整数拍 `t` 与每格整数相位 `φ` 用固定公式求帧，
大片水面缓慢起伏、少量火把快速闪动，暂停/拖跳/重开都按同一公式求值。

![主界面](docs/screenshots/01-editor.png)

- 同尺寸正方形贴片图集网格；**每种地形都有完整 16 项映射**（`mapping[mask] = 图集索引 或 动画片段`）。
- 单元只保存**地形身份**；掩码与真实图集索引永远是渲染/检查时的派生值，不写进编辑来源。
- 坐标为**可负整数格**；鼠标经平移缩放逆变换后用 `Math.floor` 落格，负侧不会被截断到 0 格。
- **有序透明图层**：邻居只在同一图层、同一地形身份内计算，另一层的同类道路不算邻居。
- 工具：检查 / 地形笔 / 矩形填充 / 擦除 / 拾取 / 平移；笔划整条一次撤销，撤销恢复身份后重新求接头。
- **动画贴片（本题新增）**：基础地形映射的每一项都可扩展为**静态图或多帧动画片段**；每段列图集帧与
  **正整数持续拍数**，每格带**整数相位偏移**。求帧严格按全局整数拍 `t` 的公式（见下文），
  **暂停 / 拖跳 / 重开 / 进入视口都用同一公式求值，绝不按绘制次数推进**。大片水面用同相长帧缓慢起伏，
  少量火把用短帧快速闪动；镜头的移出移入不会让动画从第一帧重来。
- 渲染二选一：**16×16 离屏分块缓存（脏块重建 + 指标）** 或 **逐格直绘（对照）**；
  实时显示贴片绘制量、块重建次数、缓存块数与保留/重建像素，以及**动画调度指标**（每拍检查实例、实际换帧、保留调度组）。
- 分块动画只在「拍号变化」或「块重新进入视口」时扫描；**只有真正换帧的块才重建**（先 `clearRect`，旧动画像素不会叠在新帧上）。
- PNG 按用户指定格矩形导出，导出后回读文件并与区域预览**逐格像素哈希核对**；隐藏图层不导出。
- **有限区间录制**：按指定整数拍范围导出 PNG 序列 + 拍号清单，**逐帧与同拍预览一致**。
- JSON 保存地形身份、16 项映射、**动画片段 / 相位 / 时间位置**与图集；恢复后**按保存拍号重建调度**（不沿用旧回调/帧下标）。
- 内置「跨块验证工程」：跨 16 格分块边界的拐弯/十字、边界擦除点 `(0,16)`、**跨块动画水塘 + 少量火把**、
  异质不相连的石板引道，以及一个默认隐藏的「跨层同类验证层」。

![主界面（动画水塘 + 火把）](docs/screenshots/anim-editor.png)

![应用内自检 21/21](docs/screenshots/anim-dialog.png)

---

## 一、本地启动

环境要求：Node.js ≥ 20（本工程在 Node 22.14 验证）、npm ≥ 10。仓库已带 `.npmrc`
（registry 指向 `https://registry.npmmirror.com`）。

```bash
# 1. 安装依赖
npm install

# 2. 本地开发（热更新），访问 http://localhost:5173
npm run dev

# 3. 生产构建（先 tsc 严格类型检查，再 Vite 打包到 dist/）
npm run build

# 4. 本地预览构建产物，访问 http://localhost:8080
npm run preview
```

> 容器内所有服务均监听 `0.0.0.0`；端口可在 `vite.config.ts` 调整。

## 二、Docker 一键启动（交付物含 Dockerfile / Compose）

```bash
# 方式 A：Docker Compose（推荐）
docker compose up --build
# 打开 http://localhost:8080 （宿主机 8080 -> 容器 nginx 80）

# 方式 B：原生 docker
docker build -t ortho-tile-editor:1.0.0 .
docker run -d --name ortho-tile-editor -p 8080:80 ortho-tile-editor:1.0.0
# 打开 http://localhost:8080
```

镜像为多阶段构建：`node:22-alpine` 内 `npm ci && npm run build`，产物由
`nginx:1.27-alpine` 托管（`nginx.conf` 含 gzip、哈希资源长缓存与 SPA 回退）。

## 三、测试账号

**本项目是纯前端单机应用，没有后端、没有登录与账号体系，因此不存在测试账号**——
启动后打开浏览器即可使用；首次进入自动载入内置「跨块验证工程」，并写入 IndexedDB 自动保存。

## 四、使用指南

| 操作 | 方式 |
| --- | --- |
| 选择工具 | 顶栏按钮或快捷键 `V` 检查 / `B` 地形笔 / `R` 矩形填充 / `E` 擦除 / `I` 拾取 / `H` 平移 |
| 绘制 / 擦除 | 左键拖拽；笔刷可选 1×1、3×3、5×5；一次拖拽 = 一条笔划 = 一条撤销记录 |
| 矩形批量 | 选「矩形填充/擦除」后左键拖出矩形，松手一次性提交整个格集合 |
| 平移视图 | 右键拖拽、中键拖拽、按住空格拖拽，或选「平移」工具 |
| 缩放 | 滚轮以光标为锚缩放（4–200 px/格）；顶栏 `+/−`、百分比、适应按钮（或按 `F`） |
| 检查格 | 选「检查」点击格子：右侧显示图层、地形身份、掩码位图、位权分解、真实图集索引（列/行）；动画格还显示**片段/区间解释**（拍 t、相位 φ、各帧 [start,end) 区间、非负余数落在哪帧） |
| 改映射 | 左侧「地形与 16 项映射」选地形 → 点 16 个掩码槽之一 → 点下方图集贴片（或直接填索引）；动画槽会显示片段编辑器，可改帧拍数或删除片段 |
| 动画时钟 | 画布左下 HUD 显示 `拍 t=…`，`⏸/▶` 暂停/播放、`◀|`/`|▶` 单拍前后；快捷键 `P` 播放暂停、`,` 上一拍、`.` 下一拍 |
| 动画面板 | 顶栏「动画」：播放/暂停、单拍步进、拖跳到任意整数拍、每拍时长(ms)、列出所有动画片段的帧/拍数并可改拍数，实时显示动画调度指标 |
| 相位偏移 | 检查器选中动画格后可改该格整数相位 φ（`−`/`+` 按钮）；相位在邻接变化换片段后保持不变 |
| 换图集 | 「上传本地图集」需按网格填写列/行/单片像素并校验尺寸；也可一键恢复内置虚构图集（16×8，含动画帧） |
| 图层 | 增删、复制、双击改名、上下移动（数组顺序=自底向上渲染顺序）、眼睛显隐、不透明度滑块 |
| 撤销/重做 | `Ctrl/Cmd+Z`、`Ctrl+Shift+Z` 或 `Ctrl+Y`；顶栏按钮 |
| 保存 | 顶栏「保存」写入 IndexedDB（用当前工程名/输入名）；编辑后 0.9s 防抖自动保存 |
| 重开 | 刷新页面自动恢复自动保存（含时间位置 t 与播放状态）；顶栏「工程」打开命名记录 / 新建 / 载入演示 / 删除 |
| JSON | 「导出JSON」下载 `.tileproj.json`；「导入JSON」选择文件即可恢复（含图集、动画片段、相位、时间位置） |
| PNG | 「导出PNG」填写起点 X/Y 与宽高（格，可负）、倍率 1×/2×/4× → 按**当前拍**导出并自动逐格核对 |
| 录制 | 动画面板「录制 PNG 序列」：指定格矩形、倍率、起始拍、拍数 → 逐拍导出 PNG + 拍号清单，并逐帧与同拍预览核对 |
| 自检 | 顶栏「自检」运行 17 组核心规则 + 4 项浏览器像素/存储/动画检查，共 21 项 |

## 五、核心实现说明

### 1. 16 掩码接头（`src/core/masks.ts`）

位权严格按题目：**上方同类 = 1，右 = 2，下 = 4，左 = 8**，掩码和 `m ∈ 0..15`。
`entry = terrain.mapping[m]`，映射数组长度必须为 16，元素为图集行优先索引（静态）
或动画片段（见第 5 节）。`computeMask(layer, x, y, terrainId)` 只查**同一个 `LayerData`** 的四个键，
键为 `` `${x},${y}` ``；该格为空或邻居地形身份不同都不置位。

内置图集 `src/atlas/defaultAtlas.ts` 为 16 列 × 8 行、单片 32px 的纯代码画布：
第 0..3 行是四种地形（草地/泥土路/石板路/河水）的静态 16 掩码变体，行内第 m 格按掩码方向绘制连通臂、
外描边与确定性纹理；`mask=15` 铺满、`mask=0` 画孤立斑。行 4、5 是河水动画帧 1、2，行 6、7 是火把两帧。
静态地形的默认映射为 `mapping[m] = r*16 + m`，河水映射为 3 帧动画片段（见第 5 节），因此演示工程开箱即有
正确的跨块拐弯/接头美术 + 缓慢起伏的水面与快速闪动的火把。

### 2. 负坐标与视图逆变换（`src/core/coords.ts`）

```
screenCss = worldCell * scale + offset
cell      = floor((screenCss - offset) / scale)   // Math.floor，向负无穷取整
```

`floorCell(-0.2) = -1`、`floorCell(-16.0001) = -17`；分块坐标同样用
`Math.floor(c / 16)`，所以 `(-1,-1)` 属于块 `(-1,-1)`，跨块边界语义一致。
滚轮缩放用 `zoomAt` 保持光标下的世界格不动。

### 3. 批量提交与撤销（`src/core/model.ts`、`history.ts`、`ops.ts`）

- 笔划段先用 Bresenham 连线 + 方形足迹在 `Map<key, terrainId|null>` 中**形成最终格集合**
  （同批去重、集合语义）；矩形同理。
- `SceneModel.commitBatch` 对整个集合做 diff 后统一写入，返回 `CellChange[]`
  （含 `before/after` 地形身份，`null` = 空格）。
- 一次指针拖拽的所有段变化由 `StrokeTransaction` 按格键合并（保留最早 before、最新 after），
  松手时压成**一条**历史；`Ctrl+Z` 整条回滚。
- 撤销/重做只调用 `applyChanges` 恢复地形身份，然后对「变化格 + 四邻」重新标记脏块；
  掩码与贴片在重建块时由当前模型/映射**重新派生**，从不恢复屏幕像素或旧接头索引。

### 4. 分块缓存渲染与指标（`src/render/ChunkRenderer.ts`、`src/core/chunkIndex.ts`）

- 块大小 `CHUNK_SIZE = 16` 格；每个图层一套离屏 canvas，原生分辨率 `16*atlas.tileSize`
  （与视图缩放无关）。主帧按图层顺序 `drawImage` 块画布并应用 `globalAlpha = opacity`。
- 格变化后 `affectedChunkKeys(layerId, changes)` 收集「变化格 + 四邻」所在块键
  （天然覆盖跨块：边界格的邻居在邻块），只重建脏块；重建时 `clearRect` 后按当前模型重算。
- 映射变更通过 `ChunkIndex.markTerrainDirty(terrainId)` **按块重建时记录的地形引用**精确失效；
  换图集/载工程则全量失效并清空块画布。
- 统计（`src/core/types.ts` 的 `RenderStats`，右侧面板 4Hz 刷新）：
  本帧/累计贴片绘制次数、本帧/累计块重建、本帧复用块数、缓存块数、
  本帧/累计保留像素（从缓存块 blit 的源像素）、累计重建像素、FPS、直绘可见格数。
- 「逐格直绘」模式每帧遍历可见格直接 `drawAtlasTile`，平移时贴片绘制量随可见格增长，
  可与分块模式的复用数据直接对比。两种模式共用同一套 `computeMask + drawAtlasTile`，
  接头正确性只有一套实现。

### 5. 动画贴片：求帧公式与分相位调度（`src/core/anim.ts`）

**映射项**：`TerrainDef.mapping[mask]` 是 `MappingEntry = number | AnimClip`——静态图集索引，
或动画片段。片段的两种等价形态：`{kind:'clips',id,clips:[{frame,beats}...]}` 与
`{kind:'frames',id,frames:[...]}`，每帧 `frame` 为图集索引、`beats` 为**正整数持续拍数**。
每格整数相位偏移保存在 `LayerData.phases[cellKey]`（缺省 0，可为负）。

**求帧公式（题目硬性，唯一来源）**：

```
duration = Σ beats_i（拍）
p        = nonNegativeMod(t + φ, duration)     // 非负余数，负数取模也得 [0,duration)
帧 i     = 满足 p ∈ [Σ_{k<i} beats_k , Σ_{k<=i} beats_k) 的唯一 i   // 左闭右开
```

`nonNegativeMod(a,m)` 显式处理负拍/负相位（`-4 mod 3 = 2`），并把 `-0` 归一为 `0`。
示例片段 A(2拍)+B(1拍)、φ=0：t=0,1→A，t=2→B，t=3→A…；负相位/不同周期同样走同一公式。
**暂停、拖跳、重开、进入视口都只调用 `resolveFrame(clip,t,φ)`**，从不以绘制次数累积时间——
全局整数拍 `t` 只由墙钟按固定每拍时长换算（`EditorStore.advanceClock`），与绘制无关。

**分相位调度**（`planAnimSchedule`）：把可见动画实例按 `(clipId, φ)` 分组，每组算出
`nextTickAtOrAfter(clip,t,φ)`——下次换帧的拍号。调度器在 t 未变化时不扫描；
只有「拍号变化」或「块重新进入视口」时才扫描可见块的动画格。
一块在重建时会记下自身的地形引用集合；若其中没有任何动画映射项且无动画帧签名，
则该纯静态块在换拍时被**直接跳过**（草地/道路等大片静态块零扫描成本）。
渲染器把每块每个动画格的当前帧号记入 `ChunkRecord.animFrames`，**只有签名真正变化的块才
`markDirty` 重建**，重建前 `clearRect`，旧动画像素被彻底移除、绝不叠在新帧上；透明帧按图层顺序正常合成。
跳到远拍直接按公式重算，不补跑过期事件（`nextTickAtOrAfter` 从任意 t 一步得到下一边界）。

**邻接变化换片段**：mask 改变可能让某格选中另一个映射项（一个动画片段换成另一个），
但该格的整数 φ 不变，换片段后按新片段周期重新求值，不沿用旧帧下标（`anim-phase-stable-across-clip`）。

**动画不改变连接关系**：掩码只由邻格地形身份决定，求帧只影响绘制用哪一图集索引，
从不写回格数据或掩码；编辑/撤销地形笔划后按当前模型与映射重新派生。

**指标**（`RenderStats` 动画字段）：`animTick`、`animInstancesChecked`（被调度组内的动画格数）、
`animFramesChanged`（实际换帧数）、`animGroupsRetained`（(片段,相位) 组数）、
`animGroupsDue`、`animChunksRebuilt`（换帧重建块数）。

内置图集 `src/atlas/defaultAtlas.ts` 为 16×8、单片 32px：行 0..3 是草地/泥土/石板/河水的
静态 16 掩码变体，行 3 同时是水动画第 0 帧，行 4、5 是水动画第 1、2 帧（每帧 4 拍、共 12 拍，
慢而长），行 6、7 是火把两帧（每帧 1 拍、共 2 拍，快而短）。演示工程的河水塘每格相位按列错开
（含负值），火把格相位各异；两者同处一跳时钟下：水面每 4 拍才换一次、火把每拍都换。

### 6. 持久化与导出（`src/core/storage.ts`、`serialize.ts`、`render/tileDraw.ts`）

- IndexedDB 库 `ortho-tile-scene-editor`，对象仓 `projects`（keyPath `id`）；
  命名工程用工程 id，自动保存固定记录 `__autosave__`（编辑防抖 900ms）。
  存储接口 `ProjectStorage` 另有 `MemoryStorage` 供 Node 测试与降级。
- 工程记录与 `.tileproj.json` 同构（`formatVersion: 2`）：
  `{ format, formatVersion, id, name, timeTick, timePlaying, atlas{...}, terrains[{id,name,color,mapping[16]}], layers[{id,name,visible,opacity,cells,phases}] }`。
  映射项可为索引或动画片段；`phases` 保存每格整数偏移；`timeTick`/`timePlaying` 保存**时间位置**。
  **格数据中没有掩码/图集索引/帧下标字段**；导入时严格校验映射、片段帧索引与整拍数、相位整数、格键坐标与地形引用。
  兼容读取旧版 `formatVersion: 1`（无动画字段）。
- **恢复重建调度**：载入工程时以 `timeTick` 为起点重建动画时钟与调度，
  下一次渲染按保存拍号对每个动画格**重新求帧**，而不是沿用任何旧回调或旧帧像素。
- PNG 导出与对话框预览共用 `renderRegion(…, tick)`（按矩形遍历、跳过隐藏层、应用透明度、
  按拍求帧）；导出后 `canvas.toBlob` → 下载 → 解码回 canvas → `compareCanvasesCellByCell`
  对每格 `tilePx×tilePx` 块做 FNV-1a 像素哈希逐格比对。
- **有限区间录制** `EditorStore.recordSequence`：对 `[startTick, startTick+count)` 逐拍调用
  同一个 `renderRegion(…, tick)` 生成 PNG，再逐帧解码回像素与**同拍预览**逐格哈希核对；
  同时导出每帧 PNG 与 `manifest.json`（拍号清单 + 片段帧定义）。

### 7. 目录结构

```
src/
  core/            纯逻辑（无 DOM 依赖，可被 node:test 直接执行）
    types.ts       数据模型与统计类型（含 AnimClip / MappingEntry / 相位 / 时间位置）
    coords.ts      整数格键、floor 落格、视图变换、分块坐标/脏键规划
    masks.ts       1/2/4/8 掩码、16 项映射校验与索引派生（静态或动画映射项）
    anim.ts        动画求帧公式（非负取余 + 左闭右开区间）、分相位调度、片段校验
    ops.ts         Bresenham 笔划、笔刷足迹、矩形最终格集合规划
    model.ts       SceneModel：批量提交、撤销重放、图层/地形操作、包围盒
    history.ts     历史栈与笔划事务（整条合并）
    chunkIndex.ts  块脏标记与地形引用追踪（DOM 无关账本）
    serialize.ts   ProjectData ↔ JSON 校验/序列化、文件下载
    storage.ts     IndexedDbStorage + MemoryStorage
    selftest.ts    17 组核心规则自检（Node 测试与应用面板共用；含动画公式/调度/片段往返）
    browserSelfTest.ts  浏览器附加检查（真实 Canvas/块像素/动画旧像素清除/IDB）
  atlas/defaultAtlas.ts  程序化虚构图集（含水/火把动画帧）+ 跨块验证演示工程
  render/
    tileDraw.ts    贴片/映射项绘制、区域渲染（按拍求帧）、PNG 回读、逐格哈希核对
    ChunkRenderer.ts     离屏分块缓存渲染器（按拍求帧 + 动画块签名失效）+ 直绘模式 + 指标
  editor/EditorStore.ts  中央仓库（订阅、指针手势、历史、动画时钟、持久化、动作）
  components/      TopBar / CanvasStage / LayerPanel / TerrainPanel /
                   InspectorPanel / StatsPanel / ExportDialog / RecordDialog /
                   AnimationDialog / ProjectsDialog / SelfTestDialog / HelpDialog /
                   Modal / Icon / TileThumb
  App.tsx          布局、全局快捷键、启动初始化、模态与 Toast
test/core.test.ts  node:test 套件
```

---

## 六、验证方式与本次实际执行结果

以下结果均为本仓库在当前隔离容器内**实际执行**得到（运行时：Node v22.14.0、
Python 3.12、Debian 12；无头浏览器为 chrome-headless-shell 131.0.6778.33 + Playwright 1.49）。

### 1. 单元/规则测试（`npm test`）

命令：`npm test`（=`node --import tsx --test test/core.test.ts`）

结果：**tests 7 / pass 7 / fail 0**；其中第 1 个测试聚合了 **17 组核心场景**，全部 PASS：

```
PASS negative-floor            floor(-0.178)=-1；(-1,-1) 属于块 (-1,-1)
PASS mask-bit-order            15→14→12→8→0 位权全部正确；mapping 长度 16
PASS different-terrain-no-connect  异质相邻掩码为 0
PASS cross-layer-isolation     同坐标重叠两层 road 各自掩码 1/2，互不串连
PASS batch-final-set           矩形 30 格一次性提交；重复提交幂等；笔划线段无断点
PASS stroke-undo-recompute     5 格笔划=1 条历史；撤销后相邻格掩码 1→0，重做 0→1
PASS boundary-chunk-invalidation  变化格+四邻脏块集合覆盖跨块左邻/上下邻
PASS chunk-ref-tracking        映射失效命中 1/2 引用块；边界擦除脏键正确
PASS mapping-change-derived    mask=2 真实索引 2→11，格身份与其他映射不变
PASS json-roundtrip            负键/映射/图集 dataURL 往返；非法文件被拒绝
PASS memory-storage            save/list/load/remove 全部通过
PASS demo-boundary-erase       擦除 (0,16) 后邻格掩码 10→8/2，跨块脏键齐备
PASS anim-formula              AB: 10,10,20,10,10,20；负拍/负相位非负取余正确；区间 [0,2)/[2,3)
PASS anim-scheduler            6 个(片段,相位)组；水面 t=4 才换帧、火把 t=1 换帧；远跳 t=1e6 直接得帧 2、下次换帧 1000004
PASS anim-phase-stable-across-clip  φ=1 时 a(t=4)=2、b(t=4)=4：相位不变、按各自周期重求
PASS anim-demo-integrity       水 38 格(慢·12拍) vs 火把 5 格(快·2拍)；相位含负值；掩码与时间无关
PASS anim-serialize-roundtrip  timeTick=37/暂停、相位 -5/7、片段周期 5 全部往返；按保存拍号重求得帧 1
```

另外 6 个独立 test 覆盖：`zoomAt` 光标锚点（负坐标落格）、80×80 矩形 6400 格提交后脏块 ≤36 且角点掩码为 6、
`floorCell(-16.0001)=-17`、`nonNegativeMod` 负数取余（含 `-0` 归一）、
`frameInterval / nextTickAtOrAfter` 与逐拍模拟逐拍一致（含负相位，40 拍）、
调度器「远跳不补跑 + 负相位分组」。

### 2. 类型检查与生产构建（`npm run build`）

`tsc -b`（strict + noUnusedLocals/Parameters）零错误；Vite 构建成功，64 个模块：

```
dist/index.html                   0.44 kB │ gzip:  0.34 kB
dist/assets/index-*.css          21.22 kB │ gzip:  4.98 kB
dist/assets/index-*.js          271.40 kB │ gzip: 91.71 kB
✓ built in 1.64s
```

`npm run dev` 启动后 `http://127.0.0.1:5173/` 返回 200；`npm run preview` 在 8080 返回 200 且引用最新哈希产物。
`docker-compose.yml` 已用 PyYAML 解析校验通过（服务 `tile-scene-editor`，端口 `8080:80`）。

> 说明：当前验证容器内没有 docker CLI / daemon，且执行用户非 root，因此**未实际构建/运行
> Docker 镜像**；Dockerfile 与 Compose 按标准多阶段/nginx 写法提供，在有 Docker 的环境执行
> `docker compose up --build` 即可一键启动。应用本身已通过下方真实浏览器端到端验证。

### 3. 真实浏览器端到端验证（Playwright + headless Chromium）

本容器无 root 且缺系统库，验证时把 Playwright 下载的 `chrome-headless-shell` 所需共享库
（libatk/libgbm/libdrm/libxkbcommon 等，来自 Debian bookworm 官方源）解包到本地目录，
通过 `LD_LIBRARY_PATH` 启动；驱动脚本以 1440×900 打开 `http://127.0.0.1:8080/`（生产构建产物），
全程监听 `pageerror` 与 `console.error`。**全程 pageErrors=0、consoleErrors=0**。实际执行结论：

1. **in-app-selftest**：打开应用内自检面板，**21/21 全部通过**（核心规则 17/17 + 浏览器检查 4/4）。
   浏览器四项为 `browser-export`（导出逐格核对/隐藏层排除）、`browser-chunk-stale`
   （边界擦除旧块不盖回新接头，像素级）、**`browser-anim-chunks`**（水塘块拍 0 与重复拍 0 稳定、
   拍 0≠拍 4、增量(拍0→拍4) 与全新拍4 块逐像素一致——证明换帧清除旧像素而非叠加）、`browser-idb`。
2. **时钟暂停冻结 tick**：`setPlaying(false)` 后等待 1.2s，`tick` 不变（`pauseFreezes=true`）。
3. **播放推进 tick**：`setPlaying(true)` 后 1.5s，`tick` 前进（实测 +6 拍，即每拍 250ms）。
4. **拖跳远拍直接重算**：`setTick(123456)` 后水面格求出 `frameIndex=2, #86`；
   再 `setTick(123457)` → `frameIndex=0, #54`；回到 `t=0` → `frameIndex=2, #86`。
   全程无补跑；同拍重复渲染像素稳定。
5. **调度指标（真实分块）**：静止同拍帧 `animInstancesChecked=0, animChunksRebuilt=0`（长时间不变的水面零工作）；
   把拍从 0 跳到 4 的那一帧 `animInstancesChecked=40, animFramesChanged=38, animGroupsRetained=22,
   animChunksRebuilt=2`（只有真正换帧的水塘块被重建）；下一帧又归 0。连续 60 拍逐拍推进累计
   重建 223 块次、贴片重绘 2158 次（火把每拍换帧主导）。
6. **主画布像素随拍变化**：固定视图居中水塘，截取主画布 `toDataURL`——`t=0`/`t=1`/`t=4` 三者哈希互异
   （水面在 t=4 换帧、火把在 t=1 换帧），证明屏幕像素确实随拍号变化而非静止。
7. **有限区间录制逐帧核对**：`recordSequence(rect, 1, 0, 12)` 渲染 12 拍；逐帧把 PNG 解码回像素，
   与**同拍** `renderRegion(…, tick)` 逐格哈希比对：**432/432 格完全一致，12 帧全部通过、0 错误**；
   12 帧像素哈希两两不同（每拍都有变化），输出 512×512 尺寸一致。
8. **编辑重求**：改水片段首帧拍数 4→7 后周期 12→15；删除片段后该槽变回 `number`（静态）；
   相位 φ 在邻接/编辑后保持 −1；隐藏再显示火把层后，t=1 火把格正确显示帧 1（`#112`）。
9. **持久化 + 重开**：暂停在 `t=37`、命名保存后刷新页面；恢复后 `tick=37、playing=false`、
   相位 −1、按保存拍号重求得帧 0、火把地形仍在——证明保存的是片段/偏移/时间位置，恢复时重建调度。
10. **无错误**：以上全流程无未捕获异常、无 console error。

证据截图见 `docs/screenshots/`（PNG 为本地验证产物，按仓库 `.gitignore` 不入库；可由上述浏览器脚本复现）：

| 文件 | 内容 |
| --- | --- |
| `anim-editor.png` | 主界面：跨块水塘缓慢起伏 + 少量火把，HUD 显示拍 t 与播放控制、动画调度指标 |
| `anim-dialog.png` | 动画面板：时钟控制、拖跳、每拍时长、水面 3 帧片段（#48/#64/#80 各 4 拍）拍数可改 |
| `anim-inspector.png` | 检查器：选中水格显示 拍 t=5 / φ=−1、区间 [0,4)/[4,8)/[8,12)、非负余数 (t+φ) mod 12=4 落在 [4,8) → 帧 1 → #70 |

### 4. 题目验收点 → 验证对照

| 题目要求 | 落地位置 | 已执行的验证 |
| --- | --- | --- |
| 沿路画路、转弯接头随邻格自动换贴片 | `masks.ts` + 内置 16 变体图集 + 演示网络 | 单测位权序列；浏览器截图可见跨块拐弯/十字；自检像素级 |
| 擦一格后旁边不留通往空处的路口 | 脏块规划含四邻 + 重建重算掩码 | `demo-boundary-erase`（掩码 10→8/2）；`browser-chunk-stale` 像素断言 |
| React/TS/Canvas/IndexedDB | 全栈前端工程 | `tsc` strict + build 通过；浏览器 E2E 全流程 |
| 本地图集 + 虚构地形，可保存/重开/导出小场景，图集随工程 | `defaultAtlas.ts`、`storage.ts`、`serialize.ts` | IDB 往返单测 + 浏览器 reload 恢复 + JSON 往返单测 |
| 同尺寸正方形网格、每地形完整 16 项映射 | `TerrainDef.mapping[16]` + 映射编辑器 | 12 场景断言长度/范围；面板 16 槽可编辑 |
| 身份存储；上1右2下4左8求和；空格/异类不连 | `computeMask` | `mask-bit-order`、`different-terrain-no-connect` |
| 可负整数坐标 + 有序透明图层；跨层不邻居 | `coords.ts`、`LayerData[]` | `negative-floor`、`cross-layer-isolation`、reload 截图 |
| 逆变换后 floor 落格（负侧不用截断） | `screenToCell/floorCell` | 专门断言 `-0.178→-1` 等 |
| 地形笔/矩形/擦除/拾取/笔划撤销 | `EditorStore` 手势 + `HistoryStack` | 真实鼠标笔划 + Ctrl+Z E2E；撤销重算单测 |
| 批量先成最终集合再更新格与四邻；撤销恢复身份重求接头 | `ops.ts`/`commitBatch`/`invalidateChanges` | `batch-final-set`、`stroke-undo-recompute` |
| 分块/直绘二选一 + 绘制量/块重建/保留像素 | `ChunkRenderer` + `StatsPanel` | 主界面指标截图（首帧 256 块重建、稳态帧 0 重建、保留像素累计） |
| 跨块拐弯、边界擦除、反复平移同一工程 | `createDemoProject` | 演示工程含全部要素；E2E 截图与自检 |
| 图层顺序/显隐/透明决定画面；选格看地形/掩码/真实索引 | `LayerPanel`/`InspectorPanel` | 面板与检查器截图；`inspectSelected` 派生 |
| PNG 按指定矩形导出并与预览逐格核对；隐藏层不导出 | `ExportDialog` + `tileDraw` | 6912/6912 哈希一致 E2E；隐藏层差异自检 |
| JSON 保地形和图集引用，不冒充接头索引 | `serialize.ts` | `json-roundtrip` 断言无 `mask/atlasIndex` 字段 |
| 验证负坐标/跨层/换映射/整笔划撤销/关闭重开/旧块不盖新接头 | `selftest.ts` + `browserSelfTest.ts` | 全部在 `npm test` 与应用自检/E2E 中实际执行通过 |
| 映射项扩展为静态图或动画片段，每帧图集索引 + 正整数持续拍数 | `types.ts` `MappingEntry`、`AnimClip` | `anim-formula`、`anim-serialize-roundtrip`；动画面板帧/拍数可改 |
| 每格整数相位偏移（可为负） | `LayerData.phases` + `model.getPhase/setPhase` | `anim-formula`（负相位）、`anim-demo-integrity`（相位含负值） |
| 全局整数拍 t + 偏移对总时长取非负余数，左闭右开累计区间选帧 | `anim.ts` `nonNegativeMod/frameIndexAtPhase` | `anim-formula`：A(2拍)/B(1拍) t=0,1→A,2→B,3→A；负拍/负相位取余 |
| 暂停/拖跳/重开都按公式求值，不按绘制次数推进 | `EditorStore.advanceClock/setTick` + `resolveFrame` | 浏览器：暂停冻结 tick、拖跳 123456/123457 直接重算、同拍像素稳定 |
| 大片同相长帧水面 + 少量短帧火把；镜头移走再回不自第一帧重来 | `defaultAtlas.ts` 水/火把帧 + 演示工程 | 主画布 t=0/1/4 哈希互异；远跳直接求帧；`anim-demo-integrity` |
| 邻接变化换片段但相位不变，按新周期求（不沿用旧帧下标） | `anim.ts` + 渲染按 `(地形,新mask,φ,t)` 重求 | `anim-phase-stable-across-clip`；检查器显示片段/区间 |
| 分相位分组调度，只调度下次应换帧的组；跳到远拍直接重算不补跑 | `anim.ts` `planAnimSchedule/nextTickAtOrAfter` + ChunkRenderer 块签名 | `anim-scheduler`；浏览器实测同拍 0 工作、换帧只重建变动块、远跳一步重算 |
| 记录每拍检查实例/实际换帧/保留调度项 | `RenderStats` 动画字段 + StatsPanel + 动画面板 | 浏览器：同拍 `checked=0`；t0→t4 `checked=40,changed=38,groups=22,rebuilt=2` |
| 反复拖跳与平移看未出现区域相位正确 | `ChunkRenderer` 视口重入扫描 + 按拍求帧 | 浏览器：远跳/隐藏再显示层后火把帧正确（t=1→#112） |
| 动画更新不改变地形连接关系 | 掩码只由邻格身份决定，求帧仅影响绘制索引 | `anim-demo-integrity`（掩码与时间无关） |
| 缓存块旧动画像素须移除，不叠新帧；透明帧按层次序合成 | `rebuildChunk` 先 `clearRect` + 图层顺序合成 | `browser-anim-chunks`：增量(拍0→拍4) 与全新拍4 逐像素一致 |
| 编辑器提供当前拍、选中格片段/区间解释、暂停单拍 | `CanvasStage` HUD + `AnimationDialog` + `InspectorPanel` | 浏览器截图 anim-inspector（拍/φ/区间/余数） |
| 有限区间录制：指定整数拍范围导出 PNG 序列及拍号清单，逐帧与同拍预览一致 | `EditorStore.recordSequence` + `RecordDialog` | 浏览器：12 帧 **432/432 格逐帧一致**，manifest 导出 |
| 保存片段/偏移/时间位置，恢复重建调度而非旧回调 | `serialize.ts`（timeTick/timePlaying/phases/clips） | `anim-serialize-roundtrip`；浏览器：reload 后 t=37 暂停、帧重算 |
| 删除片段/改帧时长/撤销笔划/隐藏再显示都按新引用重求帧 | `removeMappingClip/setClipFrameBeats` + 失效路径 | 浏览器：改拍数周期 12→15、删片段→静态、隐藏再显示火把帧正确 |

## 七、数据与隐私

- 所有数据仅保存在浏览器本地 IndexedDB（库名 `ortho-tile-scene-editor`）与你主动导出的
  JSON/PNG 文件中；应用不发起任何网络请求（依赖仅在构建期安装）。
- 内置图集由代码生成；上传的图集以 dataURL 嵌入工程记录与 JSON，因此工程文件自包含。
- 清除浏览器站点数据会删除 IndexedDB 工程；请用「导出JSON」做长期备份。

## 八、开发备注

- 核心逻辑（`src/core`）不依赖 DOM/React，`npm test` 直接用 tsx 执行；
  应用内「自检」面板复用同一套 `runCoreSelfTests()`，并追加浏览器像素/存储/动画检查。
- 动画的求帧与调度全部在 `src/core/anim.ts`（纯函数），因此可在 Node 里逐拍模拟校对：
  测试断言 `frameInterval / nextTickAtOrAfter` 与手写逐拍模拟在含负相位的 40 拍上完全一致。
- 若在无桌面库的精简 Linux 容器中运行无头浏览器，需要 Chromium 依赖库
  （libatk、libgbm、libdrm、libxkbcommon、libXi 等）。本容器无 root，验证时把 Debian bookworm
  官方源里的这些 `.deb` 解包到本地目录并通过 `LD_LIBRARY_PATH` 提供给 Playwright 下载的
  `chrome-headless-shell` 启动；本仓库的 Docker 镜像基于 node/nginx，不包含浏览器，
  浏览器验证仅在开发容器中按需进行。
- 复现浏览器验证的最小步骤（在有 Playwright 的环境中）：`npm run build && npm run preview`，
  然后以 1440×900 打开 `http://127.0.0.1:8080/`，读取 `window.__editorStore` 执行
  `setPlaying/ setTick / recordSequence` 即可复现第 6 节各项断言。
