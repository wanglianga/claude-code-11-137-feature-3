import { useStore } from '../editor/useStore';
import { TileThumb } from './TileThumb';
import { DIRECTIONS, describeMask } from '../core/masks';

/** 选中格检查器：地形身份、邻接掩码位、真实图集索引（全部为派生值，实时计算）。 */
export function InspectorPanel() {
  const store = useStore();
  const info = store.inspectSelected();
  const layer = info ? store.model?.getLayer(info.ref.layerId) : null;

  return (
    <section className="section">
      <div className="section-head">
        <span>单元格检查器</span>
        {info && (
          <button
            className="mini-btn"
            title="把该格居中到视口"
            onClick={() => store.centerOnCell(info.ref.x, info.ref.y)}
          >
            ⊕
          </button>
        )}
      </div>
      <div className="section-body">
        {!info || !layer ? (
          <div className="inspect-empty">
            选择「检查」工具（快捷键 <code style={codeStyle}>V</code>）后点击画布中的任意格，
            可查看该格所在图层、地形身份、四邻掩码与<strong>真实图集索引</strong>。
            <br /><br />
            提示：掩码只统计<strong>同一图层</strong>内<strong>相同地形身份</strong>的四邻；
            空格与异质地形不连，跨图层不算邻居。
          </div>
        ) : info.terrainId === null ? (
          <div className="inspect-empty">
            格 <strong style={{ color: 'var(--text)' }}>({info.ref.x}, {info.ref.y})</strong>
            <br />
            图层「{layer.name}」在该格为空。
            <br />
            点击有地形的格可查看接头映射。
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 10 }}>
              {info.atlasIndex !== null && <TileThumb index={info.atlasIndex} size={56} className="inspect-tile" />}
              <div>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>{info.terrainName}</div>
                <div style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--text-faint)' }}>
                  id: {info.terrainId}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 3 }}>
                  图层：{layer.name}
                </div>
                <div style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--text-dim)' }}>
                  坐标：({info.ref.x}, {info.ref.y})
                </div>
              </div>
            </div>

            <div className="mask-diagram" aria-label="四邻掩码示意图">
              <span />
              <span className={`mask-cell ${info.mask! & 1 ? 'on' : ''}`} title="上 = 1">↑1</span>
              <span />
              <span className={`mask-cell ${info.mask! & 8 ? 'on' : ''}`} title="左 = 8">←8</span>
              <span className="mask-cell center">格</span>
              <span className={`mask-cell ${info.mask! & 2 ? 'on' : ''}`} title="右 = 2">2→</span>
              <span />
              <span className={`mask-cell ${info.mask! & 4 ? 'on' : ''}`} title="下 = 4">↓4</span>
              <span />
            </div>

            <div className="inspect-grid">
              <span className="k">邻接掩码</span>
              <span className="v">
                {info.mask}（{describeMask(info.mask!)}）
              </span>
              <span className="k">连接方向</span>
              <span className="v">
                {DIRECTIONS.filter((d) => info.mask! & d.bit)
                  .map((d) => `${d.label}·${d.bit}`)
                  .join('、') || '无（孤立贴片）'}
              </span>
              <span className="k">当前图集索引</span>
              <span className="v">
                #{info.atlasIndex} / 共 {store.atlas ? store.atlas.info.cols * store.atlas.info.rows : '?'}
              </span>
              <span className="k">图集格位</span>
              <span className="v">
                列 {info.col} · 行 {info.row}（行优先）
              </span>
              <span className="k">映射来源</span>
              <span className="v" style={{ color: 'var(--ok)' }}>
                terrains[{info.terrainId}].mapping[{info.mask}]
                {info.animated ? '（动画片段）' : ''}
              </span>
            </div>

            {info.animated ? (
              <div className="anim-interpret">
                <div className="ai-title">
                  动画解释 · 拍 t = {store.tick} · 相位偏移 φ = {info.phase >= 0 ? `+${info.phase}` : info.phase}
                </div>
                <div className="ai-line">
                  片段 <code>{info.clipId}</code>，总时长 <strong>{info.clipDuration}</strong> 拍；
                  累计区间（左闭右开）：
                </div>
                <div className="ai-intervals">
                  {info.frameBeats!.map((b, i) => {
                    let start = 0;
                    for (let k = 0; k < i; k++) start += info.frameBeats![k];
                    const on = i === info.frameIndex;
                    return (
                      <span key={i} className={`ai-iv ${on ? 'on' : ''}`}>
                        [{start},{start + b}) → #{info.frameList![i]} · {b}拍
                      </span>
                    );
                  })}
                </div>
                <div className="ai-line" style={{ marginTop: 4, color: 'var(--ok)' }}>
                  非负余数 (t+φ) mod {info.clipDuration} ={' '}
                  {(((store.tick + info.phase) % info.clipDuration!) + info.clipDuration!) % info.clipDuration!}
                  {' '}落在 [{info.frameStart},{info.frameEnd}) → 帧 {info.frameIndex} · 图集 #{info.atlasIndex}
                </div>
                <div className="ai-actions">
                  <label>相位偏移 φ</label>
                  <input
                    type="number"
                    className="num-input"
                    value={info.phase}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isInteger(v)) store.setCellPhase(info.ref.layerId, info.ref.x, info.ref.y, v);
                    }}
                  />
                  <button className="mini-btn" title="相位减 1" onClick={() => store.setCellPhase(info.ref.layerId, info.ref.x, info.ref.y, info.phase - 1)}>−</button>
                  <button className="mini-btn" title="相位加 1" onClick={() => store.setCellPhase(info.ref.layerId, info.ref.x, info.ref.y, info.phase + 1)}>+</button>
                </div>
              </div>
            ) : (
              <p className="atlas-hint" style={{ marginTop: 8 }}>
                图集索引是按当前映射表实时派生的；工程 JSON 只保存地形身份与映射，不保存这个接头索引。
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}

const codeStyle: React.CSSProperties = {
  fontFamily: 'var(--mono)',
  background: 'rgba(0,0,0,.35)',
  padding: '1px 5px',
  borderRadius: 4,
  fontSize: 11,
  color: '#ffd98a',
};
