// 全局应用状态：IndexedDB 数据缓存 + 订阅通知
import { repository } from './db';
import type { Burner, ExperimentRecord, GasSource, PortLayout } from './types';
import { uid } from './util';

export interface AppState {
  burners: Burner[];
  gases: GasSource[];
  layouts: PortLayout[];
  records: ExperimentRecord[];
  ready: boolean;
}

type Listener = (s: AppState) => void;

const state: AppState = {
  burners: [],
  gases: [],
  layouts: [],
  records: [],
  ready: false,
};

const listeners = new Set<Listener>();

export function getState(): AppState {
  return state;
}

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(): void {
  for (const fn of listeners) fn(state);
}

export async function initStore(): Promise<void> {
  await repository.ensureSeed();
  await reload();
}

export async function reload(): Promise<void> {
  const [burners, gases, layouts, records] = await Promise.all([
    repository.listBurners(),
    repository.listGases(),
    repository.listLayouts(),
    repository.listRecords(),
  ]);
  state.burners = burners.sort((a, b) => a.createdAt - b.createdAt);
  state.gases = gases.sort((a, b) => a.createdAt - b.createdAt);
  state.layouts = layouts.sort((a, b) => a.updatedAt - b.updatedAt || a.id.localeCompare(b.id));
  state.records = records.sort((a, b) => b.createdAt - a.createdAt);
  state.ready = true;
  emit();
}

export function findBurner(id: string): Burner | undefined {
  return state.burners.find((b) => b.id === id);
}
export function findGas(id: string): GasSource | undefined {
  return state.gases.find((g) => g.id === id);
}
export function findLayout(id: string): PortLayout | undefined {
  return state.layouts.find((l) => l.id === id);
}

export async function saveBurner(b: Burner): Promise<void> {
  await repository.saveBurner(b);
  await reload();
}
export async function deleteBurner(id: string): Promise<void> {
  await repository.deleteBurner(id);
  await reload();
}
export async function saveGas(g: GasSource): Promise<void> {
  await repository.saveGas(g);
  await reload();
}
export async function deleteGas(id: string): Promise<void> {
  await repository.deleteGas(id);
  await reload();
}
export async function saveLayout(l: PortLayout): Promise<void> {
  await repository.saveLayout(l);
  await reload();
}
export async function deleteLayout(id: string): Promise<void> {
  await repository.deleteLayout(id);
  await reload();
}
export async function saveRecord(r: ExperimentRecord): Promise<void> {
  await repository.saveRecord(r);
  await reload();
}
export async function deleteRecord(id: string): Promise<void> {
  await repository.deleteRecord(id);
  await reload();
}

export function newLayoutFromBurner(burner: Burner, name: string): PortLayout {
  return {
    id: uid('lay'),
    name,
    burnerId: burner.id,
    updatedAt: Date.now(),
    rings: burner.rings.map((r) => ({ ...r })),
  };
}
