// 工程持久化：IndexedDB（浏览器）+ Memory（Node 测试 / 降级）。
// 每条记录保存完整 ProjectData（含图集 dataURL），即“原图集随工程保存”。

import type { ProjectData } from './types';

export const AUTOSAVE_ID = '__autosave__';

export interface ProjectRecord {
  id: string;
  name: string;
  savedAt: string;
  data: ProjectData;
}

export interface ProjectStorage {
  list(): Promise<ProjectRecord[]>;
  save(record: ProjectRecord): Promise<void>;
  load(id: string): Promise<ProjectRecord | null>;
  remove(id: string): Promise<void>;
}

/** 纯内存存储：测试与 IndexedDB 不可用时的降级实现。 */
export class MemoryStorage implements ProjectStorage {
  private map = new Map<string, ProjectRecord>();

  async list(): Promise<ProjectRecord[]> {
    return Array.from(this.map.values()).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }

  async save(record: ProjectRecord): Promise<void> {
    this.map.set(record.id, { ...record, data: structuredCloneSafe(record.data) });
  }

  async load(id: string): Promise<ProjectRecord | null> {
    const r = this.map.get(id);
    return r ? { ...r, data: structuredCloneSafe(r.data) } : null;
  }

  async remove(id: string): Promise<void> {
    this.map.delete(id);
  }
}

function structuredCloneSafe<T>(v: T): T {
  if (typeof structuredClone === 'function') return structuredClone(v);
  return JSON.parse(JSON.stringify(v)) as T;
}

const DB_NAME = 'ortho-tile-scene-editor';
const DB_VERSION = 1;
const STORE = 'projects';

function openDb(dbName: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境没有 IndexedDB'));
      return;
    }
    const req = indexedDB.open(dbName, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('savedAt', 'savedAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB 打开失败'));
  });
}

function tx<T>(db: IDBDatabase, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = run(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB 请求失败'));
    t.onabort = () => reject(t.error ?? new Error('IndexedDB 事务中止'));
  });
}

/** 浏览器 IndexedDB 存储。 */
export class IndexedDbStorage implements ProjectStorage {
  constructor(private readonly dbName: string = DB_NAME) {}

  private dbPromise: Promise<IDBDatabase> | null = null;

  private db(): Promise<IDBDatabase> {
    if (!this.dbPromise) this.dbPromise = openDb(this.dbName);
    return this.dbPromise;
  }

  async list(): Promise<ProjectRecord[]> {
    const db = await this.db();
    const all = await tx<ProjectRecord[]>(db, 'readonly', (s) => s.getAll() as IDBRequest<ProjectRecord[]>);
    return all.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }

  async save(record: ProjectRecord): Promise<void> {
    const db = await this.db();
    await tx(db, 'readwrite', (s) => s.put(record));
  }

  async load(id: string): Promise<ProjectRecord | null> {
    const db = await this.db();
    const rec = await tx<ProjectRecord | undefined>(db, 'readonly', (s) =>
      s.get(id) as IDBRequest<ProjectRecord | undefined>,
    );
    return rec ?? null;
  }

  async remove(id: string): Promise<void> {
    const db = await this.db();
    await tx(db, 'readwrite', (s) => s.delete(id));
  }

  /** 关闭连接（自检删除数据库前调用，避免 deleteDatabase 被阻塞）。 */
  async close(): Promise<void> {
    if (this.dbPromise) {
      const db = await this.dbPromise.catch(() => null);
      db?.close();
      this.dbPromise = null;
    }
  }

  /** 仅供自检：删除整个数据库。 */
  async deleteDatabase(): Promise<void> {
    this.dbPromise = null;
    await new Promise<void>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return resolve();
      const req = indexedDB.deleteDatabase(this.dbName);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    });
  }
}

/** 环境探测：浏览器且有 indexedDB 时用 IDB，否则内存。 */
export function createDefaultStorage(): ProjectStorage {
  if (typeof globalThis !== 'undefined' && 'indexedDB' in globalThis) {
    return new IndexedDbStorage();
  }
  return new MemoryStorage();
}
