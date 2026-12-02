// 确定性燃烧仿真引擎（纯函数）
// 设计原则：
//  1) evaluateParams(params) 只依赖输入参数，不读时钟/随机/DOM —— 同参数两次计算结果逐字节一致；
//  2) 工况判定由显式无量纲稳定性指数 + 固定阈值得到，UI 同时展示中间量，保证“判断与参数一致”；
//  3) 模型为工程近似（孔口流量 + 层流火焰速度 + 稳定性裕度 + 锅底热流核），数值经过场景标定。
import type {
  HeatField,
  RingResult,
  RingSpec,
  SimParams,
  SimulationResult,
  Regime,
  EfficiencyBreakdown,
} from './types';
import { MODEL_VERSION } from './data';
import { clamp, deg2rad, smoothstep, stableHash } from './rng';

// ---------------- 标定常数（集中管理，scripts/calibrate.mjs 用于网格标定） ----------------
const CD_INJECTOR = 0.62; // 喷嘴流量系数
const K_BACK = 3.6; // 回火临界速度系数（vBack = K_BACK * S0 * qBack * α修正 * 富燃修正）
const K_LIFT = 9.0; // 离焰临界速度系数（vLift = K_LIFT * S0 * qLift * α修正）
const WIND_DISTURB = 0.5; // 横风对孔口持焰的等效扰动速度系数
const RISK_TRIGGER = 0.05; // 风险分超过该值即判定该异常（越限即触发）
const YELLOW_ALPHA_HI = 0.55; // α 低于此值开始出现黄焰倾向
const YELLOW_ALPHA_LO = 0.30; // α 低于此值黄焰风险满格
const CONE_VISUAL_SCALE = 1.7; // 内锥几何高度的视觉放大系数

/** 富燃扩散燃烧修正：α 很低时火焰以扩散方式锚定，回火/离焰判据让位给黄焰通道 */
function richDiffusionFactor(alpha: number): number {
  return smoothstep(0.32, 0.55, alpha);
}

/** 一次混合气（富燃侧为主）的层流火焰速度曲线 m/s */
function laminarSpeed(alpha: number, s0: number): number {
  const phi = 1 / Math.max(alpha, 0.12);
  const peak = 1.05;
  const sigma = phi <= peak ? 0.28 : 0.55; // 富燃侧更宽
  return s0 * Math.exp(-((phi - peak) ** 2) / (2 * sigma * sigma));
}

/**
 * 有效锚定速度：低一次风时混合物处于富燃扩散燃烧区，
 * 火焰以扩散方式锚定在火孔边缘，用一条下限地板避免误判离焰/回火。
 */
function anchorSpeed(alpha: number, gasFlameSpeed: number): number {
  const premix = laminarSpeed(alpha, gasFlameSpeed);
  const diffusionFloor = gasFlameSpeed * 0.5 * (1 - smoothstep(0.3, 0.58, alpha));
  return Math.max(premix, diffusionFloor);
}

interface RingEval {
  ring: RingSpec;
  result: RingResult;
}

