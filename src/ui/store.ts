/**
 * 全局内存仓库: 缓存 IndexedDB 中的基础数据, 并在页面间共享最近一次仿真。
 */
import type { Burner, Experiment, GasSource, PortLayout, SimInput, SimResult } from '../sim/types';
import { getAll } from '../db/indexeddb';

interface StoreState {
  burners: Burner[];
  gases: GasSource[];
  layouts: PortLayout[];
  experiments: Experiment[];
  lastInput: SimInput | null;
  lastResult: SimResult | null;
}

const state: StoreState = {
  burners: [],
  gases: [],
  layouts: [],
  experiments: [],
  lastInput: null,
  lastResult: null,
};

const listeners = new Set<() => void>();

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify(): void {
  for (const fn of listeners) fn();
}

export async function refreshAll(): Promise<void> {
  const [burners, gases, layouts, experiments] = await Promise.all([
    getAll<Burner>('burners'),
    getAll<GasSource>('gases'),
    getAll<PortLayout>('layouts'),
    getAll<Experiment>('experiments'),
  ]);
  state.burners = burners.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  state.gases = gases.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  state.layouts = layouts.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  state.experiments = experiments.sort((a, b) => b.createdAt - a.createdAt);
  notify();
}

export function getBurners(): Burner[] { return state.burners; }
export function getGases(): GasSource[] { return state.gases; }
export function getLayouts(): PortLayout[] { return state.layouts; }
export function getExperiments(): Experiment[] { return state.experiments; }

export function findBurner(id: string): Burner {
  const b = state.burners.find((x) => x.id === id);
  if (!b) throw new Error(`炉头不存在: ${id}`);
  return b;
}
export function findGas(id: string): GasSource {
  const g = state.gases.find((x) => x.id === id);
  if (!g) throw new Error(`气源不存在: ${id}`);
  return g;
}
export function findLayout(id: string): PortLayout {
  const l = state.layouts.find((x) => x.id === id);
  if (!l) throw new Error(`火孔布置不存在: ${id}`);
  return l;
}

export function setLastSimulation(input: SimInput, result: SimResult): void {
  state.lastInput = structuredClone(input);
  state.lastResult = structuredClone(result);
  notify();
}

export function getLastSimulation(): { input: SimInput; result: SimResult } | null {
  if (!state.lastInput || !state.lastResult) return null;
  return { input: state.lastInput, result: state.lastResult };
}
