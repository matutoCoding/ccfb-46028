// ============================================================
// IndexedDB 持久化：炉头目录、气源目录、试验记录、实测/合成照片。
// 库名 gas-flame-lab v1；所有读写均为 Promise 封装。
// ============================================================
import type { Burner, ExperimentRecord, GasSource, PhotoAsset } from '../core/types';

const DB_NAME = 'gas-flame-lab';
const DB_VERSION = 1;

export const STORE = {
  burners: 'burners',
  gases: 'gases',
  experiments: 'experiments',
  photos: 'photos',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE.burners)) db.createObjectStore(STORE.burners, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE.gases)) db.createObjectStore(STORE.gases, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE.experiments)) {
        const s = db.createObjectStore(STORE.experiments, { keyPath: 'id' });
        s.createIndex('createdAt', 'createdAt');
        s.createIndex('result.verdict.primary', 'result.verdict.primary');
      }
      if (!db.objectStoreNames.contains(STORE.photos)) {
        const s = db.createObjectStore(STORE.photos, { keyPath: 'id' });
        s.createIndex('recordId', 'recordId');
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

export const idbPut = <T>(store: string, value: T): Promise<IDBValidKey> => tx(store, 'readwrite', (s) => s.put(value as never));
export const idbGet = <T>(store: string, key: string): Promise<T | undefined> => tx<T | undefined>(store, 'readonly', (s) => s.get(key) as IDBRequest<T | undefined>);
export const idbGetAll = <T>(store: string): Promise<T[]> => tx<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>);
export const idbDelete = (store: string, key: string): Promise<undefined> => tx(store, 'readwrite', (s) => s.delete(key) as IDBRequest<undefined>);
export const idbCount = (store: string): Promise<number> => tx<number>(store, 'readonly', (s) => s.count());

// ---- 目录 ----
export const listBurners = (): Promise<Burner[]> => idbGetAll<Burner>(STORE.burners);
export const upsertBurner = (b: Burner): Promise<IDBValidKey> => idbPut(STORE.burners, b);
export const listGases = (): Promise<GasSource[]> => idbGetAll<GasSource>(STORE.gases);
export const upsertGas = (g: GasSource): Promise<IDBValidKey> => idbPut(STORE.gases, g);

// ---- 试验记录 ----
export const listRecords = (): Promise<ExperimentRecord[]> => idbGetAll<ExperimentRecord>(STORE.experiments);
export const saveRecord = (r: ExperimentRecord): Promise<IDBValidKey> => idbPut(STORE.experiments, r);
export const deleteRecord = (id: string): Promise<undefined> => idbDelete(STORE.experiments, id);

// ---- 照片 ----
export const savePhoto = (p: PhotoAsset): Promise<IDBValidKey> => idbPut(STORE.photos, p);
export const getPhoto = (id: string): Promise<PhotoAsset | undefined> => idbGet<PhotoAsset>(STORE.photos, id);
export const deletePhoto = (id: string): Promise<undefined> => idbDelete(STORE.photos, id);

/** 读取照片并转成 ObjectURL（调用方负责 revoke） */
export async function photoUrl(id: string): Promise<string | null> {
  const p = await getPhoto(id);
  if (!p) return null;
  return URL.createObjectURL(p.blob);
}