function evaluateRing(params: SimParams, ring: RingSpec): RingEval {
  const { gas } = params;
  const enabled = ring.enabled;

  // holeCount 为整环总孔数；rows=2 时两排错位（不改变总开孔面积）
  const holeTotal = ring.holeCount;
  const holeAreaMm2 = holeTotal * Math.PI * (ring.holeDiameterMm / 2) ** 2;
  const holeAreaM2 = holeAreaMm2 * 1e-6;

  // 喷嘴（按气源种类选匹配孔径）孔口流量
  const injectorDmm = ring.injectorByGas[gas.kind] ?? ring.injectorByGas.custom ?? 0.9;
  const injAreaM2 = Math.PI * (injectorDmm / 2 / 1000) ** 2;
  const dpPa = gas.pressureKpa * 1000;
  const vOrifice = Math.sqrt((2 * dpPa) / gas.densityKgM3);
  const gasFlowM3s = CD_INJECTOR * injAreaM2 * vOrifice;
  const gasFlowM3h = gasFlowM3s * 3600;
  const powerKw = gasFlowM3s * gas.calorificValue * 1000; // m³/s * MJ/m³ = MW -> kW

  // 一次空气（体积流量近似相加）与火孔出口混合气平均速度
  const primaryAirFlow = gasFlowM3s * params.primaryAir * gas.stoichAir;
  const mixFlowM3s = gasFlowM3s + primaryAirFlow;
  const mixVelocityMs = enabled ? mixFlowM3s / holeAreaM2 : 0;

  const phi = 1 / Math.max(params.primaryAir, 0.12);
  const sAnchor = anchorSpeed(params.primaryAir, gas.flameSpeedMs);

  // 孔径修正：大孔淬熄距离效应弱 -> 回火临界升高；小孔出口速度梯度大、持焰差 -> 离焰临界略降
  const qBack = clamp(0.75 + 0.28 * ring.holeDiameterMm, 0.8, 1.6);
  const qLift = clamp(1.25 - 0.15 * (ring.holeDiameterMm - 1.5), 0.9, 1.3);
  // 一次风对火焰传播/持焰的温和修正（α 低时富燃，传播变慢）
  const alphaBackFactor = 0.75 + 0.25 * clamp(params.primaryAir / 0.6, 0, 1);
  const alphaLiftFactor = 0.85 + 0.15 * clamp(params.primaryAir / 0.7, 0, 1);
  // 低一次风富燃扩散区：回火/离焰判据让位给黄焰（扩散焰稳定锚定）
  const richFactor = richDiffusionFactor(params.primaryAir);

  const backVelocityMs = K_BACK * gas.flameSpeedMs * qBack * alphaBackFactor * richFactor;
  const liftVelocityMs = K_LIFT * gas.flameSpeedMs * qLift * alphaLiftFactor;
  const windEq = params.windSpeed * WIND_DISTURB;
  const liftEffectiveVelocity = mixVelocityMs + windEq;

  // 风险分 = 临界越限幅度（0 安全，越大越严重）
  const flashRisk = enabled
    ? clamp((backVelocityMs - mixVelocityMs) / Math.max(backVelocityMs, 0.2), 0, 1)
    : 0;
  const liftRisk = enabled
    ? clamp((liftEffectiveVelocity - liftVelocityMs) / Math.max(liftVelocityMs, 0.2), 0, 1)
    : 0;
  const yellowRisk = clamp(
    (YELLOW_ALPHA_HI - params.primaryAir) / (YELLOW_ALPHA_HI - YELLOW_ALPHA_LO),
    0,
    1,
  );

  // 工况判定（单环）：安全优先级 回火 > 离焰 > 黄焰 > 蓝焰；阈值固定 => 同参必同判
  let regime: Regime = 'blue';
  if (enabled && flashRisk > RISK_TRIGGER) regime = 'flashback';
  else if (enabled && liftRisk > RISK_TRIGGER) regime = 'lift';
  else if (enabled && yellowRisk > 0.12) regime = 'yellow';
  if (!enabled) regime = 'blue';

  // ---- 火焰几何与颜色 ----
  const pitchMm = (2 * Math.PI * ring.radiusMm) / ring.holeCount; // 单排相邻孔弧距
  const powerPerHoleKw = powerKw / Math.max(holeTotal, 1);

  // 内焰锥高：Bunsen 锥几何 h ≈ d·v/(2s)，加视觉系数与上下限
  const innerHeightMm = clamp(
    (ring.holeDiameterMm * mixVelocityMs) / (2 * Math.max(sAnchor, 0.05)) * CONE_VISUAL_SCALE,
    4,
    42,
  );

  // 外焰高度：环功率 + 单孔功率经验相关，黄焰拉长、横风压低
  let outerHeightMm =
    20 + 22 * Math.sqrt(Math.max(powerKw, 0)) + 62 * Math.sqrt(Math.max(powerPerHoleKw, 0));
  outerHeightMm *= 1 + 0.55 * yellowRisk; // 富燃扩散焰更长
  outerHeightMm *= 1 - 0.1 * clamp((params.primaryAir - 0.5) / 0.4, 0, 1); // 一次风足略短
  outerHeightMm *= 1 - 0.04 * params.windSpeed; // 风使火焰压低
  outerHeightMm = clamp(outerHeightMm, 18, 150);

  const liftGapMm = regime === 'lift' ? clamp(6 + 26 * liftRisk, 4, 34) : 0;
  if (regime === 'lift') outerHeightMm = clamp(outerHeightMm * (1 + 0.22 * liftRisk), 18, 170);
  if (regime === 'flashback') outerHeightMm *= 0.42; // 火焰缩回火孔/腔内

  // 颜色混合系数
  const yellowMix = clamp(
    yellowRisk * 1.05 +
      0.06 * clamp((YELLOW_ALPHA_HI - params.primaryAir) / 0.25, 0, 1) +
      (gas.kind === 'lpg' ? 0.04 : 0),
    0,
    1,
  );
  const flameTempC = Math.round(
    clamp(1880 - 520 * yellowMix - 130 * liftRisk - 220 * flashRisk, 1020, 1950),
  );

  // 风致焰尖偏移（风向 = 火焰被吹向的方向）
  const bendMag =
    clamp(params.windSpeed * 15, 0, 130) * clamp(outerHeightMm / 55, 0.6, 1.8);
  const wDir = deg2rad(params.windDirDeg);
  const bendXMm = Math.cos(wDir) * bendMag;
  const bendZMm = Math.sin(wDir) * bendMag;

  // 倾角在锅底平面造成的径向偏移（浮力使焰流回直，取 0.55 系数）
  const tiltOffsetMm = Math.tan(deg2rad(ring.tiltDeg)) * params.potHeightMm * 0.55;

  const result: RingResult = {
    id: ring.id,
    label: ring.label,
    enabled,
    holeTotal,
    holeAreaMm2: Math.round(holeAreaMm2 * 100) / 100,
    pitchMm: Math.round(pitchMm * 100) / 100,
    gasFlowM3s: gasFlowM3s,
    gasFlowM3h: Math.round(gasFlowM3h * 1000) / 1000,
    powerKw: Math.round(powerKw * 100) / 100,
    mixVelocityMs: Math.round(mixVelocityMs * 100) / 100,
    equivalenceRatio: Math.round(phi * 100) / 100,
    anchorSpeedMs: Math.round(sAnchor * 1000) / 1000,
    backVelocityMs: Math.round(backVelocityMs * 100) / 100,
    liftVelocityMs: Math.round(liftVelocityMs * 100) / 100,
    yellowRisk: Math.round(yellowRisk * 1000) / 1000,
    flashRisk: Math.round(flashRisk * 1000) / 1000,
    liftRisk: Math.round(liftRisk * 1000) / 1000,
    regime,
    outerHeightMm: Math.round(outerHeightMm * 10) / 10,
    innerHeightMm: Math.round(innerHeightMm * 10) / 10,
    yellowMix: Math.round(yellowMix * 1000) / 1000,
    flameTempC,
    bendXMm: Math.round(bendXMm * 10) / 10,
    bendZMm: Math.round(bendZMm * 10) / 10,
    liftGapMm: Math.round(liftGapMm * 10) / 10,
    tiltOffsetMm: Math.round(tiltOffsetMm * 10) / 10,
  };
  return { ring, result };
}

