import { useEffect } from 'react';
import { useStore } from './editor/useStore';
import { TopBar } from './components/TopBar';
import { CanvasStage } from './components/CanvasStage';
import { LayerPanel } from './components/LayerPanel';
import { TerrainPanel } from './components/TerrainPanel';
import { InspectorPanel } from './components/InspectorPanel';
import { StatsPanel } from './components/StatsPanel';
import { ExportDialog } from './components/ExportDialog';
import { ProjectsDialog } from './components/ProjectsDialog';
import { SelfTestDialog } from './components/SelfTestDialog';
import { HelpDialog } from './components/HelpDialog';
import { AnimationDialog } from './components/AnimationDialog';
import { RecordDialog } from './components/RecordDialog';
import { Icon } from './components/Icon';

const TOOL_KEYS: Record<string, 'inspect' | 'brush' | 'rect' | 'erase' | 'pick' | 'pan'> = {
  v: 'inspect',
  b: 'brush',
  r: 'rect',
  e: 'erase',
  i: 'pick',
  h: 'pan',
};

function isEditableTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

export function App() {
  const store = useStore();

  // 启动：恢复自动保存或生成演示工程。
  useEffect(() => {
    void store.init();
  }, [store]);

  // 全局快捷键。
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && store.modal) {
        store.setModal(null);
        return;
      }
      if (isEditableTarget(e.target)) return;

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        store.redo();
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        if (!store.spacePan) store.setSpacePan(true);
        return;
      }
      if (mod || e.altKey) return;
      // 动画时钟：P 播放/暂停，, 后退一拍，. 前进一拍（均在暂停语义下步进）。
      if (e.key.toLowerCase() === 'p') {
        store.togglePlaying();
        return;
      }
      if (e.key === ',') {
        store.stepTicks(-1);
        return;
      }
      if (e.key === '.') {
        store.stepTicks(1);
        return;
      }
      const tool = TOOL_KEYS[e.key.toLowerCase()];
      if (tool) {
        store.setTool(tool);
        return;
      }
      if (e.key.toLowerCase() === 'f') {
        store.resetView();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') store.setSpacePan(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [store]);

  if (!store.ready) {
    return (
      <div className="loading-screen">
        <div className="spinner" />
        <div className="loading-text">
          正在初始化正交瓦片场景编辑器…
          {store.initError ? `（${store.initError}）` : ''}
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <TopBar />
      <div className="workspace">
        <aside className="panel panel-left">
          <LayerPanel />
          <TerrainPanel />
        </aside>

        <CanvasStage />

        <aside className="panel panel-right">
          <InspectorPanel />
          <StatsPanel />
        </aside>
      </div>

      {store.modal === 'export' && <ExportDialog />}
      {store.modal === 'projects' && <ProjectsDialog />}
      {store.modal === 'selftest' && <SelfTestDialog />}
      {store.modal === 'help' && <HelpDialog />}
      {store.modal === 'animation' && <AnimationDialog />}
      {store.modal === 'record' && <RecordDialog />}

      <div className="toast-stack">
        {store.toast && (
          <div key={store.toast.id} className={`toast ${store.toast.kind}`}>
            {store.toast.kind === 'ok' && <Icon name="check" style={{ width: 14, height: 14, display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />}
            {store.toast.kind === 'error' && <Icon name="close" style={{ width: 14, height: 14, display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />}
            {store.toast.text}
          </div>
        )}
      </div>
    </div>
  );
}
