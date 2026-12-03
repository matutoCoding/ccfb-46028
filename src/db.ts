// IndexedDB 仓储层：炉头 / 气源 / 火孔布置 / 试验记录 / 照片
import type { Burner, ExperimentRecord, GasSource, PortLayout } from './types';
import { seedData } from './seed';

const DB_NAME = 'flame-sim-db';
const DB_VERSION = 1;
const STORES = ['burners', 'gases', 'layouts', 'records'] as const;
type StoreName = (typeof STORES)[number];

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

async function getAll<T>(store: StoreName): Promise<T[]> {
  return tx<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>);
}

async function put<T>(store: StoreName, value: T): Promise<void> {
  await tx(store, 'readwrite', (s) => s.put(value));
}

async function remove(store: StoreName, id: string): Promise<void> {
  await tx(store, 'readwrite', (s) => s.delete(id));
}

export const repository = {
  // ---- 炉头 ----
  listBurners: () => getAll<Burner>('burners'),
  saveBurner: (b: Burner) => put('burners', b),
  deleteBurner: (id: string) => remove('burners', id),

  // ---- 气源 ----
  listGases: () => getAll<GasSource>('gases'),
  saveGas: (g: GasSource) => put('gases', g),
  deleteGas: (id: string) => remove('gases', id),

  // ---- 火孔布置 ----
  listLayouts: () => getAll<PortLayout>('layouts'),
  saveLayout: (l: PortLayout) => put('layouts', l),
  deleteLayout: (id: string) => remove('layouts', id),

  // ---- 试验记录 ----
  listRecords: () => getAll<ExperimentRecord>('records'),
  saveRecord: (r: ExperimentRecord) => put('records', r),
  deleteRecord: (id: string) => remove('records', id),

  /** 首次启动写入种子数据（已存在则跳过） */
  async ensureSeed(): Promise<void> {
    const existing = await getAll<Burner>('burners');
    if (existing.length > 0) return;
    const seed = seedData();
    for (const b of seed.burners) await put('burners', b);
    for (const g of seed.gases) await put('gases', g);
    for (const l of seed.layouts) await put('layouts', l);
    for (const r of seed.records) await put('records', r);
  },
};