/** 锅底热流分布（确定性网格） */
function evaluateHeat(params: SimParams, rings: RingResult[], eta: number): HeatField {
  const RES = 81;
  const extent = params.potRadiusMm;
  const cell = (2 * extent) / RES; // mm
  const cellAreaM2 = (cell * cell) * 1e-6;
  const q = new Array<number>(RES * RES).fill(0);
  const raw = new Array<number>(RES * RES).fill(0);

  const sigmaFor = (r: RingResult) =>
    clamp(6 + 0.32 * params.potHeightMm + 0.02 * r.outerHeightMm, 7, 26);

  for (const r of rings) {
    if (!r.enabled || r.powerKw <= 0) continue;
    const spec = r.id === 'outer' ? params.burner.outer : params.burner.inner;
    const sigma = sigmaFor(r);
    // 到锅底平面时的环中心半径（倾角外扩/内收）
    const rImp = Math.max(4, spec.radiusMm + r.tiltOffsetMm);
    // 风在锅底平面的整体漂移
    const driftT = clamp(params.potHeightMm / Math.max(r.outerHeightMm, 1), 0, 1.4);
    const dx = r.bendXMm * Math.pow(driftT, 1.6);
    const dz = r.bendZMm * Math.pow(driftT, 1.6);
    const lobeN = r.holeTotal;
    const lobePhase = (r.id === 'inner' ? 0.5 : 0) * Math.PI;

    for (let iy = 0; iy < RES; iy++) {
      const y = -extent + (iy + 0.5) * cell;
      for (let ix = 0; ix < RES; ix++) {
        const x = -extent + (ix + 0.5) * cell;
        const rr = Math.hypot(x, y);
        if (rr > extent) continue; // 锅底圆形范围外不计
        const px = x - dx;
        const py = y - dz;
        const polarR = Math.hypot(px, py);
        const ang = Math.atan2(py, px);
        // 环形高斯核
        const dRad = polarR - rImp;
        let w = Math.exp(-(dRad * dRad) / (2 * sigma * sigma));
        // 火孔角向瓣状调制（靠近火孔平面更明显，随高度平滑）
        const lobe = 0.5 + 0.5 * Math.cos(lobeN * ang + lobePhase);
        const angular = 0.72 + 0.28 * Math.pow(lobe, 2.2);
        w *= angular;
        raw[iy * RES + ix] += w;
      }
    }
  }

  const totalPowerKw = rings.reduce((s, r) => s + (r.enabled ? r.powerKw : 0), 0);
  const potPowerKw = totalPowerKw * eta;
  let wSum = 0;
  for (let i = 0; i < raw.length; i++) {
    const ix = i % RES;
    const iy = Math.floor(i / RES);
    const x = -extent + (ix + 0.5) * cell;
    const y = -extent + (iy + 0.5) * cell;
    if (Math.hypot(x, y) <= extent) wSum += raw[i];
  }
  const scale = wSum > 0 ? potPowerKw / wSum : 0; // kW per unit weight
  let max = 0;
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  let peakIdx = 0;
  for (let i = 0; i < q.length; i++) {
    const ix = i % RES;
    const iy = Math.floor(i / RES);
    const x = -extent + (ix + 0.5) * cell;
    const y = -extent + (iy + 0.5) * cell;
    if (Math.hypot(x, y) > extent) continue;
    const v = raw[i] * scale / cellAreaM2; // kW/m²
    q[i] = v;
    sum += v;
    sumSq += v * v;
    n++;
    if (v > max) {
      max = v;
      peakIdx = i;
    }
  }
  const mean = n ? sum / n : 0;
  const std = n ? Math.sqrt(Math.max(0, sumSq / n - mean * mean)) : 0;
  const cv = mean > 1e-6 ? std / mean : 0;

  // 径向剖面（24 档）
  const BINS = 24;
  const binSum = new Array<number>(BINS).fill(0);
  const binCnt = new Array<number>(BINS).fill(0);
  for (let iy = 0; iy < RES; iy++) {
    const y = -extent + (iy + 0.5) * cell;
    for (let ix = 0; ix < RES; ix++) {
      const x = -extent + (ix + 0.5) * cell;
      const rr = Math.hypot(x, y);
      if (rr > extent) continue;
      const b = Math.min(BINS - 1, Math.floor((rr / extent) * BINS));
      binSum[b] += q[iy * RES + ix];
      binCnt[b]++;
    }
  }
  const radial = binSum.map((s, b) => ({
    rMm: Math.round(((b + 0.5) / BINS) * extent * 10) / 10,
    qKwM2: Math.round((binCnt[b] ? s / binCnt[b] : 0) * 10) / 10,
  }));
  const peakIx = peakIdx % RES;
  const peakIy = Math.floor(peakIdx / RES);
  const peakX = -extent + (peakIx + 0.5) * cell;
  const peakY = -extent + (peakIy + 0.5) * cell;

  return {
    resolution: RES,
    extentMm: extent,
    q: q.map((v) => Math.round(v * 100) / 100),
    radial,
    maxKwM2: Math.round(max * 10) / 10,
    meanKwM2: Math.round(mean * 10) / 10,
    uniformityCv: Math.round(cv * 1000) / 1000,
    peakRadiusMm: Math.round(Math.hypot(peakX, peakY) * 10) / 10,
    potPowerKw: Math.round(potPowerKw * 100) / 100,
  };
}

