/**
 * 燃烧物理与工况判定 —— 纯函数模块。
 *
 * 模型定位: 家用大气式燃气灶的工程经验关联式(标定级演示模型),
 * 不做 CFD 求解; 但所有判定阈值集中在本文件常量区, 且同一输入
 * 必定得到同一输出(无随机量、无时钟读取)。
 *
 * 工况判定优先级: 回火 > 离焰 > 黄焰 > 蓝焰。
 */
import type {
  Burner,
  FlameRegime,
  GasSource,
  HeatMapResult,
  PortLayout,
  PortRing,
  RingResult,
  SimInput,
  SimResult,
} from './types';
import { clamp, lerp, rad, seedFromInput } from './rng';

/* ------------------------------------------------------------------ */
/* 模型常量(工程标定值, 集中管理便于与实测对照调整)                     */
/* ------------------------------------------------------------------ */

/** 火孔处混合气体温度 ℃(一次空气引射后近似常温) */
const PORT_TEMP_C = 35;
/** 标准大气压 Pa */
const P_ATM = 101325;
/** 天然气基准层流火焰传播速度 m/s(化学计量附近峰值) */
const SL_MAX_NG = 0.38;
/** 液化气基准层流火焰传播速度 m/s */
const SL_MAX_LPG = 0.43;
/** 人工煤气(预留) */
const SL_MAX_MG = 0.52;
/** 火焰速度峰值对应的一次空气系数(略富氧侧) */
const ALPHA_PEAK = 0.85;
/** 火焰速度曲线宽度 */
const ALPHA_WIDTH = 0.45;
/**
 * 回火临界孔速 = 层流火焰速度 × K_fb(d)。
 * 孔径越大、壁面熄火越弱, 临界速度越高(工程标定: d=1.3mm 约 2.5 倍, d=2.4mm 约 6 倍)。
 */
const FB_K_BASE = 2.5;
const FB_K_SLOPE = 3.2;
const FB_REF_D = 1.3;
/**
 * 离焰临界孔速 = 层流火焰速度 × K_lift(d) × 气源系数 × α系数。
 * 小孔稳焰性强(d=1.5mm 临界孔速约 10m/s), 大孔稳定性快速恶化。
 */
const LIFT_K_BASE = 28.6;
const LIFT_K_D_SLOPE = 14.9;
/** 参考孔径 mm */
const LIFT_REF_D = 1.5;
/** 气源稳焰性系数: LPG 重烃混合慢、抗离焰能力弱于 NG */
const LIFT_GAS_FACTOR: Record<GasSource['kind'], number> = { NG: 1.0, LPG: 0.75, MG: 0.9 };
/** 一次空气过高对离焰的附加放大(α=1 时的倍率) */
const LIFT_ALPHA_GAIN = 0.25;
/** 横风在火焰根部等效叠加的孔速系数(m/s 每 m/s 风速) */
const WIND_VELOCITY_GAIN = 1.0;
/**
 * 总传热系数(标定值): 高斯环带模型把全部输入功率按归一化分布到平面,
 * 本系数一次性计入烟气对流损失、辐射损失、锅外溢出与化学不完全燃烧,
 * 使标准工况效率落于大气式台式灶实测区间 50%~60%。
 */
const POT_CAPTURE_COEFF = 0.72;
/** 体素场分辨率 */
export const FIELD_RES = { x: 96, y: 128, z: 96 } as const;

/* ------------------------------------------------------------------ */
/* 火孔几何                                                            */
/* ------------------------------------------------------------------ */

/** 环带默认中径: 取炉头对应环带的几何中线 */
export function defaultRingRadius(burner: Burner, zone: 'inner' | 'outer'): number {
  return zone === 'inner'
    ? burner.innerDiameter / 2 - burner.innerBandWidth / 2
    : burner.outerDiameter / 2 - burner.outerBandWidth / 2;
}

/** 自动布孔数: 周长 ÷ 节距, 四舍五入且不少于 1 */
export function autoPortCount(ring: PortRing): number {
  if (ring.countOverride !== null && ring.countOverride > 0) return ring.countOverride;
  return Math.max(1, Math.round((2 * Math.PI * ring.radius) / ring.pitch));
}

