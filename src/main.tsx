import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { editorStore } from './editor/EditorStore';
import './styles.css';

// 自动化验证钩子：无头浏览器驱动脚本可读取仓库状态（不参与业务逻辑）。
declare global {
  interface Window {
    __editorStore?: typeof editorStore;
  }
}
window.__editorStore = editorStore;

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('缺少 #root 挂载点');

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
