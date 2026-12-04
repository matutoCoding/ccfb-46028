// ============================================================
// 燃气灶火焰仿真核心引擎（纯函数、确定性）
//
// 模型说明（工程经验标定模型，版本 MODEL_VERSION）：
//  1. 喷嘴孔口流量：伯努利孔口方程 Q = Cd·A·sqrt(2ΔP/ρ)，阀门档位线性缩放；
//  2. 一次空气量 = λ1 · 理论空气量 · 燃气流量；
//  3. 火孔出口速度：混合气量 / 火孔总通流面积（同静压腔各环速度近似相等）；
//  4. 一次混合气当量比 φ=1/λ1，层流燃烧速度随富燃程度衰减（标定曲线）；
//  5. 火焰高度 = 孔径 × sqrt(出口速度) × 孔距合并系数，再按工况修正；
//  6. 工况判定用显式阈值规则（黄焰/离焰/回火/风偏），每条结论都带
//     指标值、阈值与严重度，UI 可解释、报告可复核；
//  7. 全部扰动来自参数哈希而非随机数，同参数两次仿真结果逐位一致。
// ============================================================
import type {
  Burner,
  ConditionVerdict,
  ExperimentRecord,
  GasSource,
  RingResult,
  SimInput,
  SimResult,
  VerdictReason,
  FlameVisual,
} from './types';
import { clamp, fnv1aHex, rad, smoothstep, stableStringify } from './rng';
import { computeHeat } from './heat';

export const MODEL_VERSION = 'flame-lab-1.0';

/** 判定阈值（集中定义，报告与测试共用） */
export const THRESHOLDS = {
  /** 速度比 VR=v出口/S燃烧速度：高于此值开始有离焰风险 */
  vrLiftOn: 24,
  vrLiftFull: 42,
  /** VR 低于此值开始有回火风险（火焰传播速度接近/超过出口速度） */
  vrFlashbackOn: 7.5,
  vrFlashbackFull: 2.2,
  /** 风速离焰贡献起始 m/s */
  windLiftOn: 4.5,
  windLiftMax: 8,
  /** 明显风偏（视觉+flag）起始 m/s */
  windDriftOn: 1.2,
  /** 现象触发的严重度门槛 */
  flagSeverity: 0.2,
  nozzleDischarge: 0.68,
} as const;

export function canonicalRequest(input: SimInput, burner: Burner, gas: GasSource): string {
  return stableStringify({
    modelVersion: MODEL_VERSION,
    input,
    burner: {
      id: burner.id,
      name: burner.name,
      model: burner.model,
      outerDiameter: burner.outerDiameter,
      ratedPower: burner.ratedPower,
      nozzleMm: burner.nozzleMm,
      rings: burner.rings.map((r) => ({
        id: r.id,
        name: r.name,
        radius: r.radius,
        holeCount: r.holeCount,
        holeDiameter: r.holeDiameter,
        slotLength: r.slotLength ?? 0,
        holeShape: r.holeShape,
        tiltAngle: r.tiltAngle,
        enabled: r.enabled,
      })),
    },
    gas: {
      id: gas.id,
      kind: gas.kind,
      calorificValue: gas.calorificValue,
      pressure: gas.pressure,
      density: gas.density,
      stoichAir: gas.stoichAir,
      flameSpeed: gas.flameSpeed,
      yellowLambdaThreshold: gas.yellowLambdaThreshold,
    },
  });
}

/** 孔面积 mm² */
export function holeAreaMm2(diameter: number, shape: 'round' | 'slot', slotLength?: number): number {
  if (shape === 'slot') {
    const len = slotLength ?? diameter * 2.4;
    return diameter * len; // 矩形槽近似
  }
  return (Math.PI * diameter * diameter) / 4;
}

/**
 * 有效层流燃烧速度 cm/s。
 * 一次空气系数 λ1∈[0.3,1] → 一次混合气为富燃（φ=1/λ1≥1），
 * 富燃侧燃烧速度按标定曲线衰减（甲烷/丙烷趋势一致）。
 */
export function effectiveFlameSpeedCmS(gas: GasSource, lambda: number, ambientTemp = 25): number {
  const phi = 1 / clamp(lambda, 0.3, 1);
  const rich = clamp(phi - 1, 0, 1);
  const factor = 1 - 0.72 * smoothstep(0, 0.85, rich);
  const tempCorr = 1 + (ambientTemp - 20) * 0.0012;
  return gas.flameSpeed * factor * tempCorr;
}

interface ClassifyOutput {
  verdict: ConditionVerdict;
  yellowSev: number;
  liftSev: number;
  flashSev: number;
  driftSev: number;
  vrMin: number;
  vrMax: number;
}

