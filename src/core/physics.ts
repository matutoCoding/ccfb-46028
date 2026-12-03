// ============ 燃烧物理模型（纯函数，确定性） ============
// 所有结果只依赖输入参数与 MODEL_VERSION：相同输入两次仿真必定相同。
// 经验公式基于民用大气式燃气灶的工程关联式，参数经过标定，保证工况判定
// 与输入参数单调、自洽（见 test/physics.test.ts）。

import type {
  Burner,
  ExperimentInput,
  FlameCondition,
  GasSource,
  HeatSample,
  PortLayout,
  PortRing,
  RingResult,
  SimulationResult,
} from '../types';
import { clamp, hash32, lerp } from '../util';

export const MODEL_VERSION = '1.0.0';

const CONDITION_RANK: Record<FlameCondition, number> = {
  normal: 0,
  yellow: 1,
  liftoff: 2,
  flashback: 3,
};

/** 理论空气量 m³/m³：气源未指定时按热值经验推算 */
function stoichAir(gas: GasSource): number {
  if (gas.stoichAir > 0) return gas.stoichAir;
  return clamp(0.265 * gas.calorificValue, 8, 32);
}

/** 单环火孔总截面积 mm² */
function portArea(ring: PortRing): number {
  return ring.portCount * (Math.PI / 4) * ring.portDiameter ** 2;
}

/** 黄焰指数：一次空气不足 + 孔距过小（二次空气供给恶化）+ 重烃组分 */
function yellowIndex(ring: PortRing, lam: number, gas: GasSource): number {
  const airDeficit = clamp(1 - lam / 0.6, 0, 1);
  // 液化气（高碳烃）析碳倾向更强
  const heavyFactor = 0.85 + 0.4 * clamp((gas.calorificValue - 35) / 60, 0, 1);
  const minSpacing = 1.8 * ring.portDiameter;
  const crowding =
    ring.spacing < minSpacing ? clamp((minSpacing - ring.spacing) / minSpacing, 0, 1) * 0.35 : 0;
  return airDeficit * heavyFactor + crowding;
}

function ringCondition(r: Pick<RingResult, 'exitVelocity' | 'flashbackLimit' | 'liftoffLimit' | 'yellowIndex'>): FlameCondition {
  if (r.exitVelocity < r.flashbackLimit) return 'flashback';
  if (r.exitVelocity > r.liftoffLimit) return 'liftoff';
  if (r.yellowIndex >= 0.5) return 'yellow';
  return 'normal';
}

/** 单环计算 */
function simulateRing(
  ring: PortRing,
  gas: GasSource,
  lam: number,
  heatInput: number,
): RingResult {
  const v0 = stoichAir(gas);
  // 该环燃气流量 m³/s（heatInput 单位 kW，热值 MJ/m³ = 1000 kJ/m³）
  const gasFlow = (heatInput * ring.heatShare) / (gas.calorificValue * 1000);
  // 引射一次空气后的混合气流量
  const mixFlow = gasFlow * (1 + lam * v0);

  const areaMm2 = portArea(ring);
  const exitVelocity = mixFlow / (areaMm2 * 1e-6);

  // 一次空气比对层流燃烧速度的影响：λ≈0.7 附近最快
  const sBurn = gas.burningVelocity * (0.55 + 0.9 * lam);
  // 临界速度梯度经验值：回火边界 ~0.65S，离焰边界 ~11S
  const flashbackLimit = 0.65 * sBurn;
  const liftoffLimit = 11 * sBurn;

  const yi = yellowIndex(ring, lam, gas);

  // 火焰高度关联式（mm）：孔径、一次空气比、出口流速比共同决定
  const r = exitVelocity / Math.max(sBurn, 0.01);
  let flameHeight = ring.portDiameter * (26 - 14 * lam) * (0.8 + 0.03 * r);
  let liftoffGap = 0;

  const provisional = ringCondition({
    exitVelocity,
    flashbackLimit,
    liftoffLimit,
    yellowIndex: yi,
  });

  if (provisional === 'liftoff') {
    const over = exitVelocity / liftoffLimit - 1;
    liftoffGap = clamp(over * 12, 2, 30);
    flameHeight *= 1 + clamp(over, 0, 1) * 0.6;
  } else if (provisional === 'flashback') {
    // 火焰缩入火孔，外露火焰基本消失
    flameHeight = ring.portDiameter * 0.35;
  }
  flameHeight = clamp(flameHeight, 1, 120);

  const result: RingResult = {
    ringId: ring.id,
    name: ring.name,
    radius: ring.radius,
    portDiameter: ring.portDiameter,
    portCount: ring.portCount,
    totalPortArea: areaMm2,
    exitVelocity,
    burningVelocity: sBurn,
    flashbackLimit,
    liftoffLimit,
    flameHeight,
    liftoffGap,
    yellowIndex: yi,
    condition: provisional,
  };
  result.condition = ringCondition(result);
  return result;
}

