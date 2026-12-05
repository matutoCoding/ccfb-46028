// ============================================================
// IndexedDB 持久化：试验记录 + 实测照片（Blob）+ 元信息
// ============================================================
import { DB_NAME, DB_VERSION } from './constants';
import type { ExperimentRecord, PhotoRecord } from './types';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('experiments')) {
        const s = db.createObjectStore('experiments', { keyPath: 'id' });
        s.createIndex('createdAt', 'createdAt');
        s.createIndex('regime', 'summary.regime');
        s.createIndex('burnerId', 'summary.burnerId');
        s.createIndex('gasId', 'summary.gasId');
      }
      if (!db.objectStoreNames.contains('photos')) {
        const s = db.createObjectStore('photos', { keyPath: 'id' });
        s.createIndex('experimentId', 'experimentId');
        s.createIndex('createdAt', 'createdAt');
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = run(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export const db = {
  async putExperiment(rec: ExperimentRecord): Promise<void> {
    await tx('experiments', 'readwrite', (s) => s.put(rec));
  },
  async getExperiment(id: string): Promise<ExperimentRecord | undefined> {
    return tx<ExperimentRecord | undefined>('experiments', 'readonly', (s) => s.get(id) as IDBRequest<ExperimentRecord | undefined>);
  },
  async getAllExperiments(): Promise<ExperimentRecord[]> {
    const all = await tx<ExperimentRecord[]>('experiments', 'readonly', (s) => s.getAll() as IDBRequest<ExperimentRecord[]>);
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },
  async deleteExperiment(id: string): Promise<void> {
    await tx('experiments', 'readwrite', (s) => s.delete(id));
  },
  async putPhoto(p: PhotoRecord): Promise<void> {
    await tx('photos', 'readwrite', (s) => s.put(p));
  },
  async getPhoto(id: string): Promise<PhotoRecord | undefined> {
    return tx<PhotoRecord | undefined>('photos', 'readonly', (s) => s.get(id) as IDBRequest<PhotoRecord | undefined>);
  },
  async getAllPhotos(): Promise<PhotoRecord[]> {
    const all = await tx<PhotoRecord[]>('photos', 'readonly', (s) => s.getAll() as IDBRequest<PhotoRecord[]>);
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },
  async deletePhoto(id: string): Promise<void> {
    await tx('photos', 'readwrite', (s) => s.delete(id));
  },
  async getMeta(key: string): Promise<unknown> {
    const row = await tx<{ key: string; value: unknown } | undefined>('meta', 'readonly', (s) =>
      s.get(key) as IDBRequest<{ key: string; value: unknown } | undefined>,
    );
    return row?.value;
  },
  async setMeta(key: string, value: unknown): Promise<void> {
    await tx('meta', 'readwrite', (s) => s.put({ key, value }));
  },
  async clearAll(): Promise<void> {
    const d = await openDB();
    await new Promise<void>((resolve, reject) => {
      const t = d.transaction(['experiments', 'photos', 'meta'], 'readwrite');
      t.objectStore('experiments').clear();
      t.objectStore('photos').clear();
      t.objectStore('meta').clear();
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
  },
};

/** 把 PhotoRecord.blob 转成可显示的 ObjectURL（调用方负责 revoke） */
export function photoURL(p: PhotoRecord): string {
  return URL.createObjectURL(p.blob);
}

export function uid(prefix = 'exp'): string {
  const rnd =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.floor(Math.random() * 1e8).toString(36);
  return `${prefix}-${Date.now().toString(36)}-${rnd}`;
}
