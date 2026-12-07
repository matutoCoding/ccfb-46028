/**
 * IndexedDB 持久化层。
 * 三个对象库：burners / gases / experiments，按 id 为主键。
 */
import type { Burner, ExperimentRecord, GasSource } from './types';
import { SEED_BURNERS, SEED_GASES } from './seed';

const DB_NAME = 'gas-stove-flame-sim';
const DB_VERSION = 1;
const STORE_BURNERS = 'burners';
const STORE_GASES = 'gases';
const STORE_EXPERIMENTS = 'experiments';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_BURNERS)) {
        db.createObjectStore(STORE_BURNERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_GASES)) {
        db.createObjectStore(STORE_GASES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_EXPERIMENTS)) {
        const store = db.createObjectStore(STORE_EXPERIMENTS, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt');
        store.createIndex('burnerId', 'params.burnerId');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(storeName: string, mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const txn = db.transaction(storeName, mode);
        const req = fn(txn.objectStore(storeName));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

function bulkPut(storeName: string, items: object[]): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const txn = db.transaction(storeName, 'readwrite');
        const store = txn.objectStore(storeName);
        for (const item of items) store.put(item);
        txn.oncomplete = () => resolve();
        txn.onerror = () => reject(txn.error);
      }),
  );
}

/** 首次启动写入种子数据（库为空时） */
export async function ensureSeedData(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const txn = db.transaction([STORE_BURNERS, STORE_GASES], 'readwrite');
    const bStore = txn.objectStore(STORE_BURNERS);
    const gStore = txn.objectStore(STORE_GASES);
    const bCount = bStore.count();
    const gCount = gStore.count();
    txn.oncomplete = () => {
      const tasks: Promise<void>[] = [];
      if (bCount.result === 0) tasks.push(bulkPut(STORE_BURNERS, SEED_BURNERS));
      if (gCount.result === 0) tasks.push(bulkPut(STORE_GASES, SEED_GASES));
      Promise.all(tasks).then(() => resolve(), reject);
    };
    txn.onerror = () => reject(txn.error);
  });
}

// ---------- 炉头 ----------
// 列表按种子定义顺序排序（IDB getAll 默认按主键字母序，会打乱标准/大火力/小型的展示次序）
export const burnerRepo = {
  list: async () => {
    const all = await tx<Burner[]>(STORE_BURNERS, 'readonly', (s) => s.getAll() as IDBRequest<Burner[]>);
    const order = SEED_BURNERS.map((b) => b.id);
    return all.sort((a, b) => rankOf(order, a.id) - rankOf(order, b.id));
  },
  get: (id: string) => tx<Burner>(STORE_BURNERS, 'readonly', (s) => s.get(id) as IDBRequest<Burner>),
  save: (b: Burner) => tx<IDBValidKey>(STORE_BURNERS, 'readwrite', (s) => s.put(b)).then(() => b),
  remove: (id: string) => tx(STORE_BURNERS, 'readwrite', (s) => s.delete(id)),
};

// ---------- 气源 ----------
export const gasRepo = {
  list: async () => {
    const all = await tx<GasSource[]>(STORE_GASES, 'readonly', (s) => s.getAll() as IDBRequest<GasSource[]>);
    const order = SEED_GASES.map((g) => g.id);
    return all.sort((a, b) => rankOf(order, a.id) - rankOf(order, b.id));
  },
  get: (id: string) => tx<GasSource>(STORE_GASES, 'readonly', (s) => s.get(id) as IDBRequest<GasSource>),
  save: (g: GasSource) => tx<IDBValidKey>(STORE_GASES, 'readwrite', (s) => s.put(g)).then(() => g),
  remove: (id: string) => tx(STORE_GASES, 'readwrite', (s) => s.delete(id)),
};

/** 已知 ID 按种子顺序，未知的（用户自建）排到最后并保持稳定 */
function rankOf(order: string[], id: string): number {
  const i = order.indexOf(id);
  return i === -1 ? Number.MAX_SAFE_INTEGER : i;
}

// ---------- 试验记录 ----------
export const experimentRepo = {
  list: async (): Promise<ExperimentRecord[]> => {
    const all = await tx<ExperimentRecord[]>(
      STORE_EXPERIMENTS,
      'readonly',
      (s) => s.getAll() as IDBRequest<ExperimentRecord[]>,
    );
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },
  get: (id: string) =>
    tx<ExperimentRecord>(STORE_EXPERIMENTS, 'readonly', (s) => s.get(id) as IDBRequest<ExperimentRecord>),
  save: (rec: ExperimentRecord) =>
    tx<IDBValidKey>(STORE_EXPERIMENTS, 'readwrite', (s) => s.put(rec)).then(() => rec),
  remove: (id: string) => tx(STORE_EXPERIMENTS, 'readwrite', (s) => s.delete(id)),
  /** 导出全部记录为 JSON（不含照片 dataURL 时可由参数控制） */
  export: async (includePhotos = true): Promise<string> => {
    const all = await experimentRepo.list();
    const payload = includePhotos
      ? all
      : all.map(({ photo, ...rest }) => (photo ? { ...rest, photo: { dataUrl: '', note: photo.note } } : rest));
    return JSON.stringify({ exportedAt: new Date().toISOString(), records: payload }, null, 2);
  },
};
