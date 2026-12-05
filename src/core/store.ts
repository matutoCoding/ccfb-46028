// ============================================================
// 工作区状态：3 炉头 + 2 气源的可编辑副本 + 当前工况参数
// 变更即持久化到 localStorage；跨页面共享同一份状态。
// ============================================================
import { DEFAULT_BURNERS, DEFAULT_GASES, DEFAULT_PARAMS, STORAGE_KEY } from './constants';
import type { BurnerSpec, GasSpec, ProjectParams, WorkspaceState } from './types';

export const STATE_VERSION = 1;

export function defaultState(): WorkspaceState {
  return {
    version: STATE_VERSION,
    burners: DEFAULT_BURNERS.map((b) => JSON.parse(JSON.stringify(b)) as BurnerSpec),
    gases: DEFAULT_GASES.map((g) => ({ ...g })),
    params: { ...DEFAULT_PARAMS },
  };
}

function loadState(): WorkspaceState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw) as WorkspaceState;
    if (!parsed || !Array.isArray(parsed.burners) || !Array.isArray(parsed.gases) || !parsed.params) {
      return defaultState();
    }
    // 补齐可能缺失的默认炉头/气源（按 id 合并，保留用户编辑）
    const def = defaultState();
    for (const db of def.burners) {
      const exist = parsed.burners.find((b) => b.id === db.id);
      if (!exist) parsed.burners.push(db);
      else {
        // 深合并环参数，防止旧版本缺字段
        exist.outer = { ...db.outer, ...exist.outer };
        exist.inner = { ...db.inner, ...exist.inner };
        Object.assign(exist, {
          outerRadius: exist.outerRadius ?? db.outerRadius,
          innerRadius: exist.innerRadius ?? db.innerRadius,
          capOuterDiameter: exist.capOuterDiameter ?? db.capOuterDiameter,
          capInnerDiameter: exist.capInnerDiameter ?? db.capInnerDiameter,
        });
      }
    }
    for (const dg of def.gases) {
      const exist = parsed.gases.find((g) => g.id === dg.id);
      if (!exist) parsed.gases.push(dg);
      else Object.assign(exist, dg, { ...exist });
    }
    parsed.params = { ...def.params, ...parsed.params };
    return parsed;
  } catch {
    return defaultState();
  }
}

type Listener = () => void;

export class WorkspaceStore {
  state: WorkspaceState;
  private listeners = new Set<Listener>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.state = loadState();
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** 变更状态；mutator 直接修改 state（immer 风格的可变更新） */
  update(mutator: (s: WorkspaceState) => void): void {
    mutator(this.state);
    this.emit();
    this.scheduleSave();
  }

  /** 替换整个状态（载入记录/重置） */
  replace(next: WorkspaceState): void {
    this.state = next;
    this.emit();
    this.scheduleSave();
  }

  private emit(): void {
    this.listeners.forEach((fn) => fn());
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch {
        /* 存储满/隐私模式忽略 */
      }
    }, 250);
  }

  resetAll(): void {
    this.replace(defaultState());
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* noop */
    }
  }

  get burner(): BurnerSpec {
    return this.state.burners.find((b) => b.id === this.state.params.burnerId) ?? this.state.burners[0];
  }

  get gas(): GasSpec {
    return this.state.gases.find((g) => g.id === this.state.params.gasId) ?? this.state.gases[0];
  }

  get params(): ProjectParams {
    return this.state.params;
  }
}