function classify(
  input: SimInput,
  gas: GasSource,
  load: number,
  ringResults: RingResult[],
): ClassifyOutput {
  const T = THRESHOLDS;
  const lambda = input.primaryAirRatio;
  const wind = input.windSpeed;

  const vrList = ringResults.map((r) => r.velocityRatio);
  const vrMin = Math.min(...vrList);
  const vrMax = Math.max(...vrList);
  const vr = vrMax; // 判定按最不利（最大 VR 离焰 / 最小 VR 回火分别取）

  // ---- 黄焰：一次空气不足为主，高负荷加剧 ----
  const yAir = clamp(
    (gas.yellowLambdaThreshold - lambda) / (gas.yellowLambdaThreshold - 0.3),
    0,
    1,
  );
  const yLoad = clamp((load - 0.98) / 0.2, 0, 1) * 0.15;
  const yellowSev = clamp(yAir * 0.9 + yLoad, 0, 1);

  // ---- 离焰：出口速度/燃烧速度比过高 + 强风 ----
  const liftV = clamp((vr - T.vrLiftOn) / (T.vrLiftFull - T.vrLiftOn), 0, 1);
  const liftW = clamp((wind - T.windLiftOn) / (T.windLiftMax - T.windLiftOn), 0, 1) * 0.55;
  const liftSev = clamp(Math.max(liftV, liftW) + liftV * liftW * 0.25, 0, 1);

  // ---- 回火：VR 过低（燃烧速度追上出口气流）----
  const flashSev = clamp((T.vrFlashbackOn - vrMin) / (T.vrFlashbackOn - T.vrFlashbackFull), 0, 1);

  // ---- 风偏 ----
  const driftSev = clamp(wind / T.windLiftMax, 0, 1);

  const reasons: VerdictReason[] = [];

  reasons.push({
    key: 'primary-air',
    text: `一次空气系数 λ1=${lambda.toFixed(2)}，${gas.name}黄焰临界 ${gas.yellowLambdaThreshold.toFixed(2)}；λ1 越低混合越富、析碳越重`,
    metric: 'λ1',
    value: lambda,
    threshold: gas.yellowLambdaThreshold,
    triggered: yellowSev >= T.flagSeverity,
    severity: yellowSev,
  });

  reasons.push({
    key: 'velocity-ratio-lift',
    text: `火孔出口速度/燃烧速度比 VR=${vr.toFixed(1)}（各环 ${vrMin.toFixed(1)}~${vrMax.toFixed(1)}）；VR>${T.vrLiftOn} 时焰根稳不住、趋向离焰`,
    metric: 'VR(max)',
    value: vr,
    threshold: T.vrLiftOn,
    triggered: liftSev >= T.flagSeverity && liftV > 0,
    severity: liftV,
  });

  reasons.push({
    key: 'velocity-ratio-flashback',
    text: `最小 VR=${vrMin.toFixed(1)}；VR<${T.vrFlashbackOn} 时火焰传播速度接近/超过出口速度，火焰会回缩入火孔（回火）`,
    metric: 'VR(min)',
    value: vrMin,
    threshold: T.vrFlashbackOn,
    triggered: flashSev >= T.flagSeverity,
    severity: flashSev,
  });

  reasons.push({
    key: 'wind',
    text: `环境风速 ${wind.toFixed(1)} m/s；≥${T.windDriftOn} m/s 火焰明显偏斜，≥${T.windLiftOn} m/s 可能吹脱焰根`,
    metric: 'wind m/s',
    value: wind,
    threshold: T.windDriftOn,
    triggered: wind >= T.windDriftOn,
    severity: driftSev,
  });

  reasons.push({
    key: 'load',
    text: `相对设计热负荷 ${(load * 100).toFixed(0)}%（热负荷/额定）；超高负荷下混合与换热裕量下降`,
    metric: 'load',
    value: load,
    threshold: 1,
    triggered: load > 1.02,
    severity: clamp((load - 1) / 0.2, 0, 1),
  });

  const flags = {
    yellow: yellowSev >= T.flagSeverity,
    lift: liftSev >= T.flagSeverity,
    flashback: flashSev >= T.flagSeverity,
    drift: wind >= T.windDriftOn,
  };

  // 主工况按安全优先级：回火 > 离焰 > 黄焰 > 蓝焰
  let primary: ConditionVerdict['primary'] = 'blue';
  let label = '蓝焰 · 燃烧正常';
  if (flags.flashback) {
    primary = 'flashback';
    label = '回火 · 火焰回缩';
  } else if (flags.lift) {
    primary = 'lift';
    label = flags.yellow ? '离焰 · 伴黄焰' : '离焰 · 焰根脱孔';
  } else if (flags.yellow) {
    primary = 'yellow';
    label = '黄焰 · 燃烧不完全';
  }
  if (flags.drift && primary === 'blue') label = '蓝焰 · 正常（有风偏）';
  if (flags.drift && primary === 'yellow') label = '黄焰 · 有风偏';

  return {
    verdict: { primary, label, flags, severity: { yellow: yellowSev, lift: liftSev, flashback: flashSev, drift: driftSev }, reasons, vrMin, vrMax },
    yellowSev,
    liftSev,
    flashSev,
    driftSev,
    vrMin,
    vrMax,
  };
}