export function singlePortArea(diameter: number): number {
  return (Math.PI * diameter * diameter) / 4;
}

/* ------------------------------------------------------------------ */
/* 燃烧计算                                                            */
/* ------------------------------------------------------------------ */

/** 由热负荷反推燃气标态流量 Nm³/s */
export function gasFlowOf(heatInputKW: number, gas: GasSource): number {
  // kW = kJ/s;  CV 单位 MJ/Nm³ = 1000 kJ/Nm³
  return heatInputKW / (gas.calorificValue * 1000);
}

/** 层流火焰传播速度 m/s, 随气源与一次空气系数变化 */
export function laminarFlameSpeed(gas: GasSource, alpha: number): number {
  const sMax = gas.kind === 'NG' ? SL_MAX_NG : gas.kind === 'LPG' ? SL_MAX_LPG : SL_MAX_MG;
  const shape = Math.exp(-(((alpha - ALPHA_PEAK) / ALPHA_WIDTH) ** 2));
  return sMax * shape;
}

/** 回火临界系数(随孔径增大) */
function flashbackK(diameter: number): number {
  return FB_K_BASE + FB_K_SLOPE * (diameter - FB_REF_D);
}

/** 离焰临界孔速 m/s */
function liftCriticalVelocity(gas: GasSource, ring: PortRing, alpha: number): number {
  const sL = laminarFlameSpeed(gas, alpha);
  const diameterFactor = LIFT_K_BASE - LIFT_K_D_SLOPE * (ring.diameter - LIFT_REF_D);
  const alphaFactor = 1 + LIFT_ALPHA_GAIN * clamp(alpha - 0.7, 0, 0.6) / 0.3;
  return sL * Math.max(8, diameterFactor) * LIFT_GAS_FACTOR[gas.kind] * alphaFactor;
}

/** 单环工况判定。effectiveVelocity 已计入横风在火焰根部的等效流速叠加 */
function judgeRing(
  ring: PortRing,
  effectiveVelocity: number,
  gas: GasSource,
  alpha: number,
): Pick<RingResult, 'regime' | 'margin' | 'flameSpeed'> {
  const sL = laminarFlameSpeed(gas, alpha);
  const vFlash = sL * flashbackK(ring.diameter);
  const vLift = liftCriticalVelocity(gas, ring, alpha);

  if (effectiveVelocity < vFlash) {
    return { regime: 'flashback', flameSpeed: sL, margin: (vFlash - effectiveVelocity) / vFlash };
  }
  if (effectiveVelocity > vLift) {
    return { regime: 'lift', flameSpeed: sL, margin: (effectiveVelocity - vLift) / vLift };
  }
  if (alpha < gas.yellowTipAlpha) {
    return { regime: 'yellow', flameSpeed: sL, margin: (gas.yellowTipAlpha - alpha) / gas.yellowTipAlpha };
  }
  // 蓝焰: margin 取距两端临界的最小相对安全余量
  const margin = Math.min((vLift - effectiveVelocity) / vLift, (effectiveVelocity - vFlash) / vFlash);
  return { regime: 'blue', flameSpeed: sL, margin };
}

/** 内焰锥高度 mm: 锥面法向速度匹配的几何关系 h = (d/2)·v/S_l */
export function innerConeHeight(diameterMM: number, jetVelocity: number, flameSpeed: number): number {
  return (diameterMM / 2) * (jetVelocity / Math.max(flameSpeed, 0.02));
}

/** 单环总焰高 mm: 内焰锥 + 外焰扩散段, 黄焰因碳粒燃烧明显拉长 */
function ringFlameHeight(
  ring: PortRing,
  jetVelocity: number,
  flameSpeed: number,
  sootIndex: number,
): number {
  const cone = innerConeHeight(ring.diameter, jetVelocity, flameSpeed);
  const outer = ring.diameter * (2.2 + 3.5 * sootIndex);
  return cone + outer;
}

/* ------------------------------------------------------------------ */
/* 主仿真入口                                                          */
/* ------------------------------------------------------------------ */