/** 锅底热流分布（高斯核叠加，确定性网格） */
function buildHeatMap(
  rings: RingResult[],
  input: ExperimentInput,
  heatInput: number,
  efficiency: number,
  gridSize = 25,
): { samples: HeatSample[]; gridRadius: number; peakFlux: number } {
  const outerR = Math.max(...rings.map((r) => r.radius));
  const gridRadius = outerR + 45;
  const cell = (2 * gridRadius) / gridSize;
  const cellArea = cell * cell * 1e-6; // mm² -> m²
  const windX = Math.cos(input.windDirection);
  const windY = Math.sin(input.windDirection);
  const usefulHeat = heatInput * efficiency; // kW

  type Kernel = { x: number; y: number; sigma: number; share: number };
  const kernels: Kernel[] = rings.map((r) => {
    const baseSigma = 0.35 * Math.max(r.flameHeight, 8);
    const sigma =
      r.condition === 'flashback'
        ? baseSigma * 2.2
        : r.condition === 'yellow'
          ? baseSigma * 1.3
          : r.condition === 'liftoff'
            ? baseSigma * 1.15
            : baseSigma;
    // 风使火焰冲击点平移
    const shift = Math.tan(clamp(Math.atan(input.windSpeed / 3.5), 0, 1.1)) * input.potDistance;
    const share = rings.length === 1 ? 1 : 1 / rings.length;
    return {
      x: r.radius * 0 + windX * shift,
      y: windY * shift,
      sigma: Math.max(sigma, 4),
      share,
    };
  });

  // 环是轴对称的：用半径上的环形高斯（对环上各孔积分后的等效核）
  const weightAt = (x: number, y: number): number => {
    let w = 0;
    for (const [i, r] of rings.entries()) {
      const k = kernels[i];
      const dx = x - k.x;
      const dy = y - k.y;
      const planar = Math.hypot(dx, dy);
      const radial = planar - r.radius;
      const s2 = 2 * k.sigma * k.sigma;
      w += k.share * Math.exp(-(radial * radial) / s2);
    }
    return w;
  };

  const raw: { s: HeatSample; w: number }[] = [];
  let wSum = 0;
  for (let iy = 0; iy < gridSize; iy++) {
    for (let ix = 0; ix < gridSize; ix++) {
      const x = -gridRadius + cell * (ix + 0.5);
      const y = -gridRadius + cell * (iy + 0.5);
      const w = weightAt(x, y);
      wSum += w * cellArea;
      raw.push({ s: { x, y, flux: 0 }, w });
    }
  }
  // 归一化：权重积分 = 有效受热功率
  let peak = 0;
  const samples = raw.map(({ s, w }) => {
    s.flux = wSum > 0 ? (usefulHeat * w) / wSum : 0; // kW/m²
    peak = Math.max(peak, s.flux);
    return s;
  });
  return { samples, gridRadius, peakFlux: peak };
}

/** 估算热效率 */
function estimateEfficiency(
  rings: RingResult[],
  input: ExperimentInput,
  heatInput: number,
): number {
  let eff = 0.58;
  const maxHeight = Math.max(...rings.map((r) => r.flameHeight));
  const idealGap = 0.75 * maxHeight;
  // 锅距偏离最优火焰接触高度
  eff -= 0.0015 * Math.abs(input.potDistance - idealGap);
  // 工况惩罚（按最差环）
  const worst = worstCondition(rings);
  if (worst === 'yellow') eff -= 0.08;
  if (worst === 'liftoff') eff -= 0.12;
  if (worst === 'flashback') eff -= 0.2;
  // 风损
  eff -= clamp(0.03 * input.windSpeed, 0, 0.15);
  // 孔距过密惩罚
  for (const r of rings) {
    // 通过黄焰指数中的拥挤项间接体现，这里再给一次小幅惩罚
    if (r.yellowIndex > 0.5) eff -= 0.02;
  }
  // 小负荷炉头散热占比高
  if (heatInput < 2.5) eff -= 0.03;
  return clamp(eff, 0.08, 0.72);
}

