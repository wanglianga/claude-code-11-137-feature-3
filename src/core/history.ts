// 笔划级撤销/重做栈。
// 一次指针拖拽（无论包含多少个采样段、多少格）合并为一个 HistoryEntry；
// 每个 entry 保存全部 CellChange（含 before/after 地形身份）。
// 撤销只恢复身份，接头掩码与块内容由渲染层依据新身份重新计算，绝不恢复屏幕像素。

import type { CellChange } from './types';

export interface HistoryEntry {
  id: number;
  label: string;
  /** 该笔划/操作涉及的全部变化（按首次提交顺序）。 */
  changes: CellChange[];
  /** 该操作影响到的图层（用于失效块），通常一个。 */
  layerIds: string[];
}

const HISTORY_LIMIT = 120;

export class HistoryStack {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private nextId = 1;

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoLabel(): string | null {
    const top = this.undoStack[this.undoStack.length - 1];
    return top?.label ?? null;
  }

  get depth(): number {
    return this.undoStack.length;
  }

  push(entry: Omit<HistoryEntry, 'id'>): HistoryEntry {
    const full: HistoryEntry = { ...entry, id: this.nextId++ };
    this.undoStack.push(full);
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    // 新操作使重做分支失效。
    this.redoStack = [];
    return full;
  }

  popUndo(): HistoryEntry | null {
    const e = this.undoStack.pop() ?? null;
    if (e) this.redoStack.push(e);
    return e;
  }

  popRedo(): HistoryEntry | null {
    const e = this.redoStack.pop() ?? null;
    if (e) this.undoStack.push(e);
    return e;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}

/**
 * 笔划事务：拖拽过程中每个批量段产生的 changes 按格键合并，
 * 保留最早 before 与最新 after，最终作为一条历史。
 */
export class StrokeTransaction {
  readonly label: string;
  private merged = new Map<string, CellChange>();
  readonly layerIds = new Set<string>();

  constructor(label: string) {
    this.label = label;
  }

  /** 并入一个批量段的变化。 */
  addChanges(changes: ReadonlyArray<CellChange>): void {
    for (const ch of changes) {
      this.layerIds.add(ch.layerId);
      const k = `${ch.layerId}:${ch.x},${ch.y}`;
      const existing = this.merged.get(k);
      if (existing) {
        // 保留最初的 before，更新为最新 after。
        existing.after = ch.after;
      } else {
        this.merged.set(k, { ...ch });
      }
    }
  }

  get changes(): CellChange[] {
    return Array.from(this.merged.values());
  }

  get size(): number {
    return this.merged.size;
  }

  /** 若整笔划最终没有任何实际变化，则不应入栈。 */
  isEmpty(): boolean {
    return this.merged.size === 0;
  }
}
