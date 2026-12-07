/**
 * 燃烧物理判定层 —— 全部为纯函数，不读取时间、随机数或任何外部可变状态。
 * 同一输入必然得到同一输出（复现性的保证点）。
 *
 * 模型定位：工程经验关联式（Bunsen 火焰模型），用于炉头方案阶段的
 * 工况判定与相对比较，不替代台架实测。
 */
import type {
  Burner,
  BurnerRing,
  FlameRegime,
  GasSource,
  RingDiagnostic,
  SimParams,
  SimResult,
} from './types';
import { clamp, fnv1aHash, mm2m, stableStringify } from './util';

/** 标准状态空气密度 kg/m³ */
const AIR_DENSITY = 1.293;
/** 混合气体温升（一次空气在引射器内被加热，取经验值）K */
const MIX_TEMP_RISE = 60;
/** 标准温度 K */
const T_STD = 273.15 + 15;

/** 判定系数（经验值，集中在此便于标定）
 * 参考大气式部分预混燃烧器工程区间：正常 v/Sl 约 2~9，离焰界限约 9~11，回火界限约 0.5~0.8 */
export const FLASHBACK_K = 0.75; // 回火阈值：v/Sl < Kf 触发
export const LIFT_K = 9.0;      // 离焰阈值：v/Sl > Kl 触发
/** 引射器一次空气引射效率：实际吸入量 = 理论需求 × α × 该系数 */
const ENTRAINMENT_EFFICIENCY = 0.4;
const HEAT_PROFILE_SAMPLES = 64;

const REGIME_SEVERITY: Record<FlameRegime, number> = {
  'normal-blue': 0,
  yellow: 1,
  lift: 2,
  flashback: 3,
};

/** 启用环的火孔数：手动值优先，否则按孔距沿周长均布 */
export function ringPortCount(ring: BurnerRing): number {
  if (ring.portCount > 0) return Math.max(1, Math.round(ring.portCount));
  if (ring.portSpacing > 0) {
    return Math.max(1, Math.round((2 * Math.PI * ring.radius) / ring.portSpacing));
  }
  return Math.max(6, Math.round((2 * Math.PI * ring.radius) / Math.max(2, ring.portDiameter * 2.2)));
}

/** 单环火孔总截面积，mm² */
export function ringArea(ring: BurnerRing): number {
  const n = ringPortCount(ring);
  return n * (Math.PI * ring.portDiameter * ring.portDiameter) / 4;
}

function activeRings(params: SimParams): BurnerRing[] {
  return params.layout.rings.filter((r) => r.enabled && ringPortCount(r) > 0);
}

/** 层流燃烧速度（温度 + 一次空气比修正），m/s */
function laminarFlameSpeed(gas: GasSource, alpha: number): number {
  // α≈0.9 时最快；偏离化学计量区则变慢
  const alphaFactor = 1 - 0.35 * clamp(Math.abs(alpha - 0.9) / 0.9, 0, 1);
  const tempFactor = 1 + 0.0016 * MIX_TEMP_RISE;
  return gas.laminarSpeedBase * alphaFactor * tempFactor;
}

function regimeColor(regime: FlameRegime, alpha: number): { r: number; g: number; b: number; label: string } {
  switch (regime) {
    case 'flashback':
      return { r: 0.95, g: 0.25, b: 0.12, label: '回火（火焰缩回火孔内部）' };
    case 'lift':
      return { r: 0.55, g: 0.62, b: 1.0, label: '离焰（火焰根部脱离火孔，趋于吹脱）' };
    case 'yellow':
      return { r: 1.0, g: 0.72, b: 0.18, label: '黄焰（不完全燃烧，碳烟炽光）' };
    case 'normal-blue':
      // α 越低越偏深蓝（内锥更明显），越高越偏青白
      return alpha < 0.7
        ? { r: 0.2, g: 0.45, b: 1.0, label: '正常蓝焰（富燃，内锥清晰）' }
        : { r: 0.35, g: 0.7, b: 1.0, label: '正常蓝焰（充分预混）' };
  }
}

/**
 * 执行一次完整仿真。纯函数。
 */
