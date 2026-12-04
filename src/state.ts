// ============================================================
// 应用状态：会话工况参数（localStorage）、IDB 目录/记录缓存、
// 当前仿真结果、相机与播放状态。页面通过 subscribe 刷新。
// ============================================================
import type {
  Burner,
  ExperimentRecord,
  GasSource,
  OverlayAlign,
  SessionState,
  SimInput,
  SimResult,
} from './core/types';
import { defaultSessionInput } from './data/catalog';
import { simulate } from './core/physics';
import {
  deleteRecord as idbDeleteRecord,
  listBurners,
  listGases,
  listRecords,
  saveRecord as idbSaveRecord,
  upsertBurner as idbUpsertBurner,
  upsertGas as idbUpsertGas,
} from './db/idb';
import { DEFAULT_CAMERA, type CameraState } from './render/camera';

const SESSION_KEY = 'gfl-session-v1';

const DEFAULT_OVERLAY: OverlayAlign = {
  offsetX: 0,
  offsetY: 0,
  scale: 1,
  opacity: 0.82,
  blend: 'screen',
  showOutline: false,
  outlineOpacity: 0.9,
};

function loadSession(): SessionState {
  const fallback: SessionState = {
    burnerId: 'burner-r130',
    gasId: 'gas-ng-12t',
    input: defaultSessionInput(),
    overlay: { ...DEFAULT_OVERLAY },
  };
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SessionState>;
    return {
      burnerId: parsed.burnerId ?? fallback.burnerId,
      gasId: parsed.gasId ?? fallback.gasId,
      input: { ...fallback.input, ...(parsed.input ?? {}) },
      overlay: { ...DEFAULT_OVERLAY, ...(parsed.overlay ?? {}) },
    };
  } catch {
    return fallback;
  }
}

type Listener = () => void;

class AppStore {
  session: SessionState = loadSession();
  burners: Burner[] = [];
  gases: GasSource[] = [];
  records: ExperimentRecord[] = [];
  current: SimResult | null = null;
  camera: CameraState = { ...DEFAULT_CAMERA };
  autoRotate = false;
  paused = false;
  /** WebGPU 可用性探测结果（sim 页面设置） */
  rendererMode: 'webgpu' | 'canvas2d' | 'pending' = 'pending';
  ready = false;

  private listeners = new Set<Listener>();
  private saveTimer: number | null = null;

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(): void {
    this.listeners.forEach((fn) => fn());
  }

  async init(): Promise<void> {
    this.burners = await listBurners();
    this.gases = await listGases();
    this.records = await listRecords();
    this.ready = true;
    this.emit();
  }

  persistSession(): void {
    if (this.saveTimer) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      try {
        localStorage.setItem(SESSION_KEY, JSON.stringify(this.session));
      } catch {
        /* 隐私模式等场景忽略 */
      }
    }, 120);
  }

  buildInput(): SimInput {
    return { ...this.session.input, burnerId: this.session.burnerId, gasId: this.session.gasId };
  }

  getBurner(id = this.session.burnerId): Burner {
    const b = this.burners.find((x) => x.id === id);
    if (!b) throw new Error(`炉头不存在: ${id}（请先在炉头页初始化目录）`);
    return b;
  }

  getGas(id = this.session.gasId): GasSource {
    const g = this.gases.find((x) => x.id === id);
    if (!g) throw new Error(`气源不存在: ${id}`);
    return g;
  }

  setBurnerId(id: string): void {
    this.session.burnerId = id;
    this.persistSession();
    this.emit();
  }

  setGasId(id: string): void {
    this.session.gasId = id;
    this.persistSession();
    this.emit();
  }

  patchInput(patch: Partial<SessionState['input']>): void {
    this.session.input = { ...this.session.input, ...patch };
    this.persistSession();
    this.emit();
  }

  patchOverlay(patch: Partial<OverlayAlign>): void {
    this.session.overlay = { ...this.session.overlay, ...patch };
    this.persistSession();
    this.emit();
  }

  setCamera(patch: Partial<CameraState>): void {
    this.camera = { ...this.camera, ...patch };
  }

  /** 用当前会话参数执行一次仿真（纯函数，同参数结果一致） */
  runCurrent(): SimResult {
    const input = this.buildInput();
    const result = simulate(input, this.getBurner(), this.getGas());
    this.current = result;
    return result;
  }

  async upsertBurner(b: Burner): Promise<void> {
    const idx = this.burners.findIndex((x) => x.id === b.id);
    if (idx >= 0) this.burners[idx] = b;
    else this.burners.push(b);
    await idbUpsertBurner(b);
    this.emit();
  }

  async upsertGas(g: GasSource): Promise<void> {
    const idx = this.gases.findIndex((x) => x.id === g.id);
    if (idx >= 0) this.gases[idx] = g;
    else this.gases.push(g);
    await idbUpsertGas(g);
    this.emit();
  }

  /** 更新某个炉头的某个环（火孔布置页实时编辑，写 IDB） */
  async updateRing(burnerId: string, ringId: string, patch: Partial<Burner['rings'][number]>): Promise<void> {
    const b = this.burners.find((x) => x.id === burnerId);
    if (!b) return;
    const ring = b.rings.find((r) => r.id === ringId);
    if (!ring) return;
    Object.assign(ring, patch);
    await idbUpsertBurner(b);
    this.emit();
  }

  async saveRecord(record: ExperimentRecord): Promise<void> {
    await idbSaveRecord(record);
    const idx = this.records.findIndex((r) => r.id === record.id);
    if (idx >= 0) this.records[idx] = record;
    else this.records.push(record);
    this.records.sort((a, b) => b.createdAt - a.createdAt);
    this.emit();
  }

  async deleteRecord(id: string): Promise<void> {
    await idbDeleteRecord(id);
    this.records = this.records.filter((r) => r.id !== id);
    this.emit();
  }

  async reloadRecords(): Promise<void> {
    this.records = await listRecords();
    this.emit();
  }
}

export const store = new AppStore();