function worstCondition(rings: RingResult[]): FlameCondition {
  return rings.reduce<FlameCondition>(
    (acc, r) => (CONDITION_RANK[r.condition] > CONDITION_RANK[acc] ? r.condition : acc),
    'normal',
  );
}

/** 参数指纹：同一模型版本 + 同一参数 => 同一指纹 */
export function makeFingerprint(input: ExperimentInput, burner: Burner, gas: GasSource, layout: PortLayout): string {
  const r = (n: number) => Math.round(n * 1e6) / 1e6;
  const payload = {
    v: MODEL_VERSION,
    in: {
      b: input.burnerId,
      g: input.gasId,
      l: input.layoutId,
      lam: r(input.primaryAirRatio),
      wind: r(input.windSpeed),
      wdir: r(input.windDirection),
      pot: r(input.potDistance),
      hov: input.heatInputOverride === undefined ? null : r(input.heatInputOverride),
    },
    burner: {
      h: r(burner.heatInput),
      rings: burner.rings.map((x) => [x.radius, x.portDiameter, x.portCount, r(x.tiltRad), r(x.heatShare)]),
    },
    gas: [r(gas.calorificValue), r(gas.pressure), r(gas.burningVelocity), r(gas.stoichAir)],
    layout: layout.rings.map((x) => [x.radius, x.portDiameter, x.portCount, r(x.spacing), r(x.tiltRad), r(x.heatShare)]),
  };
  return hash32(JSON.stringify(payload)).toString(16).padStart(8, '0');
}

/** 主入口：执行一次完整仿真 */
export function runSimulation(
  input: ExperimentInput,
  burner: Burner,
  gas: GasSource,
  layout: PortLayout,
): SimulationResult {
  const heatInput = input.heatInputOverride ?? burner.heatInput;
  const lam = clamp(input.primaryAirRatio, 0.05, 1.2);

  const rings = layout.rings.map((ring) => simulateRing(ring, gas, lam, heatInput));
  const condition = worstCondition(rings);
  const yellowIndex = Math.max(...rings.map((r) => r.yellowIndex));

  const avgU = rings.reduce((a, r) => a + r.exitVelocity, 0) / rings.length;
  const tiltTan = input.windSpeed <= 0 ? 0 : clamp((input.windSpeed / Math.max(avgU, 0.5)) * 1.6, 0, 1.2);

  const efficiency = estimateEfficiency(rings, input, heatInput);
  const usefulHeat = heatInput * efficiency;
  const hm = buildHeatMap(rings, input, heatInput, efficiency);

  const fingerprint = makeFingerprint(input, burner, gas, layout);

  return {
    modelVersion: MODEL_VERSION,
    fingerprint,
    condition,
    rings,
    yellowIndex,
    tiltTan,
    efficiency,
    usefulHeat,
    heatInput,
    gridSize: 25,
    gridRadius: hm.gridRadius,
    heatMap: hm.samples,
    peakFlux: hm.peakFlux,
    renderSeed: hash32(`${fingerprint}:render`),
  };
}

/** 供 UI 显示的工况判定依据（临界流速与当前流速对比） */
export function conditionVerdict(r: RingResult): { label: string; detail: string } {
  switch (r.condition) {
    case 'flashback':
      return {
        label: '回火',
        detail: `出口流速 ${r.exitVelocity.toFixed(2)} m/s < 回火临界 ${r.flashbackLimit.toFixed(2)} m/s，火焰缩入火孔`,
      };
    case 'liftoff':
      return {
        label: '离焰',
        detail: `出口流速 ${r.exitVelocity.toFixed(2)} m/s > 离焰临界 ${r.liftoffLimit.toFixed(2)} m/s，火焰根部脱离`,
      };
    case 'yellow':
      return {
        label: '黄焰',
        detail: `黄焰指数 ${r.yellowIndex.toFixed(2)} ≥ 0.50，一次空气不足/二次空气受挤，碳析出发黄`,
      };
    default:
      return {
        label: '正常蓝焰',
        detail: `流速 ${r.exitVelocity.toFixed(2)} m/s 位于回火/离焰区间内，黄焰指数 ${r.yellowIndex.toFixed(2)}`,
      };
  }
}

export { lerp };