export function simulate(
  burner: Burner,
  gas: GasSource,
  params: SimParams,
): SimResult {
  const paramsHash = fnv1aHash(stableStringify(params));
  const rings = activeRings(params);
  const alpha = clamp(params.primaryAirRatio, 0.2, 1.6);

  // ---------- 1. 喷嘴燃气流量（孔口方程） ----------
  const nozzleArea = (Math.PI * mm2m(burner.nozzleDiameter) ** 2) / 4; // m²
  const gasDensity = AIR_DENSITY * gas.relativeDensity; // kg/m³
  const gasFlow =
    gas.nozzleDischarge *
    nozzleArea *
    Math.sqrt((2 * params.supplyPressure) / gasDensity) *
    3600; // m³/h
  const actualLoad = gasFlow * gas.calorificValue / 3.6; // kW (MJ/m³ × m³/h ÷ 3.6)

  // ---------- 2. 一次空气与混合气量 ----------
  // 大气式燃烧器靠燃气射流引射一次空气，引射效率 < 1；混合气在炉头内略升温
  const primaryAirFlow = gasFlow * gas.stoichAir * alpha * ENTRAINMENT_EFFICIENCY;
  const mixTempFactor = 1 + MIX_TEMP_RISE / T_STD; // ≈1.21，仅温度膨胀修正
  const mixtureFlow = (gasFlow + primaryAirFlow) * mixTempFactor; // m³/h

  // ---------- 3. 逐环出口流速与工况 ----------
  const areas = rings.map(ringArea);
  const totalArea = areas.reduce((s, a) => s + a, 0); // mm²
  const sl = laminarFlameSpeed(gas, alpha);

  const ringDiags: RingDiagnostic[] = rings.map((ring, i) => {
    const n = ringPortCount(ring);
    // 按面积分配混合气量
    const share = totalArea > 0 ? areas[i] / totalArea : 0;
    const ringMixtureM3s = (mixtureFlow * share) / 3600;
    // 面积单位换算：1 mm² = 1e-6 m²（长度换算 mm2m 不可直接用于面积）
    const ringAreaM2 = areas[i] * 1e-6;
    const v = ringAreaM2 > 0 ? ringMixtureM3s / ringAreaM2 : 0;

    const ratio = sl > 0 ? v / sl : Infinity;
    let regime: FlameRegime = 'normal-blue';
    // 优先级：回火 > 离焰 > 黄焰 > 正常（均以 v/Sl 无量纲速度比判定）
    if (v > 0 && ratio < FLASHBACK_K) regime = 'flashback';
    else if (ratio > LIFT_K) regime = 'lift';
    else {
      const yellowIdx =
        (gas.yellowProne / 0.45) *
        (clamp(0.78 - alpha, 0, 0.58) / 0.35) *
        clamp(ring.portDiameter / 1.4, 0.4, 2.4);
      if (yellowIdx > 1) regime = 'yellow';
    }

    // Bunsen 内锥高度 h = d * v / (2 Sl)（倾角引入 cos 修正）
    const tiltRad = (ring.tilt * Math.PI) / 180;
    const innerCone =
      sl > 0
        ? (ring.portDiameter * ratio) / (2 * Math.cos(tiltRad))
        : 0;

    return {
      ringId: ring.id,
      ringName: ring.name,
      portCount: n,
      totalArea: areas[i],
      exitVelocity: v,
      laminarSpeed: sl,
      velocityRatio: ratio,
      regime,
      innerConeHeight: innerCone,
    };
  });

  // ---------- 4. 整体工况与安全裕度 ----------
  const ratios = ringDiags.map((d) => d.velocityRatio);
  const vMax = ringDiags.reduce((m, d) => Math.max(m, d.exitVelocity), 0);
  const ratioMax = ratios.reduce((m, r) => Math.max(m, r), 0);
  const ratioMin = ratios.filter((r) => r > 0).reduce((m, r) => Math.min(m, r), Infinity);
  // 指数统一为“>1 触发”：离焰看最大速度比，回火看最小速度比
  const liftIndex = ratioMax / LIFT_K;
  const flashbackIndex = Number.isFinite(ratioMin) ? FLASHBACK_K / ratioMin : 0;
  const worstRing = ringDiags.reduce<FlameRegime>(
    (worst, d) => (REGIME_SEVERITY[d.regime] > REGIME_SEVERITY[worst] ? d.regime : worst),
    'normal-blue',
  );
  const yellowIndex =
    (gas.yellowProne / 0.45) *
    (clamp(0.78 - alpha, 0, 0.58) / 0.35) *
    clamp(
      rings.reduce((s, r) => s + r.portDiameter, 0) / Math.max(1, rings.length) / 1.4,
      0.4,
      2.4,
    );

  // ---------- 5. 火焰高度（经验关联式） ----------
  const heightBase = 22 * Math.sqrt(Math.max(0.1, actualLoad)); // mm
  const alphaLength = 1 + 0.9 * clamp((0.8 - alpha) / 0.8, -0.5, 1.2);
  let flameHeight = heightBase * alphaLength;
  if (worstRing === 'yellow') flameHeight *= 1.35;
  if (worstRing === 'lift') flameHeight *= 0.75;
  if (worstRing === 'flashback') flameHeight *= 0.35;
  flameHeight = clamp(flameHeight, 4, 220);

  // ---------- 6. 风偏 ----------
  const wind = clamp(params.windSpeed, 0, 3);
  const tiltAngle = wind > 0 ? Math.atan((0.55 * wind) / Math.max(0.4, vMax)) : 0; // rad
  const flameTilt = flameHeight * Math.sin(tiltAngle); // mm 顶端横移

  // ---------- 7. 锅底热流径向分布 ----------
  const { heatProfile, avgHeatFlux, peakHeatFlux, thermalEfficiency, absorbedPower } =
    buildHeatProfile(params, rings, ringDiags, actualLoad, worstRing);

  const color = regimeColor(worstRing, alpha);
  const verdict = buildVerdict(worstRing, liftIndex, flashbackIndex, yellowIndex, vMax, sl);

  return {
    paramsHash,
    gasFlow,
    actualLoad,
    primaryAirFlow,
    mixtureFlow,
    regime: worstRing,
    metrics: { liftIndex, flashbackIndex, yellowIndex },
    flameHeight,
    flameTilt,
    color,
    rings: ringDiags,
    heatProfile,
    avgHeatFlux,
    peakHeatFlux,
    thermalEfficiency,
    absorbedPower,
    verdict,
  };
}

