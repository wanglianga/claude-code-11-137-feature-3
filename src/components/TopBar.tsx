import { useRef } from 'react';
import { useStore } from '../editor/useStore';
import { Icon, type IconName } from './Icon';
import type { ToolId } from '../core/types';

const TOOLS: Array<{ id: ToolId; icon: IconName; label: string; key: string; title: string }> = [
  { id: 'inspect', icon: 'inspect', label: '检查', key: 'V', title: '检查格：地形 / 邻接掩码 / 真实图集索引 (V)' },
  { id: 'brush', icon: 'brush', label: '地形笔', key: 'B', title: '地形笔（整条拖拽为一次撤销）(B)' },
  { id: 'rect', icon: 'rect', label: '矩形填充', key: 'R', title: '矩形填充 / 框选批量 (R)' },
  { id: 'erase', icon: 'eraser', label: '擦除', key: 'E', title: '擦除（邻格接头自动重算）(E)' },
  { id: 'pick', icon: 'pick', label: '拾取', key: 'I', title: '拾取格内地形身份 (I)' },
  { id: 'pan', icon: 'pan', label: '平移', key: 'H', title: '平移视图（也可右键/中键/空格拖拽）(H)' },
];

export function TopBar() {
  const store = useStore();
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  const zoomPct = Math.round(store.view.scale);

  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-logo" />
        <div>
          <div className="brand-title">正交瓦片场景编辑器</div>
          <div className="brand-sub">React · TS · Canvas · IndexedDB · 16 掩码接头</div>
        </div>
      </div>

      <div className="tb-group" role="toolbar" aria-label="工具">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={`tool-btn ${store.tool === t.id ? 'active' : ''}`}
            title={t.title}
            onClick={() => store.setTool(t.id)}
          >
            <Icon name={t.icon} />
            <span className="btn-label">{t.label}</span>
            <span className="kbd">{t.key}</span>
          </button>
        ))}
      </div>

      <div className="tb-group" title="笔刷边长（格）">
        {[0, 1, 2].map((r) => (
          <button
            key={r}
            className={`tool-btn ${store.brushRadius === r ? 'active' : ''}`}
            onClick={() => store.setBrushRadius(r)}
            title={`笔刷 ${r * 2 + 1}×${r * 2 + 1}`}
          >
            <span className="brush-size-text">{r * 2 + 1}×{r * 2 + 1}</span>
          </button>
        ))}
      </div>

      <div className="tb-group">
        <button
          className="icon-btn"
          title={`撤销${store.history.undoLabel ? `：${store.history.undoLabel}` : ''} (Ctrl+Z)`}
          disabled={!store.history.canUndo}
          onClick={() => store.undo()}
        >
          <Icon name="undo" />
        </button>
        <button
          className="icon-btn"
          title="重做 (Ctrl+Shift+Z)"
          disabled={!store.history.canRedo}
          onClick={() => store.redo()}
        >
          <Icon name="redo" />
        </button>
      </div>

      <div className="tb-group">
        <button className="icon-btn" title="缩小" onClick={() => store.zoomBy(1 / 1.25)}>
          <Icon name="zoomOut" />
        </button>
        <span className="zoom-readout" title="每格屏幕像素">{zoomPct}px</span>
        <button className="icon-btn" title="放大" onClick={() => store.zoomBy(1.25)}>
          <Icon name="zoomIn" />
        </button>
        <button className="icon-btn" title="适应内容 (F)" onClick={() => store.resetView()}>
          <Icon name="fit" />
        </button>
      </div>

      <div className="tb-group">
        <div className="seg" title="渲染路径（用于对比平移时的贴片绘制量）">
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
      </div>

      <div className="topbar-spacer" />

      <div className="tb-group">
        <button className="icon-btn" title="运行内置验证自检" onClick={() => store.setModal('selftest')}>
          <Icon name="play" />
          <span className="btn-label">自检</span>
        </button>
        <button className="icon-btn" title="动画时钟 / 片段 / 分相位调度" onClick={() => store.setModal('animation')}>
          <Icon name="clock" />
          <span className="btn-label">动画</span>
        </button>
        <button className="icon-btn" title="载入跨块验证演示工程" onClick={() => store.loadDemoProject()}>
          <Icon name="spark" />
          <span className="btn-label">演示工程</span>
        </button>
        <button className="icon-btn" title="导入 .tileproj.json" onClick={() => jsonInputRef.current?.click()}>
          <Icon name="upload" />
          <span className="btn-label">导入JSON</span>
        </button>
        <button className="icon-btn" title="导出工程 JSON（地形身份 + 映射 + 图集）" onClick={() => store.exportJson()}>
          <Icon name="json" />
          <span className="btn-label">导出JSON</span>
        </button>
        <input
          ref={jsonInputRef}
          type="file"
          accept=".json,application/json"
          className="file-hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void store.importJsonFile(f);
            e.target.value = '';
          }}
        />
      </div>

      <div className="tb-group">
        <button className="icon-btn" title="IndexedDB 工程列表 / 另存 / 重开" onClick={() => store.setModal('projects')}>
          <Icon name="folder" />
          <span className="btn-label">工程</span>
        </button>
        <button className="icon-btn" title="保存当前工程到 IndexedDB" onClick={() => void store.saveNamed()}>
          <Icon name="save" />
          <span className="btn-label">保存</span>
        </button>
        <button className="icon-btn primary" title="按指定格矩形导出 PNG 并逐格核对" onClick={() => store.setModal('export')}>
          <Icon name="png" />
          <span className="btn-label">导出PNG</span>
        </button>
        <button className="icon-btn" title="使用说明与验证步骤" onClick={() => store.setModal('help')}>
          <Icon name="help" />
        </button>
      </div>
    </header>
  );
}
