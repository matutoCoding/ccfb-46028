/**
 * 轻量全局状态仓库（发布订阅，无框架依赖）。
 */
import type { Burner, ExperimentRecord, GasSource, SimParams, SimResult } from './types';
import { burnerRepo, experimentRepo, gasRepo } from './db';
import { simulate } from './physics';

export interface AppState {
  burners: Burner[];
  gases: GasSource[];
  records: ExperimentRecord[];
  selectedBurnerId: string;
  selectedGasId: string;
  params: SimParams | null;
  lastResult: SimResult | null;
}

type Listener = (state: AppState) => void;

const state: AppState = {
  burners: [],
  gases: [],
  records: [],
  selectedBurnerId: '',
  selectedGasId: '',
  params: null,
  lastResult: null,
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

export async function hydrate(): Promise<void> {
  const [burners, gases, records] = await Promise.all([
    burnerRepo.list(),
    gasRepo.list(),
    experimentRepo.list(),
  ]);
  state.burners = burners;
  state.gases = gases;
  state.records = records;
  state.selectedBurnerId = burners[0]?.id ?? '';
  state.selectedGasId = gases[0]?.id ?? '';
  emit();
}

export function selectBurner(id: string): void {
  state.selectedBurnerId = id;
  emit();
}

export function selectGas(id: string): void {
  state.selectedGasId = id;
  emit();
}

export async function saveBurner(b: Burner): Promise<void> {
  await burnerRepo.save(b);
  state.burners = await burnerRepo.list();
  emit();
}

export async function deleteBurner(id: string): Promise<void> {
  await burnerRepo.remove(id);
  state.burners = await burnerRepo.list();
  if (state.selectedBurnerId === id) state.selectedBurnerId = state.burners[0]?.id ?? '';
  emit();
}

export async function saveGas(g: GasSource): Promise<void> {
  await gasRepo.save(g);
  state.gases = await gasRepo.list();
  emit();
}

export async function deleteGas(id: string): Promise<void> {
  await gasRepo.remove(id);
  state.gases = await gasRepo.list();
  if (state.selectedGasId === id) state.selectedGasId = state.gases[0]?.id ?? '';
  emit();
}

/** 运行仿真并缓存结果（纯函数计算，不落库） */
export function runSimulation(params: SimParams): SimResult {
  const burner = state.burners.find((b) => b.id === params.burnerId);
  const gas = state.gases.find((g) => g.id === params.gasId);
  if (!burner || !gas) throw new Error('炉头或气源不存在，无法仿真');
  const result = simulate(burner, gas, params);
  state.params = params;
  state.lastResult = result;
  emit();
  return result;
}

export async function saveExperiment(rec: ExperimentRecord): Promise<void> {
  await experimentRepo.save(rec);
  state.records = await experimentRepo.list();
  emit();
}

export async function deleteExperiment(id: string): Promise<void> {
  await experimentRepo.remove(id);
  state.records = await experimentRepo.list();
  emit();
}
