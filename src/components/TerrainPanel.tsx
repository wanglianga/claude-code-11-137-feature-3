import { useEffect, useRef, useState } from 'react';
import { useStore } from '../editor/useStore';
import { TileThumb } from './TileThumb';
import { Icon } from './Icon';
import { DIRECTIONS, staticFrameIndex } from '../core/masks';
import { clipDuration, clipFrameList } from '../core/anim';

function maskShort(mask: number): string {
  if (mask === 0) return '0';
  return DIRECTIONS.filter((d) => mask & d.bit)
    .map((d) => d.short)
    .join('');
}

/** 图集点选画布：把整张图集按网格画出，点击返回行优先索引。 */
function AtlasPicker({ onPick }: { onPick: (index: number) => void }) {
  const store = useStore();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const atlas = store.atlas;
  const version = store.version;
  const { cols, rows } = atlas?.info ?? { cols: 16, rows: 4 };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !atlas) return;
    const T = 18; // 逻辑绘制单元
    canvas.width = cols * T;
    canvas.height = rows * T;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const ts = atlas.info.tileSize;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.drawImage(atlas.image, c * ts, r * ts, ts, ts, c * T, r * T, T, T);
      }
    }
    // 网格线 + 索引标注（每格左上角小字）。
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 0; c <= cols; c++) {
      ctx.moveTo(c * T + 0.5, 0);
      ctx.lineTo(c * T + 0.5, rows * T);
    }
    for (let r = 0; r <= rows; r++) {
      ctx.moveTo(0, r * T + 0.5);
      ctx.lineTo(cols * T, r * T + 0.5);
    }
    ctx.stroke();
    ctx.font = '8px monospace';
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillRect(c * T + 1, r * T + 1, 11, 9);
        ctx.fillStyle = '#cfe0ff';
        ctx.fillText(String(r * cols + c), c * T + 2, r * T + 9);
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
      }
    }
  }, [atlas, cols, rows, version]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !atlas) return;
    const rect = canvas.getBoundingClientRect();
    const c = Math.floor(((e.clientX - rect.left) / rect.width) * cols);
    const r = Math.floor(((e.clientY - rect.top) / rect.height) * rows);
    if (c < 0 || c >= cols || r < 0 || r >= rows) return;
    onPick(r * cols + c);
  };

  return (
    <canvas
      ref={canvasRef}
      className="atlas-picker"
      onClick={handleClick}
      title="点击任意图集贴片，赋给当前选中的掩码槽"
    />
  );
}

