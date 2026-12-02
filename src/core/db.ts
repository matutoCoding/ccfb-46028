// IndexedDB 试验记录存储
import type { ExperimentRecord } from './types';

const DB_NAME = 'gas-flame-lab';
const DB_VERSION = 1;
const STORE = 'records';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
        store.createIndex('regime', 'result.regime', { unique: false });
        store.createIndex('burnerId', 'params.burner.id', { unique: false });
        store.createIndex('gasId', 'params.gas.id', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export function idbPutRecord(rec: ExperimentRecord): Promise<IDBValidKey> {
  return tx('readwrite', (s) => s.put(rec));
}

export function idbBulkPutRecords(recs: ExperimentRecord[]): Promise<void> {
  return openDB().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const t = db.transaction(STORE, 'readwrite');
        const s = t.objectStore(STORE);
        for (const r of recs) s.put(r);
        t.oncomplete = () => resolve();
        t.onerror = () => reject(t.error);
      }),
  );
}

export function idbGetAllRecords(): Promise<ExperimentRecord[]> {
  return tx('readonly', (s) => s.getAll() as IDBRequest<ExperimentRecord[]>).then((rows) =>
    rows.sort((a, b) => b.createdAt - a.createdAt),
  );
}

export function idbDeleteRecord(id: string): Promise<void> {
  return tx('readwrite', (s) => s.delete(id)).then(() => undefined);
}

export function idbClearRecords(): Promise<void> {
  return tx('readwrite', (s) => s.clear()).then(() => undefined);
}

export async function idbCountRecords(): Promise<number> {
  return tx('readonly', (s) => s.count());
}
