/**
 * IndexedDB 持久层 —— 原生 API 的 Promise 封装。
 * 库: experiments / burners / gases / layouts / meta
 * 图片以 dataURL 存放在 experiment 记录内(单条控制在 ~2MB 内)。
 */
import type { Burner, Experiment, GasSource, PortLayout } from '../sim/types';

const DB_NAME = 'flame-sim-db';
const DB_VERSION = 1;
export const STORES = ['experiments', 'burners', 'gases', 'layouts', 'meta'] as const;
export type StoreName = (typeof STORES)[number];

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (): void => {
      const db = req.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'id' });
        }
      }
    };
    req.onsuccess = (): void => resolve(req.result);
    req.onerror = (): void => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        req.onsuccess = (): void => resolve(req.result);
        req.onerror = (): void => reject(req.error);
      }),
  );
}

export async function put<T extends { id: string }>(store: StoreName, value: T): Promise<void> {
  await tx(store, 'readwrite', (s) => s.put(value));
}

export async function bulkPut<T extends { id: string }>(store: StoreName, values: T[]): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(store, 'readwrite');
    const s = t.objectStore(store);
    for (const v of values) s.put(v);
    t.oncomplete = (): void => resolve();
    t.onerror = (): void => reject(t.error);
  });
}

export async function get<T>(store: StoreName, id: string): Promise<T | undefined> {
  return tx<T | undefined>(store, 'readonly', (s) => s.get(id) as IDBRequest<T | undefined>);
}

export async function getAll<T>(store: StoreName): Promise<T[]> {
  return tx<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>);
}

export async function remove(store: StoreName, id: string): Promise<void> {
  await tx(store, 'readwrite', (s) => s.delete(id));
}

export async function count(store: StoreName): Promise<number> {
  return tx<number>(store, 'readonly', (s) => s.count());
}

export async function clearAll(): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(STORES, 'readwrite');
    for (const name of STORES) t.objectStore(name).clear();
    t.oncomplete = (): void => resolve();
    t.onerror = (): void => reject(t.error);
  });
}

export type { Burner, Experiment, GasSource, PortLayout };