function buildHeatProfile(
  params: SimParams,
  rings: BurnerRing[],
  diags: RingDiagnostic[],
  load: number,
  regime: FlameRegime,
): {
  heatProfile: number[];
  avgHeatFlux: number;
  peakHeatFlux: number;
  thermalEfficiency: number;
  absorbedPower: number;
} {
  const potR = mm2m(params.potDiameter) / 2;
  const hasPot = params.potHeight > 0 && potR > 0;
  if (!hasPot) {
    return {
      heatProfile: new Array(HEAT_PROFILE_SAMPLES).fill(0),
      avgHeatFlux: 0,
      peakHeatFlux: 0,
      thermalEfficiency: 0,
      absorbedPower: 0,
    };
  }

  // 工况惩罚系数
  const regimePenalty: Record<FlameRegime, number> = {
    'normal-blue': 1,
    yellow: 0.82,
    lift: 0.6,
    flashback: 0.45,
  };
  // 锅高适配：火焰顶端略低于锅底最佳
  const flameLen = 22 * Math.sqrt(Math.max(0.1, load));
  const gapFactor = clamp(1 - Math.abs(params.potHeight - flameLen * 0.9) / (flameLen * 1.4), 0.35, 1);
  const windFactor = 1 - 0.12 * clamp(params.windSpeed / 3, 0, 1);
  const efficiency = clamp(0.62 * regimePenalty[regime] * gapFactor * windFactor, 0.05, 0.8);
  const absorbed = load * efficiency; // kW

  // 各环在锅底的高斯热流斑（面积加权分配功率）
  const totalA = diags.reduce((s, d) => s + d.totalArea, 0) || 1;
  const gaussians = rings.map((ring, i) => {
    const powerKw = absorbed * (diags[i].totalArea / totalA);
    const meanR = mm2m(ring.radius);
    // 扩散宽度随锅高增大（火焰被锅底摊开）
    const sigma = mm2m(6 + params.potHeight * 0.18 + ring.portDiameter * 0.8);
    return { powerKw, meanR, sigma };
  });

  const profile: number[] = [];
  let peak = 0;
  for (let s = 0; s < HEAT_PROFILE_SAMPLES; s++) {
    const r = potR * (s / (HEAT_PROFILE_SAMPLES - 1));
    let flux = 0; // kW/m²
    for (const g of gaussians) {
      const ringCircumference = 2 * Math.PI * Math.max(g.meanR, 0.005);
      const norm = 1 / (2 * Math.PI * ringCircumference * g.sigma);
      const d2 = (r - g.meanR) ** 2;
      flux += g.powerKw * norm * Math.exp(-d2 / (2 * g.sigma * g.sigma));
    }
    profile.push(flux);
    peak = Math.max(peak, flux);
  }

  // 径向平均（圆环面积加权）
  let weightedSum = 0;
  let weightSum = 0;
  for (let s = 0; s < HEAT_PROFILE_SAMPLES; s++) {
    const r0 = potR * s / HEAT_PROFILE_SAMPLES;
    const r1 = potR * (s + 1) / HEAT_PROFILE_SAMPLES;
    const w = Math.PI * (r1 * r1 - r0 * r0);
    weightedSum += profile[s] * w;
    weightSum += w;
  }
  const avg = weightSum > 0 ? weightedSum / weightSum : 0;

  return {
    heatProfile: profile,
    avgHeatFlux: avg,
    peakHeatFlux: peak,
    thermalEfficiency: efficiency,
    absorbedPower: absorbed,
  };
}