export function runSimulation(
  input: SimInput,
  burner: Burner,
  gas: GasSource,
  layout: PortLayout,
): SimResult {
  const reasons: string[] = [];
  const qGas = gasFlowOf(input.heatInput, gas);
  const qAir = qGas * input.primaryAlpha * gas.stoichAir;
  // 实际工况体积修正(压力/温度)
  const actualFactor = (P_ATM / (P_ATM + gas.ratedPressure)) * ((273.15 + PORT_TEMP_C) / 273.15);
  const qMixtureActual = (qGas + qAir) * actualFactor; // m³/s

  // 各环面积与流量分配(同压下按火孔总面积比例分配)
  const geom = layout.rings.map((ring) => {
    const count = autoPortCount(ring);
    const aPort = singlePortArea(ring.diameter);
    return { ring, count, aPort, totalArea: count * aPort };
  });
  const areaSum = geom.reduce((s, g) => s + g.totalArea, 0);

  const ringResults: RingResult[] = geom.map((g) => {
    const flowShare = g.totalArea / Math.max(areaSum, 1e-9);
    // mm² → m²
    const vJet = (qMixtureActual * flowShare) / (g.totalArea * 1e-6);
    // 横风在火焰根部等效叠加孔速, 使离焰边界随风速收窄
    const vEffective = vJet + input.windSpeed * WIND_VELOCITY_GAIN;
    const judged = judgeRing(g.ring, vEffective, gas, input.primaryAlpha);
    const soot = clamp((gas.yellowTipAlpha - input.primaryAlpha) / 0.35, 0, 1);
    const height = ringFlameHeight(g.ring, vJet, judged.flameSpeed, soot);
    return {
      ringId: g.ring.id,
      zone: g.ring.zone,
      portCount: g.count,
      portArea: g.aPort,
      totalArea: g.totalArea,
      jetVelocity: vJet,
      flameSpeed: judged.flameSpeed,
      flameHeight: height,
      regime: judged.regime,
      margin: judged.margin,
    };
  });

  // 整机工况: 按优先级取最恶劣环带
  const priority: Record<FlameRegime, number> = { flashback: 4, lift: 3, yellow: 2, blue: 1 };
  const worst = ringResults.reduce((a, b) => (priority[b.regime] > priority[a.regime] ? b : a));
  const regime = worst.regime;

  /* ---- 连续指数(供渲染与报告使用), 基于各环相对临界值的面积加权 ---- */
  const vMean = weightedMeanVelocity(ringResults) + input.windSpeed * WIND_VELOCITY_GAIN;
  const areaTotal = Math.max(ringResults.reduce((s, r) => s + r.totalArea, 0), 1e-9);
  const weighted = (fn: (ring: PortRing) => number): number =>
    ringResults.reduce((s, r) => {
      const ringDef = geom.find((g) => g.ring.id === r.ringId)!.ring;
      return s + fn(ringDef) * r.totalArea;
    }, 0) / areaTotal;
  const flashbackIndex = clamp(1 - vMean / weighted((ring) => laminarFlameSpeed(gas, input.primaryAlpha) * flashbackK(ring.diameter)), 0, 1);
  const liftIndex = clamp((vMean / weighted((ring) => liftCriticalVelocity(gas, ring, input.primaryAlpha)) - 0.8) / 0.25, 0, 1);
  const sootIndex = clamp((gas.yellowTipAlpha - input.primaryAlpha) / 0.35, 0, 1);

  const flameHeight = Math.max(...ringResults.map((r) => r.flameHeight));
  const innerCone = Math.max(
    ...ringResults.map((r) => innerConeHeight(
      geom.find((g) => g.ring.id === r.ringId)!.ring.diameter,
      r.jetVelocity,
      r.flameSpeed,
    )),
  );

  /* ---- 火焰颜色: 蓝焰基底向黄焰碳光色插值, 回火带橙红 ---- */
  const blue: [number, number, number] = [0.3, 0.66, 1.0];
  const yellow: [number, number, number] = [1.0, 0.74, 0.28];
  const flameColor: [number, number, number] = [
    lerp(blue[0], yellow[0], sootIndex),
    lerp(blue[1], yellow[1], sootIndex),
    lerp(blue[2], yellow[2], sootIndex),
  ];

  /* ---- 判定依据文本 ---- */
  reasons.push(`整机火孔总数 ${ringResults.reduce((s, r) => s + r.portCount, 0)} 孔, 总面积 ${areaSum.toFixed(1)} mm²`);
  reasons.push(`加权孔速 ${weightedMeanVelocity(ringResults).toFixed(2)} m/s, 层流火焰速度 ${laminarFlameSpeed(gas, input.primaryAlpha).toFixed(2)} m/s${input.windSpeed > 0 ? `, 横风等效叠加 ${(input.windSpeed * WIND_VELOCITY_GAIN).toFixed(2)} m/s` : ''}`);
  for (const r of ringResults) {
    const ringName = r.zone === 'inner' ? '内环' : '外环';
    const ringDef = geom.find((g) => g.ring.id === r.ringId)!.ring;
    const vFlash = r.flameSpeed * flashbackK(ringDef.diameter);
    const vLift = liftCriticalVelocity(gas, ringDef, input.primaryAlpha);
    reasons.push(`${ringName}: ${r.portCount} 孔 Ø${ringDef.diameter}mm, 孔速 ${r.jetVelocity.toFixed(2)} m/s, 回火临界 ${vFlash.toFixed(2)} / 离焰临界 ${vLift.toFixed(2)} → ${labelOf(r.regime)}`);
  }
  if (regime === 'yellow') {
    reasons.push(`一次空气系数 α=${input.primaryAlpha.toFixed(2)} 低于黄焰极限 ${gas.yellowTipAlpha}, 碳氢化合物裂解析碳发光`);
  }
  if (regime === 'lift') {
    reasons.push(input.windSpeed > 0 ? '孔速(含横风叠加)超过离焰临界速度, 火焰根部被推离火孔' : '孔速超过离焰临界速度, 火焰根部被推离火孔, 继续升高将脱火熄灭');
  }
  if (regime === 'flashback') {
    reasons.push('孔速低于火焰传播安全临界, 火焰逆流进入火孔内部燃烧, 存在回火风险');
  }

  const heat = computeHeatMap(input, layout, ringResults, regime);

  return {
    regime,
    rings: ringResults,
    flameHeight,
    flameColor,
    innerConeHeight: innerCone,
    sootIndex,
    liftIndex,
    flashbackIndex,
    gasFlow: qGas,
    primaryAirFlow: qAir,
    mixtureVelocity: weightedMeanVelocity(ringResults),
    heat,
    field: {
      resX: FIELD_RES.x,
      resY: FIELD_RES.y,
      resZ: FIELD_RES.z,
      sizeMM: fieldSizeMM(burner, flameHeight),
      seed: seedFromInput(input),
    },
    reasons,
  };
}