function evaluateEfficiency(params: SimParams, rings: RingResult[], regime: Regime): EfficiencyBreakdown {
  const regimeFactor =
    regime === 'blue' ? 1 : regime === 'yellow' ? 0.8 : regime === 'lift' ? 0.7 : 0.55;
  const a = params.primaryAir;
  const airFactor =
    a >= 0.55 && a <= 0.8 ? 1 : a < 0.55 ? 1 - 0.25 * clamp((0.55 - a) / 0.25, 0, 1) : 1 - 0.1 * clamp((a - 0.8) / 0.3, 0, 1);
  const distanceFactor = 0.86 + 0.14 * Math.exp(-((params.potHeightMm - 28) ** 2) / (22 ** 2));
  const windFactor = clamp(1 - 0.045 * params.windSpeed, 0.72, 1);

  const outer = rings.find((r) => r.id === 'outer');
  const rImpOuter = outer ? params.burner.outer.radiusMm + outer.tiltOffsetMm : params.burner.outer.radiusMm;
  const sigmaOuter = outer ? clamp(6 + 0.32 * params.potHeightMm + 0.02 * outer.outerHeightMm, 7, 26) : 16;
  const coverageFactor = clamp((params.potRadiusMm - (rImpOuter + 1.6 * sigmaOuter)) / 30 + 0.55, 0.55, 1);

  const eta = clamp(0.63 * regimeFactor * airFactor * distanceFactor * windFactor * coverageFactor, 0.2, 0.7);
  return {
    base: 0.63,
    regimeFactor: Math.round(regimeFactor * 1000) / 1000,
    airFactor: Math.round(airFactor * 1000) / 1000,
    distanceFactor: Math.round(distanceFactor * 1000) / 1000,
    windFactor: Math.round(windFactor * 1000) / 1000,
    coverageFactor: Math.round(coverageFactor * 1000) / 1000,
    eta: Math.round(eta * 1000) / 1000,
  };
}

