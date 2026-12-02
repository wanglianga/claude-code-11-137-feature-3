import { useStore } from '../editor/useStore';
import { Icon } from './Icon';

function fmt(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
}

/** 渲染管线指标：贴片绘制量、块重建、缓存保留像素——用于验证分块复用的实际收益。 */
export function StatsPanel() {
  const store = useStore();
  const s = store.stats;

  return (
    <section className="section">
      <div className="section-head">
        <span>渲染指标</span>
        <div className="head-actions">
          <button className="mini-btn" title="清零累计计数并清空块缓存" onClick={() => store.resetStats()}>
            <Icon name="reset" />
          </button>
        </div>
      </div>
      <div className="section-body">
        <div className="stats-mode-row">
          <div className="seg">
            <button
              className={store.renderMode === 'chunks' ? 'active' : ''}
              onClick={() => store.setRenderMode('chunks')}
            >
              分块缓存
            </button>
            <button
              className={store.renderMode === 'direct' ? 'active' : ''}
              onClick={() => store.setRenderMode('direct')}
            >
              逐格直绘
            </button>
          </div>
          <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--text-dim)' }}>
            {Math.round(s.fps)} FPS
          </span>
        </div>

        <div className="stats-grid">
          <div className="stat-card accent">
            <div className="stat-label">本帧贴片绘制</div>
            <div className="stat-value">{s.frameTileBlits}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">累计贴片绘制</div>
            <div className="stat-value">{fmt(s.tileBlitsTotal)}</div>
          </div>
          <div className="stat-card warn">
            <div className="stat-label">本帧块重建</div>
            <div className="stat-value">{s.chunkRebuildsLastAction}</div>
          </div>
          <div className="stat-card warn">
            <div className="stat-label">累计块重建</div>
            <div className="stat-value">{s.chunkRebuildsTotal}</div>
          </div>
          <div className="stat-card good">
            <div className="stat-label">本帧复用块</div>
            <div className="stat-value">{s.chunksDrawnFrame}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">缓存块数</div>
            <div className="stat-value">{s.chunksCached}</div>
          </div>
          <div className="stat-card good">
            <div className="stat-label">本帧保留像素</div>
            <div className="stat-value">{fmt(s.retainedPixelsFrame)}</div>
          </div>
          <div className="stat-card good">
            <div className="stat-label">累计保留像素</div>
            <div className="stat-value">{fmt(s.retainedPixelsTotal)}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">累计重建像素</div>
            <div className="stat-value">{fmt(s.rebuiltPixelsTotal)}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">直绘可见格/帧</div>
            <div className="stat-value">{s.mode === 'direct' ? s.frameVisibleCells : '—'}</div>
          </div>
          <div className="stat-card accent">
            <div className="stat-label">动画拍 t</div>
            <div className="stat-value">{s.animTick}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">检查动画实例</div>
            <div className="stat-value">{s.animInstancesChecked}</div>
          </div>
          <div className="stat-card good">
            <div className="stat-label">实际换帧</div>
            <div className="stat-value">{s.animFramesChanged}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">保留调度组</div>
            <div className="stat-value">{s.animGroupsRetained}</div>
          </div>
          <div className="stat-card warn">
            <div className="stat-label">换帧重建块</div>
            <div className="stat-value">{s.animChunksRebuilt}</div>
          </div>
        </div>

        <p className="stats-note">
          分块模式：编辑只重建「变化格+四邻」所在的 16×16 块（跨块边界会连带邻块），
          反复平移时所有可见块直接 drawImage 复用，计入「保留像素」；
          切到「逐格直绘」后平移会每帧重画全部可见贴片，可对比「累计贴片绘制」增长。
          动画只在「拍号变化」或「块重新进入视口」时扫描可见块的动画格签名；
          只有真正换帧的块才重建（先 clearRect，旧动画像素不会叠在新帧上）。
          检查实例只计被调度组内的动画格，长时间不变的水面不产生工作。
        </p>
      </div>
    </section>
  );
}