export function TerrainPanel() {
  const store = useStore();
  const terrains = store.model?.data.terrains ?? [];
  const activeTerrain = store.model?.getTerrain(store.activeTerrainId) ?? terrains[0];
  const [selectedMask, setSelectedMask] = useState(6);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [grid, setGrid] = useState({ cols: 16, rows: 4, tileSize: 32 });

  // 工程/图集切换时同步网格输入。
  const atlasDataUrl = store.model?.data.atlas.dataUrl;
  useEffect(() => {
    const info = store.model?.data.atlas;
    if (info) setGrid({ cols: info.cols, rows: info.rows, tileSize: info.tileSize });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atlasDataUrl]);

  if (!activeTerrain) return null;
  const entry = activeTerrain.mapping[selectedMask];
  const currentIndex = staticFrameIndex(activeTerrain, selectedMask);
  const activeClip = typeof entry === 'number' ? null : entry;
  const totalTiles = (store.atlas?.info.cols ?? 16) * (store.atlas?.info.rows ?? 8);

  const pickAtlasTile = (index: number) => {
    // 点选图集贴片：把该掩码槽设为静态索引（会移除此槽的动画片段）。
    store.setMappingEntry(activeTerrain.id, selectedMask, index);
  };

  const onUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      await store.uploadAtlas(file, grid);
    } catch (e) {
      store.showToast((e as Error).message, 'error');
    }
  };

  return (
    <section className="section">
      <div className="section-head">
        <span>地形与 16 项映射</span>
        <div className="head-actions">
          <button
            className="mini-btn"
            title="恢复内置虚构图集"
            onClick={() => store.restoreDefaultAtlas()}
          >
            <Icon name="reset" />
          </button>
        </div>
      </div>
      <div className="section-body">
        <div className="terrain-grid">
          {terrains.map((t) => (
            <button
              key={t.id}
              className={`terrain-chip ${t.id === activeTerrain.id ? 'active' : ''}`}
              onClick={() => store.setActiveTerrain(t.id)}
              title={`${t.name}（绘制身份 ${t.id}）`}
            >
              <TileThumb index={staticFrameIndex(t, 15)} size={26} className="terrain-swatch" />
              <span>
                <span className="t-name" style={{ display: 'block' }}>{t.name}</span>
                <span className="t-id">{t.id}</span>
              </span>
            </button>
          ))}
        </div>

        <div className="mapping-current">
          <TileThumb index={currentIndex} size={44} className="big-tile" />
          <div className="mc-info">
            <div className="mc-title">{activeTerrain.name} · 掩码 {selectedMask}（{maskShort(selectedMask)}）</div>
            <div className="mc-sub">
              {selectedMask === 0
                ? '0 孤立（无连接方向）'
                : DIRECTIONS.filter((d) => selectedMask & d.bit)
                    .map((d) => `${d.label}=${d.bit}`)
                    .join(' + ')}{' '}
              → {activeClip ? `动画片段「${activeClip.id}」周期 ${clipDuration(activeClip)} 拍` : `图集索引 #${currentIndex}`}
            </div>
            {activeClip ? (
              <div className="clip-editor">
                <div className="clip-row clip-head">
                  <span>帧#</span><span>图集索引</span><span>拍数</span>
                </div>
                {clipFrameList(activeClip).map((f, i) => (
                  <div className="clip-row" key={i}>
                    <span>帧 {i}</span>
                    <span className="mono">#{f.frame}</span>
                    <input
                      type="number"
                      className="num-input beats-input"
                      min={1}
                      value={f.beats}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isInteger(v) && v >= 1) {
                          store.setClipFrameBeats(activeTerrain.id, selectedMask, i, v);
                        }
                      }}
                    />
                  </div>
                ))}
                <button className="btn tiny" onClick={() => store.removeMappingClip(activeTerrain.id, selectedMask)}>
                  删除片段（改回静态首帧 #{currentIndex}）
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 5 }}>
                <label style={{ fontSize: 10.5, color: 'var(--text-faint)' }}>索引直改</label>
                <input
                  type="number"
                  className="num-input"
                  style={{ width: 70, padding: '3px 6px' }}
                  min={0}
                  max={totalTiles - 1}
                  value={currentIndex}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isInteger(v) && v >= 0 && v < totalTiles) {
                      store.setMappingEntry(activeTerrain.id, selectedMask, v);
                    }
                  }}
                />
              </div>
            )}
          </div>
        </div>

        <div className="mask-grid" title="16 个掩码槽：上=1 右=2 下=4 左=8，求和决定贴片">
          {Array.from({ length: 16 }, (_, mask) => {
            const e = activeTerrain.mapping[mask];
            const idx = staticFrameIndex(activeTerrain, mask);
            const animated = typeof e !== 'number';
            return (
              <button
                key={mask}
                className={`mask-slot ${mask === selectedMask ? 'selected' : ''} ${animated ? 'animated' : ''}`}
                onClick={() => setSelectedMask(mask)}
                title={`掩码 ${mask}（${maskShort(mask)}）→ ${animated ? `动画片段 #${idx}…` : `图集 #${idx}`}`}
              >
                <TileThumb index={idx} size={72} fill className="slot-tile" />
                {animated && <span className="slot-anim">▶</span>}
                <span className="slot-idx">#{idx}</span>
                <span className="slot-mask">{mask}</span>
              </button>
            );
          })}
        </div>
        <p className="atlas-hint">
          点击上方掩码槽选中，再在下方图集里点选贴片即可改映射；修改后所有引用该地形的脏块立即重建，
          已画场景无需重画即换接头。
        </p>

        <div className="atlas-picker-wrap">
          <AtlasPicker onPick={pickAtlasTile} />
          <div className="atlas-actions">
            <button className="btn" onClick={() => fileRef.current?.click()}>
              <Icon name="upload" /> 上传本地图集
            </button>
            <button
              className="btn"
              onClick={() => store.resetTerrainMapping(activeTerrain.id)}
              title="把该地形 16 项映射恢复为默认行内布局"
            >
              <Icon name="reset" /> 重置此地形映射
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="file-hidden"
              onChange={(e) => {
                void onUpload(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>
          <div className="form-row" style={{ marginTop: 8, marginBottom: 0 }}>
            <label style={{ minWidth: 'auto' }}>网格</label>
            <input
              className="num-input"
              type="number"
              min={1}
              value={grid.cols}
              title="图集列数"
              onChange={(e) => setGrid((g) => ({ ...g, cols: Number(e.target.value) }))}
            />
            <span style={{ color: 'var(--text-faint)' }}>列 ×</span>
            <input
              className="num-input"
              type="number"
              min={1}
              value={grid.rows}
              title="图集行数"
              onChange={(e) => setGrid((g) => ({ ...g, rows: Number(e.target.value) }))}
            />
            <span style={{ color: 'var(--text-faint)' }}>行，单片</span>
            <input
              className="num-input"
              type="number"
              min={1}
              value={grid.tileSize}
              title="单片像素边长"
              onChange={(e) => setGrid((g) => ({ ...g, tileSize: Number(e.target.value) }))}
            />
            <span style={{ color: 'var(--text-faint)' }}>px</span>
          </div>
          <p className="atlas-hint">
            图集必须是同尺寸正方形贴片网格；上传时按上述网格校验尺寸。原图集 PNG 会随工程一起存入 IndexedDB / JSON。
          </p>
        </div>
      </div>
    </section>
  );
}