/** 执行一次完整仿真（纯函数） */
export function simulate(input: SimInput, burner: Burner, gas: GasSource): SimResult {
  // ---------- 1. 喷嘴流量与热负荷 ----------
  const nozzleD = burner.nozzleMm[gas.kind] / 1000; // m
  const nozzleArea = (Math.PI * nozzleD * nozzleD) / 4;
  const jetVelocity = Math.sqrt((2 * gas.pressure) / gas.density); // 伯努利理论速度
  const qGasFull = THRESHOLDS.nozzleDischarge * nozzleArea * jetVelocity; // m³/s
  const qGas = qGasFull * clamp(input.powerLevel, 0.05, 1.2);
  const nozzleVelocity = qGas / nozzleArea;

  const heatPower = qGas * gas.calorificValue * 1000; // MJ/m³ × m³/s × 1000 = kW
  const primaryAirFlow = input.primaryAirRatio * gas.stoichAir * qGas;
  const mixFlowTotal = qGas + primaryAirFlow;

  // ---------- 2. 火孔通流与出口速度 ----------
  const enabledRings = burner.rings.filter((r) => r.enabled && r.holeCount > 0);
  const ringAreas = enabledRings.map((r) => r.holeCount * holeAreaMm2(r.holeDiameter, r.holeShape, r.slotLength));
  const areaTotalMm2 = ringAreas.reduce((s, a) => s + a, 0);
  const areaTotalM2 = areaTotalMm2 * 1e-6;
  const portVelocity = mixFlowTotal / areaTotalM2; // m/s（同静压腔近似）

  // ---------- 3. 燃烧速度与各环火焰高度 ----------
  const sCmS = effectiveFlameSpeedCmS(gas, input.primaryAirRatio, input.ambientTemp);
  const sMps = sCmS / 100;

  const load = heatPower / burner.ratedPower;

  const ringResults: RingResult[] = enabledRings.map((r, i) => {
    const aMm2 = ringAreas[i];
    const share = aMm2 / areaTotalMm2;
    const v = portVelocity; // 同腔等速
    const vCmS = v * 100;
    const vr = vCmS / sCmS;

    // 本生锥角：sin α = S_L / v
    const sinA = clamp(sMps / v, 0.02, 0.92);
    const coneHeight = r.holeDiameter / 2 / Math.tan(Math.asin(sinA));

    // 孔距与合并系数（孔越密，相邻火焰合并成连续焰幕，表观越高）
    const pitch = (2 * Math.PI * r.radius) / r.holeCount;
    const pitchRatio = pitch / r.holeDiameter;
    const merge = clamp(1.32 - 0.16 * (pitchRatio - 2.0), 0.72, 1.28);

    // 经验火焰舌高度（标定：默认工况外环约 85~125mm）
    let h = 20 * r.holeDiameter * Math.sqrt(Math.max(v, 0.1)) * merge;
    return {
      ringId: r.id,
      ringName: r.name,
      radius: r.radius,
      totalAreaMm2: aMm2,
      mixFlow: mixFlowTotal * share,
      exitVelocity: v,
      exitVelocityCmS: vCmS,
      flameSpeed: sCmS,
      velocityRatio: vr,
      coneHeight,
      flameHeight: h,
      heatPower: heatPower * share,
      heightJitter: 1,
    };
  });

  // 用真实环结果重新判定（VR 跨环统计）
  const classified = classify(input, gas, load, ringResults);
  const { verdict, yellowSev, liftSev, flashSev, driftSev } = classified;

  // ---------- 4. 工况修正火焰高度 ----------
  const windStretch = 1 + 0.05 * (input.windSpeed / THRESHOLDS.windLiftMax);
  for (const rr of ringResults) {
    rr.flameHeight = clamp(
      rr.flameHeight * (1 + 0.32 * yellowSev) * (1 + 0.22 * liftSev) * (1 - 0.5 * flashSev) * windStretch,
      10,
      260,
    );
  }

  const outerRing = ringResults.reduce((a, b) => (b.radius >= a.radius ? b : a), ringResults[0]);
  const innerRing = ringResults.reduce((a, b) => (b.radius <= a.radius ? b : a), ringResults[0]);
  const outerHeight = outerRing?.flameHeight ?? 80;
  const innerHeight = innerRing?.flameHeight ?? 60;

  // ---------- 5. 风偏视觉参数 ----------
  const wDir = rad(input.windDirection);
  const windVec: [number, number] = [Math.sin(wDir), Math.cos(wDir)];
  const tipDriftMm = input.windSpeed * 10.5 * (outerHeight / 120);

  const visual: FlameVisual = {
    outerHeight,
    innerHeight,
    yellowFactor: clamp(yellowSev * 1.18, 0, 1),
    liftGap: 28 * liftSev,
    flashbackDepth: 18 * flashSev,
    tipDriftMm,
    windVec,
    flicker: clamp(0.22 + 0.45 * yellowSev + 0.5 * liftSev + 0.35 * flashSev + 0.25 * (input.windSpeed / 8), 0, 1),
    combustionQuality: clamp(1 - 0.5 * yellowSev - 0.45 * liftSev - 0.55 * flashSev - 0.1 * (input.windSpeed / 8), 0.05, 1),
  };

  // ---------- 6. 锅底受热 ----------
  const heat = computeHeat(input, burner, gas, ringResults, visual, heatPower);

  const fingerprint = fnv1aHex(canonicalRequest(input, burner, gas));

  const result: SimResult = {
    fingerprint,
    input: { ...input },
    gas: {
      id: gas.id,
      name: gas.name,
      kind: gas.kind,
      calorificValue: gas.calorificValue,
      pressure: gas.pressure,
      density: gas.density,
      stoichAir: gas.stoichAir,
      flameSpeed: gas.flameSpeed,
      yellowLambdaThreshold: gas.yellowLambdaThreshold,
    },
    burner: {
      id: burner.id,
      name: burner.name,
      model: burner.model,
      outerDiameter: burner.outerDiameter,
      ratedPower: burner.ratedPower,
      nozzleMm: { ...burner.nozzleMm },
      rings: burner.rings.map((r) => ({ ...r })),
    },
    gasFlow: qGas,
    nozzleVelocity,
    heatPower,
    primaryAirFlow,
    mixFlowTotal,
    portHeatFlux: heatPower / (areaTotalMm2 * 1e-6), // kW/m²
    rings: ringResults,
    verdict,
    visual,
    heat,
    modelVersion: MODEL_VERSION,
  };

  return result;
}

