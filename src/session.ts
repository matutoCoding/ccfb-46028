/**
 * 仿真会话：维护当前 SimParams，派生渲染状态。
 * 参数与渲染一一对应；渲染器只读会话状态，不做任何物理计算。
 */
import { getState, runSimulation } from './store';
import { ringPortCount } from './physics';
import type { Burner, FlameRegime, SimParams, SimResult } from './types';
import type { FlameRenderState } from './gpu/renderState';
import { clamp } from './util';

const REGIME_CODE: Record<FlameRegime, 0 | 1 | 2 | 3> = {
  'normal-blue': 0,
  yellow: 1,
  lift: 2,
  flashback: 3,
};

export function defaultParams(burner: Burner, gasPressure: number): SimParams {
  return {
    burnerId: burner.id,
    gasId: getState().selectedGasId,
    layout: {
      burnerId: burner.id,
      rings: burner.rings.map((r) => ({ ...r })),
    },
    primaryAirRatio: 0.65,
    supplyPressure: gasPressure,
    windSpeed: 0,
    windDirection: 0,
    potHeight: 0,
    potDiameter: 220,
    seed: 7,
  };
}

let params: SimParams | null = null;
let result: SimResult | null = null;
const paramListeners = new Set<() => void>();

export function getParams(): SimParams | null {
  return params;
}

export function getResult(): SimResult | null {
  return result;
}

export function onSessionChange(cb: () => void): () => void {
  paramListeners.add(cb);
  return () => paramListeners.delete(cb);
}

function notify(): void {
  for (const cb of paramListeners) cb();
}

export function initSessionFor(burnerId: string, gasId: string): SimParams {
  const burner = getState().burners.find((b) => b.id === burnerId);
  const gas = getState().gases.find((g) => g.id === gasId);
  if (!burner || !gas) throw new Error('炉头/气源不存在');
  params = defaultParams(burner, gas.pressure);
  params.gasId = gasId;
  result = runSimulation(params);
  notify();
  return params;
}

export function loadSession(next: SimParams): SimResult {
  params = structuredClone(next);
  result = runSimulation(params);
  notify();
  return result;
}

/** 修改参数并立即重算（确定性纯函数） */
export function updateParams(patch: Partial<SimParams>): SimResult | null {
  if (!params) return null;
  params = { ...params, ...patch };
  result = runSimulation(params);
  notify();
  return result;
}

/** 修改火孔布置环参数并重算 */
export function updateRing(ringId: string, patch: Partial<SimParams['layout']['rings'][number]>): SimResult | null {
  if (!params) return null;
  params = {
    ...params,
    layout: {
      ...params.layout,
      rings: params.layout.rings.map((r) => (r.id === ringId ? { ...r, ...patch } : r)),
    },
  };
  result = runSimulation(params);
  notify();
  return result;
}

export function toRenderState(): FlameRenderState | null {
  if (!params || !result) return null;
  const burner = getState().burners.find((b) => b.id === params!.burnerId);
  if (!burner) return null;
  return {
    flameHeight: result.flameHeight,
    flameTiltX: result.flameTilt,
    flameTiltZ: 0,
    windSpeed: params.windSpeed,
    windDirection: params.windDirection,
    regimeCode: REGIME_CODE[result.regime],
    color: result.color,
    primaryAirRatio: params.primaryAirRatio,
    densityScale: 1,
    potHeight: params.potHeight,
    potDiameter: params.potDiameter,
    burnerOuterDiameter: burner.outerDiameter,
    rings: params.layout.rings.map((r, i) => ({
      radius: r.radius,
      portRadius: r.portDiameter / 2,
      tiltRad: (r.tilt * Math.PI) / 180,
      enabled: r.enabled,
      portCount: ringPortCount(r),
      innerConeHeight: result!.rings[i]?.innerConeHeight ?? 0,
    })),
    seed: params.seed,
    result,
  };
}

/**
 * 四工况快速定位：在当前炉头/气源上调整 α 与火孔孔径，
 * 使物理判定进入目标工况（用于演示与检测核对）。
 */
export function applyPreset(target: FlameRegime): SimResult | null {
  if (!params) return null;
  const base = structuredClone(params);
  // 阈值由参数扫描标定：离焰 v/Sl>9、回火 v/Sl<0.75、黄焰 α 低+孔径大
  const presets: Record<FlameRegime, { air: number; ringScale: number }> = {
    'normal-blue': { air: 0.7, ringScale: 1 },
    yellow: { air: 0.35, ringScale: 1.3 },
    lift: { air: 1.0, ringScale: 0.55 },
    flashback: { air: 0.85, ringScale: 3.2 },
  };
  // 始终以炉头库的原始孔径为基准，避免在已修改的会话参数上连乘导致预置漂移
  const originBurner = getState().burners.find((b) => b.id === base.burnerId);
  const originById = new Map((originBurner?.rings ?? []).map((r) => [r.id, r.portDiameter]));
  const p = presets[target];
  const next: SimParams = {
    ...base,
    primaryAirRatio: clamp(p.air, 0.2, 1.6),
    layout: {
      ...base.layout,
      rings: base.layout.rings.map((r) => ({
        ...r,
        portDiameter: Number(((originById.get(r.id) ?? r.portDiameter) * p.ringScale).toFixed(3)),
      })),
    },
  };
  return loadSession(next);
}

export function newSeed(): void {
  if (!params) return;
  updateParams({ seed: (params.seed * 16807 + 11) % 2147483647 });
}