function buildVerdict(
  regime: FlameRegime,
  liftIndex: number,
  flashbackIndex: number,
  yellowIndex: number,
  vMax: number,
  sl: number,
): string {
  const lines: string[] = [];
  switch (regime) {
    case 'flashback':
      lines.push(
        `【回火】火孔流速 ${vMax.toFixed(2)} m/s 与燃烧速度 ${sl.toFixed(2)} m/s 之比低于回火界限 ${FLASHBACK_K}，火焰传播速度超过出口流速，火焰将缩回火孔内部燃烧，有烧损引射器风险。`,
      );
      lines.push('建议：减小火孔孔径（提高出口流速）、降低一次空气比或更换燃烧速度更低的气源方案。');
      break;
    case 'lift':
      lines.push(
        `【离焰】离焰指数 ${liftIndex.toFixed(2)} > 1，火孔流速超过燃烧速度的 ${LIFT_K} 倍界限，火焰根部脱离火孔，继续提负荷将吹脱熄火。`,
      );
      lines.push('建议：增大火孔孔径或孔数（降低出口流速）、校核供气压力匹配性，必要时加稳焰结构。');
      break;
    case 'yellow':
      lines.push(
        `【黄焰】黄焰指数 ${yellowIndex.toFixed(2)} > 1，一次空气不足/孔径偏大，碳氢化合物裂解产生碳烟，CO 排放升高且锅底积碳。`,
      );
      lines.push('建议：开大一次空气风门提高 α、缩小火孔孔径或减少孔数。');
      break;
    default:
      lines.push(
        `【正常蓝焰】离焰指数 ${liftIndex.toFixed(2)}、回火指数 ${flashbackIndex.toFixed(2)}、黄焰指数 ${yellowIndex.toFixed(2)} 均在安全区内，预混充分。`,
      );
      lines.push('可继续评估锅底热流均匀性与热效率。');
  }
  return lines.join('\n');
}

/** 复现性自检：同一参数连续仿真 N 次，结果必须完全一致 */
export function reproducibilityCheck(
  burner: Burner,
  gas: GasSource,
  params: SimParams,
  runs = 3,
): { passed: boolean; hashes: number[]; mismatchField?: string } {
  const hashes: number[] = [];
  const first = simulate(burner, gas, params);
  for (let i = 0; i < runs; i++) {
    const r = simulate(burner, gas, params);
    hashes.push(fnv1aHash(stableStringify(r)));
    if (i === 0) continue;
    const keys = Object.keys(r) as (keyof SimResult)[];
    for (const k of keys) {
      if (stableStringify(r[k]) !== stableStringify(first[k])) {
        return { passed: false, hashes, mismatchField: k };
      }
    }
  }
  return { passed: true, hashes };
}