function labelOf(r: FlameRegime): string {
  return r === 'blue' ? '蓝焰' : r === 'yellow' ? '黄焰' : r === 'lift' ? '离焰' : '回火';
}

function weightedMeanVelocity(rings: RingResult[]): number {
  const area = rings.reduce((s, r) => s + r.totalArea, 0);
  return rings.reduce((s, r) => s + r.jetVelocity * r.totalArea, 0) / Math.max(area, 1e-9);
}

/** 体素场物理尺寸: 径向覆盖外环外径, 高度覆盖焰高并留出风偏空间 */
function fieldSizeMM(burner: Burner, flameHeight: number): [number, number, number] {
  const radial = burner.outerDiameter * 1.35;
  const height = Math.max(flameHeight * 1.35, burner.outerDiameter * 1.2);
  return [radial, height, radial];
}

/* ------------------------------------------------------------------ */
/* 锅底热流分布                                                        */
/* ------------------------------------------------------------------ */

function computeHeatMap(
  input: SimInput,
  layout: PortLayout,
  rings: RingResult[],
  regime: FlameRegime,
): HeatMapResult {
  const grid = 48;
  const diameterMM = input.potDiameter;
  const flux = new Array<number>(grid * grid).fill(0);

  // 风导致火焰冲击中心整体平移
  const windShift = input.windSpeed * input.potHeight * 0.35;
  const shiftX = windShift * Math.cos(rad(input.windDirection));
  const shiftZ = windShift * Math.sin(rad(input.windDirection));

  const cell = diameterMM / grid;
  const halfPot = diameterMM / 2;

  for (const r of rings) {
    const ringDef = layout.rings.find((x) => x.id === r.ringId)!;
    // 火焰向外倾斜, 在锅底高度的冲击半径
    const tiltRad = rad(ringDef.tilt);
    const rImp = ringDef.radius + input.potHeight * Math.sin(tiltRad);
    // 高斯宽度随高度扩散
    const sigma = 7 + input.potHeight * 0.09;
    // 该环承担功率 kW(按面积比例)
    const areaTotal = rings.reduce((s, x) => s + x.totalArea, 0);
    const pRing = input.heatInput * (r.totalArea / Math.max(areaTotal, 1e-9));
    // 高度匹配因子: 锅底位于外焰冲击区(约 0.85 倍焰高)时最强, 两侧平缓衰减
    const heightMatch = Math.exp(-(((input.potHeight - r.flameHeight * 0.85) / (r.flameHeight * 0.9 + 8)) ** 2));
    //
    // 量纲与归一化(环带高斯, rI≫σ 时):
    //   q(r) = P·h·C / (2π·rI·√(2π)·σ) · exp(-(r-rI)²/(2σ²))
    //   在全平面积分 ≈ P·h·C, 即功率守恒; 单位 kW/mm²。
    //   乘以 1e6 换算为 kW/m²。
    const normKWPerMM2 =
      (pRing * heightMatch * POT_CAPTURE_COEFF) /
      (2 * Math.PI * Math.max(rImp, 1) * Math.sqrt(2 * Math.PI) * sigma);

    for (let iz = 0; iz < grid; iz++) {
      for (let ix = 0; ix < grid; ix++) {
        const x = (ix + 0.5) * cell - halfPot - shiftX;
        const z = (iz + 0.5) * cell - halfPot - shiftZ;
        const dist = Math.hypot(x, z);
        const f = normKWPerMM2 * 1e6 * Math.exp(-((dist - rImp) ** 2) / (2 * sigma * sigma));
        flux[iz * grid + ix] += f;
      }
    }
  }

  // 工况劣化: 离焰/回火使燃烧不稳、热流下降; 黄焰换热略增但化学不完全燃烧损失计入效率折减
  let regimeFactor = 1;
  if (regime === 'lift') regimeFactor = 0.72;
  if (regime === 'flashback') regimeFactor = 0.55;
  if (regime === 'yellow') regimeFactor = 0.85;
  for (let i = 0; i < flux.length; i++) flux[i] *= regimeFactor;

  // 仅统计锅底圆盘内的有效受热
  let sum = 0;
  let peak = 0;
  let cellsInDisk = 0;
  for (let iz = 0; iz < grid; iz++) {
    for (let ix = 0; ix < grid; ix++) {
      const x = (ix + 0.5) * cell - halfPot;
      const z = (iz + 0.5) * cell - halfPot;
      if (Math.hypot(x, z) <= halfPot) {
        const v = flux[iz * grid + ix];
        sum += v;
        peak = Math.max(peak, v);
        cellsInDisk++;
      } else {
        flux[iz * grid + ix] = 0;
      }
    }
  }
  const cellAreaM2 = (cell / 1000) ** 2;
  const absorbedKW = sum * cellAreaM2;
  const meanFlux = cellsInDisk ? sum / cellsInDisk : 0;
  // 效率由高斯积分 + POT_CAPTURE_COEFF 自然落在大气式台式灶 50%~60% 典型区间
  const efficiency = clamp(absorbedKW / Math.max(input.heatInput, 1e-9), 0, 1);

  return {
    grid,
    diameterMM,
    flux,
    meanFlux,
    peakFlux: peak,
    efficiency,
    absorbedKW,
  };
}
