import { useState } from 'react';
import { useStore } from '../editor/useStore';
import { Icon } from './Icon';
import { parseCellKey } from '../core/coords';

export function LayerPanel() {
  const store = useStore();
  const layers = store.model?.data.layers ?? [];
  // 面板自上而下显示“顶层 -> 底层”，与渲染合成顺序相反。
  const ordered = [...layers].reverse();
  const activeLayer = store.model?.getLayer(store.activeLayerId) ?? null;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  const cellCount = (id: string) => {
    const l = layers.find((x) => x.id === id);
    return l ? Object.keys(l.cells).length : 0;
  };

  const boundsOf = (id: string) => {
    const l = layers.find((x) => x.id === id);
    if (!l) return '';
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const k of Object.keys(l.cells)) {
      const { x, y } = parseCellKey(k);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    return Number.isFinite(minX) ? `x ${minX}..${maxX} · y ${minY}..${maxY}` : '空图层';
  };

  return (
    <section className="section">
      <div className="section-head">
        <span>图层（{layers.length}）· 上为顶层</span>
        <div className="head-actions">
          <button className="mini-btn" title="新建图层" onClick={() => store.addLayer()}>
            <Icon name="plus" />
          </button>
        </div>
      </div>
      <div className="section-body">
        {ordered.map((l) => {
          const isActive = l.id === store.activeLayerId;
          const arrayIndex = layers.findIndex((x) => x.id === l.id);
          const isTop = arrayIndex === layers.length - 1;
          const isBottom = arrayIndex === 0;
          return (
            <div
              key={l.id}
              className={`layer-item ${isActive ? 'active' : ''}`}
              onClick={() => store.setActiveLayer(l.id)}
            >
              <button
                className={`layer-eye ${l.visible ? '' : 'off'}`}
                title={l.visible ? '隐藏图层' : '显示图层'}
                onClick={(e) => {
                  e.stopPropagation();
                  store.toggleLayerVisible(l.id);
                }}
              >
                <Icon name={l.visible ? 'eye' : 'eyeOff'} />
              </button>
              <div className="layer-name">
                {editingId === l.id ? (
                  <input
                    autoFocus
                    value={draft}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => {
                      store.renameLayer(l.id, draft);
                      setEditingId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                  />
                ) : (
                  <div
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setEditingId(l.id);
                      setDraft(l.name);
                    }}
                    title="双击重命名"
                  >
                    {l.name}
                  </div>
                )}
                <div className="layer-meta">
                  {cellCount(l.id)} 格 · {l.visible ? `不透明度 ${Math.round(l.opacity * 100)}%` : '已隐藏'}
                  <br />
                  {boundsOf(l.id)}
                </div>
              </div>
              <div className="layer-order">
                <button
                  className="mini-btn"
                  title="上移（更靠近顶层）"
                  disabled={isTop}
                  onClick={(e) => {
                    e.stopPropagation();
                    store.moveLayer(l.id, 1);
                  }}
                >
                  <Icon name="up" />
                </button>
                <button
                  className="mini-btn"
                  title="下移（更靠近底层）"
                  disabled={isBottom}
                  onClick={(e) => {
                    e.stopPropagation();
                    store.moveLayer(l.id, -1);
                  }}
                >
                  <Icon name="down" />
                </button>
              </div>
              <div className="layer-op">
                <button
                  className="mini-btn"
                  title="复制图层"
                  onClick={(e) => {
                    e.stopPropagation();
                    store.duplicateLayer(l.id);
                  }}
                >
                  <Icon name="copy" />
                </button>
                <button
                  className="mini-btn"
                  title="删除图层"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (layers.length <= 1) {
                      store.showToast('至少保留一个图层', 'error');
                      return;
                    }
                    store.removeLayer(l.id);
                  }}
                >
                  <Icon name="trash" />
                </button>
              </div>
            </div>
          );
        })}

        {activeLayer && (
          <div className="opacity-row" onClick={(e) => e.stopPropagation()}>
            <label>活动层透明</label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={activeLayer.opacity}
              onChange={(e) => store.setLayerOpacity(activeLayer.id, Number(e.target.value))}
            />
            <span className="opacity-val">{Math.round(activeLayer.opacity * 100)}%</span>
          </div>
        )}
        <p className="atlas-hint">
          图层顺序、显隐与不透明度共同决定画面；邻居掩码只在同一图层、同一地形身份内计算，
          另一层的道路不会成为邻居。隐藏图层不参与 PNG 导出。
        </p>
      </div>
    </section>
  );
}