/** 主入口：参数 -> 完整确定性结果 */
export function evaluateParams(params: SimParams): SimulationResult {
  const outerEval = evaluateRing(params, params.burner.outer);
  const innerEval = evaluateRing(params, params.burner.inner);
  const rings = [outerEval.result, innerEval.result];

  // 综合工况：取安全优先级最高的环工况
  const priority: Record<Regime, number> = { blue: 0, yellow: 1, lift: 2, flashback: 3 };
  let regime: Regime = 'blue';
  for (const r of rings) {
    if (priority[r.regime] > priority[regime]) regime = r.regime;
  }
  const combined = Array.from(new Set(rings.map((r) => r.regime).filter((r) => r !== 'blue'))) as Regime[];

  const efficiency = evaluateEfficiency(params, rings, regime);
  const heat = evaluateHeat(params, rings, efficiency.eta);

  const totalGasFlowM3h = rings.reduce((s, r) => s + (r.enabled ? r.gasFlowM3h : 0), 0);
  const totalPowerKw = rings.reduce((s, r) => s + (r.enabled ? r.powerKw : 0), 0);

  // 代表火焰取外环（主火环）
  const main = outerEval.result.enabled ? outerEval.result : innerEval.result;

  // 判定依据文字（把参数 -> 指数 -> 结论的链路写明）
  const evidence = rings
    .filter((r) => r.enabled)
    .map((r) => {
      const bits: string[] = [`${r.label} v混=${r.mixVelocityMs}m/s`];
      if (r.flashRisk > RISK_TRIGGER)
        bits.push(`回火指数越限(临界${r.backVelocityMs})`);
      if (r.liftRisk > RISK_TRIGGER)
        bits.push(`离焰指数越限(临界${r.liftVelocityMs},含风扰)`);
      if (r.yellowRisk > 0.12) bits.push(`α=${params.primaryAir} 一次风不足`);
      return bits.join('，');
    })
    .join('；');

  const verdict =
    regime === 'blue'
      ? `参数组合落在稳定燃烧窗口：${evidence}。`
      : `判定【${regime === 'flashback' ? '回火' : regime === 'lift' ? '离焰' : '黄焰'}】：${evidence}。`;

  return {
    hash: stableHash(params),
    createdAt: 0,
    rings,
    regime,
    combined,
    verdict,
    totalGasFlowM3h: Math.round(totalGasFlowM3h * 1000) / 1000,
    totalPowerKw: Math.round(totalPowerKw * 100) / 100,
    heat,
    efficiency,
    flame: {
      outerHeightMm: main.outerHeightMm,
      innerHeightMm: main.innerHeightMm,
      yellowMix: main.yellowMix,
      flameTempC: main.flameTempC,
      bendXMm: main.bendXMm,
      bendZMm: main.bendZMm,
      liftGapMm: main.liftGapMm,
    },
    modelVersion: MODEL_VERSION,
  };
}

/** 确定性自检：同一参数计算两次，核心指纹必须一致 */
export function determinismCheck(params: SimParams): { ok: boolean; hashA: string; hashB: string } {
  const a = evaluateParams(params);
  const b = evaluateParams(params);
  const coreA = JSON.stringify({ r: a.rings, h: a.heat.q, e: a.efficiency, g: a.regime });
  const coreB = JSON.stringify({ r: b.rings, h: b.heat.q, e: b.efficiency, g: b.regime });
  return { ok: a.hash === b.hash && coreA === coreB, hashA: a.hash, hashB: b.hash };
}
