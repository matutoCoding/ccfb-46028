// 全局应用状态：当前仿真草稿、炉头/气源库、试验记录、UI 偏好
import { defaultParams } from '../core/data';
import type { Burner, ExperimentRecord, GasSource, SimParams } from '../core/types';
import { idbGetAllRecords } from '../core/db';

export type Route = 'burner' | 'gas' | 'holes' | 'simulate' | 'heating' | 'records';

export const ROUTES: { id: Route; label: string; icon: string; hint: string }[] = [
  { id: 'burner', label: '炉头建模', icon: 'burner', hint: '内外环尺寸' },
  { id: 'gas', label: '气源录入', icon: 'gas', hint: '热值压力' },
  { id: 'holes', label: '火孔布置', icon: 'holes', hint: '孔径孔距倾角' },
  { id: 'simulate', label: '火焰仿真', icon: 'flame', hint: 'WebGPU 体渲染' },
  { id: 'heating', label: '锅底受热', icon: 'heat', hint: '热流热图效率' },
  { id: 'records', label: '试验记录', icon: 'records', hint: 'IndexedDB 对比报告' },
];

export interface Prefs {
  rendererPref: 'auto' | 'webgpu' | '2d';
  quality: 'auto' | 'high' | 'medium' | 'low';
  paused: boolean;
  autoRotate: boolean;
  showPot: boolean;
}

const PREFS_KEY = 'gflab.state.v2';

interface PersistShape {
  draft?: SimParams;
  customBurners?: Burner[];
  customGases?: GasSource[];
  prefs?: Partial<Prefs>;
}

function loadPersisted(): PersistShape {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as PersistShape;
  } catch {
    return {};
  }
}

class AppStore {
  draft: SimParams;
  customBurners: Burner[] = [];
  customGases: GasSource[] = [];
  records: ExperimentRecord[] = [];
  route: Route = 'simulate';
  prefs: Prefs = {
    rendererPref: 'auto',
    quality: 'auto',
    paused: false,
    autoRotate: true,
    showPot: false,
  };
  recordsLoading = true;
  seedBusy = false;
  /** 仿真视图运行时状态（FPS 等），不持久化 */
  runtime = { fps: 0, renderer: 'unknown' as 'webgpu' | '2d' | 'unknown', scale: 1, gpuAvailable: null as boolean | null };

  private listeners = new Set<() => void>();
  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    const p = loadPersisted();
    this.draft = p.draft && p.draft.burner && p.draft.gas ? p.draft : defaultParams();
    this.customBurners = p.customBurners ?? [];
    this.customGases = p.customGases ?? [];
    this.prefs = { ...this.prefs, ...(p.prefs ?? {}) };
    this.route = this.routeFromHash();
    window.addEventListener('hashchange', () => {
      const r = this.routeFromHash();
      if (r !== this.route) {
        this.route = r;
        this.emit();
      }
    });
  }

  private routeFromHash(): Route {
    const h = window.location.hash.replace(/^#\/?/, '').split('?')[0] as Route;
    return ROUTES.some((r) => r.id === h) ? h : 'simulate';
  }

  navigate(route: Route): void {
    if (this.route === route) return;
    window.location.hash = `#/${route}`;
    this.route = route;
    this.emit();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** 状态变更：通知 UI 并防抖持久化草稿 */
  commit(): void {
    this.emit();
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => this.persist(), 250);
  }

  emit(): void {
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch (e) {
        console.error('store listener error', e);
      }
    });
  }

  persist(): void {
    try {
      const data: PersistShape = {
        draft: this.draft,
        customBurners: this.customBurners,
        customGases: this.customGases,
        prefs: this.prefs,
      };
      localStorage.setItem(PREFS_KEY, JSON.stringify(data));
    } catch (e) {
      console.warn('持久化失败（可能存储空间不足）', e);
    }
  }

  setPref<K extends keyof Prefs>(key: K, value: Prefs[K]): void {
    this.prefs[key] = value;
    this.commit();
  }

  async loadRecords(): Promise<void> {
    this.recordsLoading = true;
    this.emit();
    try {
      this.records = await idbGetAllRecords();
    } catch (e) {
      console.error('读取试验记录失败', e);
      this.records = [];
    }
    this.recordsLoading = false;
    this.emit();
  }

  replaceRecords(recs: ExperimentRecord[]): void {
    this.records = recs;
    this.emit();
  }

  upsertRecord(rec: ExperimentRecord): void {
    const idx = this.records.findIndex((r) => r.id === rec.id);
    if (idx >= 0) this.records[idx] = rec;
    else this.records.unshift(rec);
    this.records.sort((a, b) => b.createdAt - a.createdAt);
    this.emit();
  }

  removeRecord(id: string): void {
    this.records = this.records.filter((r) => r.id !== id);
    this.emit();
  }

  /** 把某条记录的参数载入当前草稿 */
  loadRecordIntoDraft(rec: ExperimentRecord): void {
    this.draft = structuredClone(rec.params);
    this.commit();
  }
}

export const store = new AppStore();
