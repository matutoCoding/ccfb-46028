// ============================================================
// 仿真引擎桥：订阅工作区状态，任何参数变化都同步重算纯函数模型，
// 向页面提供当前快照与结果。计算是确定性的，可随时复算。
// ============================================================
import { evaluate, reproducibilityCheck, type EvalInput } from './physics';
import type { WorkspaceStore } from './store';
import type { BurnerSpec, GasSpec, ProjectParams, SimResult } from './types';

export interface Snapshot {
  params: ProjectParams;
  burner: BurnerSpec;
  gas: GasSpec;
}

export class SimEngine {
  private store: WorkspaceStore;
  result: SimResult;
  /** 每次重算递增，供画布/图表判断刷新 */
  version = 0;

  constructor(store: WorkspaceStore) {
    this.store = store;
    this.result = evaluate(this.snapshot());
    store.subscribe(() => this.recompute());
  }

  snapshot(): Snapshot {
    return {
      params: JSON.parse(JSON.stringify(this.store.params)) as ProjectParams,
      burner: JSON.parse(JSON.stringify(this.store.burner)) as BurnerSpec,
      gas: JSON.parse(JSON.stringify(this.store.gas)) as GasSpec,
    };
  }

  /** 用当前工作区实时对象直接评估（不拷贝，供高频拖动时使用） */
  liveInput(): EvalInput {
    return { params: this.store.params, burner: this.store.burner, gas: this.store.gas };
  }

  recompute(): void {
    this.result = evaluate(this.liveInput());
    this.version++;
    this.emit();
  }

  private listeners = new Set<() => void>();
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit(): void {
    this.listeners.forEach((fn) => fn());
  }

  /** 复现校验：同参数评估两次 */
  checkDeterminism() {
    return reproducibilityCheck(this.liveInput());
  }

  /** 对任意快照做复现校验（记录页用） */
  checkSnapshot(snap: Snapshot) {
    return reproducibilityCheck(snap);
  }
}