/** 生成一条试验记录（不写库） */
export function makeRecord(
  id: string,
  title: string,
  input: SimInput,
  burner: Burner,
  gas: GasSource,
  opts: { note?: string; tags?: string[]; photoId?: string; photoKind?: ExperimentRecord['photoKind']; createdAt?: number } = {},
): ExperimentRecord {
  const result = simulate(input, burner, gas);
  if (opts.createdAt !== undefined) result.computedAt = opts.createdAt;
  return {
    id,
    title,
    createdAt: opts.createdAt ?? Date.now(),
    note: opts.note ?? '',
    result,
    photoId: opts.photoId,
    photoKind: opts.photoKind ?? 'none',
    tags: opts.tags ?? [],
  };
}

/** 工况码 → 中文/配色统一映射 */
export const CONDITION_META: Record<
  ConditionVerdict['primary'],
  { label: string; color: string; bg: string; desc: string }
> = {
  blue: {
    label: '蓝焰正常',
    color: '#38bdf8',
    bg: 'rgba(56,189,248,0.12)',
    desc: '一次空气充足、出口速度与燃烧速度匹配，火焰呈稳定蓝色内锥与淡蓝外焰。',
  },
  yellow: {
    label: '黄焰',
    color: '#fbbf24',
    bg: 'rgba(251,191,36,0.12)',
    desc: '一次空气不足，碳氢化合物热裂解生成碳粒，碳粒白炽发光形成黄色火焰，伴随 CO 与烟灰。',
  },
  lift: {
    label: '离焰',
    color: '#fb923c',
    bg: 'rgba(251,146,60,0.12)',
    desc: '火孔出口气流速度超过火焰传播稳定上限，焰根被推离火孔，严重时熄火。',
  },
  flashback: {
    label: '回火',
    color: '#f87171',
    bg: 'rgba(248,113,113,0.14)',
    desc: '燃烧速度大于出口气流速度，火焰沿火孔回窜入炉头内部，有烧损与爆燃风险。',
  },
};
