import { useSyncExternalStore } from 'react';
import { editorStore, type EditorStore } from './EditorStore';

/** 订阅单例仓库的版本号；任意 emit 都会触发组件重渲染。 */
export function useStore(): EditorStore {
  useSyncExternalStore(editorStore.subscribe, editorStore.getVersion, editorStore.getVersion);
  return editorStore;
}
