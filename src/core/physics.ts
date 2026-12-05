// ============================================================
// 燃气灶燃烧物理模型（纯函数、确定性）
// 输入：完整工况快照（参数 + 炉头 + 气源）
// 输出：逐环燃烧/流动/火焰参数、工况判定、锅底热流场
//
// 设计原则：
//  1. 相同输入 => 逐字节相同输出（无随机、无时钟、无 DOM）
//  2. 工况判定是参数的显式函数，阈值与推导量全部在 checks 中可见
//  3. 四个工况（蓝焰/黄焰/离焰/回火）都能由参数越界触发
// ============================================================
import { computeAllRings, type RingGeometry } from './layout';
import { fingerprintOf } from './fingerprint';
import { MODEL, REGIME_META } from './constants';
import type {
  BurnerSpec,
  CheckItem,
  FlamePalette,
  GasSpec,
  HeatField,
  ProjectParams,
  Regime,
  RingResult,
  SimResult,
} from './types';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix3 = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

// ---------- 调色板（线性 RGB 0..1，渲染器直接使用） ----------
const PAL_BLUE = {
  core: [0.66, 0.9, 1.0] as [number, number, number],
  inner: [0.3, 0.62, 1.0] as [number, number, number],
  outer: [0.09, 0.33, 0.95] as [number, number, number],
  tip: [0.16, 0.5, 1.0] as [number, number, number],
  glow: [0.14, 0.4, 1.0] as [number, number, number],
};
const PAL_YELLOW = {
  core: [1.0, 0.97, 0.82] as [number, number, number],
  inner: [1.0, 0.82, 0.42] as [number, number, number],
  outer: [1.0, 0.57, 0.09] as [number, number, number],
  tip: [0.95, 0.35, 0.02] as [number, number, number],
  glow: [1.0, 0.5, 0.1] as [number, number, number],
};
const PAL_LIFT = {
  core: [0.82, 0.93, 1.0] as [number, number, number],
  inner: [0.55, 0.78, 1.0] as [number, number, number],
  outer: [0.34, 0.6, 1.0] as [number, number, number],
  tip: [0.5, 0.75, 1.0] as [number, number, number],
  glow: [0.4, 0.66, 1.0] as [number, number, number],
};
const PAL_FLASH = {
  core: [0.78, 0.86, 1.0] as [number, number, number],
  inner: [0.48, 0.56, 1.0] as [number, number, number],
  outer: [0.36, 0.26, 0.85] as [number, number, number],
  tip: [0.85, 0.36, 0.42] as [number, number, number],
  glow: [0.72, 0.26, 0.36] as [number, number, number],
};

export interface EvalInput {
  params: ProjectParams;
  burner: BurnerSpec;
  gas: GasSpec;
}

/** 单环完整计算 */
function evaluateRing(
  ring: 'outer' | 'inner',
  burner: BurnerSpec,
  gas: GasSpec,
  p: ProjectParams,
  geom: RingGeometry,
): RingResult {
  const layout = geom.layout;
  const alpha = p.alpha;

  // --- 1. 喷嘴孔口流量（不可压缩孔口方程 + 流量系数） ---
  const aNoz = Math.PI * (layout.nozzleDiameter / 2000) ** 2; // m²
  const vNozIdeal = Math.sqrt((2 * gas.pressure) / Math.max(0.01, gas.density)); // m/s
  const gasFlow = MODEL.nozzleCd * aNoz * vNozIdeal; // m³/s
  const gasFlowMH = gasFlow * 3600;
  const powerKW = gasFlow * gas.calorific * 1000; // kW

  // --- 2. 一次空气引射与火孔出口混合气流速 ---
  const qAir1 = alpha * gas.stoichAir * gasFlow;
  const qMix = gasFlow + qAir1;
  const aPort = geom.totalArea * 1e-6; // mm² -> m²
  const exitVelocity = qMix / Math.max(1e-9, aPort); // m/s

  // --- 3. 一次混合气的火焰传播速度（当量比高斯曲线，富燃侧略陡） ---
  const phi = clamp(1 / alpha, 0.35, 2.5);
  const dPhi = phi - 1.06;
  const sigma = dPhi > 0 ? MODEL.flameSigma * 1.15 : MODEL.flameSigma; // 富燃侧衰减更快
  const flameSpeed = gas.flameSpeed0 * Math.exp(-(dPhi * dPhi) / (2 * sigma * sigma));

  // 火孔淬熄修正：孔径越小，火焰越难窜入孔内
  const quenchFactor = clamp((layout.holeDiameter - 0.6 * gas.quenchDiameter) / (1.2 * gas.quenchDiameter), 0, 1);
  const flameSpeedEff = flameSpeed * (0.25 + 0.75 * quenchFactor);

  // 锚定速度基准：火孔边缘边界层 + 二次空气锚定，不随极富燃崩到 0
  const anchorFactor = clamp(0.55 + 0.45 * Math.min(alpha / 0.9, 1), 0.55, 1);
  const anchorSpeed = gas.flameSpeed0 * anchorFactor;

  // --- 4. 三个工况指数（显式阈值） ---
  // 黄焰指数：在临界 α 附近平滑过渡，α 低于临界 0.1 左右达到满黄
  const yellowIndex = clamp((gas.yellowLambda + 0.04 - alpha) / MODEL.yellowBand, 0, 1);
  const flashIndex = (flameSpeedEff * MODEL.kFlash) / Math.max(0.05, exitVelocity); // >=1 回火
  const liftIndex = exitVelocity / Math.max(0.05, anchorSpeed * MODEL.kLift); // >=1 离焰
  const yellowFlag = alpha < gas.yellowLambda;
  const flashFlag = flashIndex >= 1;
  const liftFlag = liftIndex >= 1;

  // 单环主工况（安全优先级：回火 > 离焰 > 黄焰 > 蓝焰）
  let regime: Regime = 'blue';
  const reasons: string[] = [];
  if (flashFlag) {
    regime = 'flashback';
    reasons.push(
      `回火指数 ${flashIndex.toFixed(2)}≥1：火孔出口速度 ${exitVelocity.toFixed(2)} m/s 低于有效火焰速度阈值 ${(
        flameSpeedEff * MODEL.kFlash
      ).toFixed(2)} m/s`,
    );
  } else if (liftFlag) {
    regime = 'lift';
    reasons.push(
      `离焰指数 ${liftIndex.toFixed(2)}≥1：出口速度 ${exitVelocity.toFixed(2)} m/s 超过锚定上限 ${(
        anchorSpeed * MODEL.kLift
      ).toFixed(2)} m/s`,
    );
  } else if (yellowFlag) {
    regime = 'yellow';
    reasons.push(`一次空气系数 α=${alpha.toFixed(2)} 低于${gas.name}黄焰临界值 ${gas.yellowLambda.toFixed(2)}`);
  } else {
    reasons.push(
      `α=${alpha.toFixed(2)}≥${gas.yellowLambda.toFixed(2)}，回火指数 ${flashIndex.toFixed(2)}、离焰指数 ${liftIndex.toFixed(
        2,
      )} 均在稳定区间`,
    );
  }

  // --- 5. 火焰高度 / 内焰锥 / 抬升间隙 ---
  const hPower = 40 * Math.pow(Math.max(0.2, powerKW / 1.6), 0.42);
  const hYellow = 1 + 0.38 * yellowIndex; // 黄焰扩散拉长
  const hAlpha = 1 + 0.1 * clamp(alpha - 0.6, -0.3, 0.4);
  const hLift = liftFlag ? 1 + 0.12 * clamp(liftIndex, 1, 2.5) : 1;
  const hFlash = flashFlag ? 0.32 : 1; // 回火时外部火焰收缩到火孔附近
  const flameHeight = clamp(hPower * hYellow * hAlpha * hLift * hFlash, 10, 150);

  const coneSpeed = Math.max(flameSpeed, 0.1);
  const innerHeight = clamp(
    (layout.holeDiameter / 2000) * (exitVelocity / coneSpeed) * 1000 * (1 - 0.45 * yellowIndex) * (flashFlag ? 0.4 : 1),
    3,
    42,
  );
  const liftGap = clamp((liftIndex - 0.6) * 14, 0, 26);

  // --- 6. 风偏（动量比经验式）+ 火孔倾角外倾 ---
  const deflectDeg = clamp(
    (Math.atan((MODEL.windDeflectK * p.windSpeed) / Math.max(0.2, exitVelocity)) * 180) / Math.PI,
    0,
    72,
  );
  const deflectRad = (deflectDeg * Math.PI) / 180;
  const bendLen = flameHeight * Math.sin(deflectRad) * 0.9;
  const windA = (p.windAngle * Math.PI) / 180;
  const bendX = bendLen * Math.cos(windA);
  const bendZ = bendLen * Math.sin(windA);

  // 锅底平面上的冲击环半径（倾角外移）与风偏移
  const tiltRad = (layout.tilt * Math.PI) / 180;
  const impingementRadius = geom.radius + Math.tan(tiltRad) * p.potHeight;
  const bendAtPot = bendLen * Math.pow(clamp(p.potHeight / flameHeight, 0, 1), 1.4);
  // 注意：风偏移写入 RingResult 的 bend 字段是焰尖位移；热场单独按锅高比例取
  void bendAtPot;

  // --- 7. 颜色参数 ---
  const yt = yellowIndex;
  const lt = clamp((liftIndex - 0.5) / 0.5, 0, 1) * (liftFlag ? 0.55 : 0);
  const ft = flashFlag ? 0.6 : 0;
  const pick = (key: keyof typeof PAL_BLUE): [number, number, number] => {
    let c = mix3(PAL_BLUE[key], PAL_YELLOW[key], yt);
    c = mix3(c, PAL_LIFT[key], lt);
    c = mix3(c, PAL_FLASH[key], ft);
    return c;
  };
  const palette: FlamePalette = {
    core: pick('core'),
    inner: pick('inner'),
    outer: pick('outer'),
    tip: pick('tip'),
    glow: pick('glow'),
    yellowMix: yt,
    flashMix: ft,
    liftMix: lt,
  };

  const intensity = clamp(0.72 + 0.22 * (powerKW / 2) + 0.08 * (geom.count / 80), 0.55, 1.5);

  // --- 8. 燃烧完全度与锅底捕获率（供热场/效率） ---
  let completeness = MODEL.completenessBlue - 0.22 * yellowIndex - (liftFlag ? 0.05 : 0);
  if (flashFlag) completeness = Math.min(completeness, 0.55);
  completeness = clamp(completeness, 0.4, 0.99);

  const reach = smoothstep(0.55 * p.potHeight, 1.05 * p.potHeight, flameHeight);
  const tiltOut = clamp((impingementRadius - p.potRadius + 18) / 36, 0, 0.55);
  const windLoss = clamp(p.windSpeed / 10, 0, 1) * 0.3;
  const liftLoss = liftFlag ? 0.12 * clamp(liftIndex, 0, 2) : 0;
  let capture = MODEL.captureBase * reach * (1 - tiltOut) * (1 - windLoss) * (1 - liftLoss);
  if (flashFlag) capture *= 0.35;
  capture = clamp(capture, 0.05, 0.92);

  return {
    ring,
    ringName: ring === 'outer' ? '外环' : '内环',
    radius: geom.radius,
    holeCount: geom.count,
    portAreaMM2: geom.totalArea,
    holeAreaMM2: geom.holeArea,
    gasFlow,
    gasFlowMH,
    powerKW,
    exitVelocity,
    flameSpeed,
    stabilityRatio: exitVelocity / Math.max(0.05, flameSpeed),
    flashIndex,
    liftIndex,
    yellowIndex,
    regime,
    reasons,
    flameHeight,
    innerHeight,
    liftGap,
    bendX,
    bendZ,
    deflectDeg,
    impingementRadius,
    palette,
    intensity,
    completeness,
    capture,
    potPowerKW: powerKW * completeness * capture,
  };
}

/** 锅底热流场：逐环解析环带核 + 孔向纹理 + 风不对称，数值归一化到吸收功率 */
function buildHeatField(p: ProjectParams, outer: RingResult, inner: RingResult): HeatField {
  const N = MODEL.heatGrid;
  const extent = p.potRadius; // mm，坐标 [-potRadius, potRadius]
  const cell = (2 * extent) / N;
  const values = new Float32Array(N * N);
  const cellAreaM2 = (cell / 1000) ** 2;
  const windA = (p.windAngle * Math.PI) / 180;
  const wdx = Math.cos(windA);
  const wdz = Math.sin(windA);

  const rings: Array<{ r: RingResult; geomCount: number }> = [
    { r: outer, geomCount: outer.holeCount },
    { r: inner, geomCount: inner.holeCount },
  ];

  for (const { r, geomCount } of rings) {
    // 风在锅平面的平移量
    const bendLen = Math.hypot(r.bendX, r.bendZ);
    const bendAtPot = bendLen * Math.pow(clamp(p.potHeight / Math.max(1, r.flameHeight), 0, 1), 1.4);
    const swx = wdx * bendAtPot;
    const swz = wdz * bendAtPot;
    const sigma = clamp(7 + r.flameHeight * 0.16 + (r.ring === 'outer' ? 3 : 1.5), 8, 26);
    const qDep = r.potPowerKW * 1000; // W，该环到达锅底的功率
    const raw = new Float32Array(N * N);
    let rawIntegral = 0;

    for (let j = 0; j < N; j++) {
      const z = -extent + (j + 0.5) * cell;
      for (let i = 0; i < N; i++) {
        const x = -extent + (i + 0.5) * cell;
        const dx = x - swx;
        const dz = z - swz;
        const rad = Math.hypot(dx, dz);
        const th = Math.atan2(dz, dx);
        const band = Math.exp(-((rad - r.impingementRadius) ** 2) / (2 * sigma * sigma));
        // 火孔环向纹理（离散孔）+ 风致下风侧增强
        const angTex = 1 + 0.16 * Math.cos(geomCount * th + (r.ring === 'inner' ? 0.7 : 0)) * (0.3 + 0.7 * band);
        const windAsym = 1 + clamp(p.windSpeed / 8, 0, 1) * 0.32 * Math.cos(th - windA);
        const v = band * angTex * windAsym;
        raw[j * N + i] = v;
        rawIntegral += v * cellAreaM2;
      }
    }
    const scale = qDep / Math.max(1e-9, rawIntegral);
    for (let k = 0; k < values.length; k++) values[k] += raw[k] * scale;
  }

  // 锅外区域置零（锅底圆以外不受热）
  let sumQ = 0;
  let inside = 0;
  let max = 0;
  for (let j = 0; j < N; j++) {
    const z = -extent + (j + 0.5) * cell;
    for (let i = 0; i < N; i++) {
      const x = -extent + (i + 0.5) * cell;
      const k = j * N + i;
      if (Math.hypot(x, z) > p.potRadius) {
        values[k] = 0;
      } else {
        sumQ += values[k] * cellAreaM2;
        inside++;
        if (values[k] > max) max = values[k];
      }
    }
  }

  // 径向平均剖面（48 档）
  const BINS = 48;
  const binSum = new Float64Array(BINS);
  const binCnt = new Uint32Array(BINS);
  for (let j = 0; j < N; j++) {
    const z = -extent + (j + 0.5) * cell;
    for (let i = 0; i < N; i++) {
      const x = -extent + (i + 0.5) * cell;
      const rad = Math.hypot(x, z);
      if (rad > p.potRadius) continue;
      const b = Math.min(BINS - 1, Math.floor((rad / p.potRadius) * BINS));
      binSum[b] += values[j * N + i];
      binCnt[b]++;
    }
  }
  const radial = [];
  for (let b = 0; b < BINS; b++) {
    radial.push({ r: ((b + 0.5) / BINS) * p.potRadius, q: binCnt[b] ? binSum[b] / binCnt[b] : 0 });
  }

  const absorbedKW = sumQ / 1000;
  const totalInputKW = outer.powerKW + inner.powerKW;
  const efficiency = clamp(absorbedKW / Math.max(0.001, totalInputKW), 0, 1);
  const avg = inside ? sumQ / (inside * cellAreaM2) : 0;

  return {
    grid: N,
    extent,
    values,
    max,
    avg,
    absorbedKW,
    efficiency,
    completeness: (outer.completeness * outer.powerKW + inner.completeness * inner.powerKW) / totalInputKW,
    capture: (outer.capture * outer.powerKW + inner.capture * inner.powerKW) / totalInputKW,
    radial,
    maxWcm2: max / 1e4,
  };
}

/** 主入口：评估一个完整工况 */
export function evaluate(input: EvalInput): SimResult {
  const { params: p, burner, gas } = input;
  const geoms = computeAllRings(burner);
  const outer = evaluateRing('outer', burner, gas, p, geoms.outer);
  const inner = evaluateRing('inner', burner, gas, p, geoms.inner);
  const heat = buildHeatField(p, outer, inner);

  // 综合工况标志（各探测器独立，可同时成立）
  const flags: Regime[] = [];
  if (outer.regime === 'flashback' || inner.regime === 'flashback') flags.push('flashback');
  if (outer.regime === 'lift' || inner.regime === 'lift') flags.push('lift');
  if (p.alpha < gas.yellowLambda) flags.push('yellow');
  const regime: Regime = flags.includes('flashback')
    ? 'flashback'
    : flags.includes('lift')
      ? 'lift'
      : flags.includes('yellow')
        ? 'yellow'
        : 'blue';

  const totalPowerKW = outer.powerKW + inner.powerKW;
  const totalGasFlowMH = outer.gasFlowMH + inner.gasFlowMH;
  const yMax = Math.max(outer.yellowIndex, inner.yellowIndex);
  const coMgPerMJ = Math.round(
    90 + 2400 * Math.pow(yMax, 1.6) + (flags.includes('lift') ? 350 : 0) + (flags.includes('flashback') ? 1400 : 0),
  );
  const coPpm = Math.round(coMgPerMJ * 0.55);

  // --- 显式检查项（工况判定与参数一致性的审计面板） ---
  const checks: CheckItem[] = [
    {
      key: 'alpha',
      label: '一次空气系数 α',
      pass: p.alpha >= gas.yellowLambda,
      critical: true,
      detail: `α=${p.alpha.toFixed(2)}；${gas.name}黄焰临界 α≥${gas.yellowLambda.toFixed(2)}`,
    },
    {
      key: 'flash',
      label: '回火裕度（外环）',
      pass: outer.flashIndex < 1,
      critical: true,
      detail: `回火指数=${outer.flashIndex.toFixed(2)}（<1 安全，≥1 回火）；v出口=${outer.exitVelocity.toFixed(2)} m/s，有效火焰速度=${(
        outer.flameSpeed *
        (0.25 + 0.75 * clamp((burner.outer.holeDiameter - 0.6 * gas.quenchDiameter) / (1.2 * gas.quenchDiameter), 0, 1))
      ).toFixed(2)} m/s`,
    },
    {
      key: 'lift',
      label: '离焰裕度（外环）',
      pass: outer.liftIndex < 1,
      critical: true,
      detail: `离焰指数=${outer.liftIndex.toFixed(2)}（<1 安全，≥1 离焰）；稳定比 v/S=${outer.stabilityRatio.toFixed(1)}`,
    },
    {
      key: 'port',
      label: '火孔 / 淬熄直径',
      pass: burner.outer.holeDiameter <= gas.quenchDiameter * 1.8,
      detail: `外环孔径 ${burner.outer.holeDiameter.toFixed(2)} mm；${gas.name}淬熄直径 ≈${gas.quenchDiameter.toFixed(1)} mm`,
    },
    {
      key: 'pressure',
      label: '供气压力偏离额定',
      pass: true, // 下方按气源标准额定值重算
      detail: `当前 ${gas.pressure.toFixed(0)} Pa`,
    },
    {
      key: 'reach',
      label: '火焰到达锅底',
      pass: outer.flameHeight >= 0.55 * p.potHeight,
      detail: `外焰高 ${outer.flameHeight.toFixed(0)} mm；锅架高 ${p.potHeight} mm`,
    },
    {
      key: 'wind',
      label: '环境风',
      pass: p.windSpeed < 3,
      detail: `风速 ${p.windSpeed.toFixed(1)} m/s，风向 ${p.windAngle.toFixed(0)}°${p.windSpeed >= 3 ? '（明显偏焰/热场迁移）' : ''}`,
    },
  ];
  // 压力检查：与该气源标准额定值比较（场景会改写 gas.pressure）
  const ratedP = gas.id === 'ng' ? 2000 : 2800;
  checks[4].pass = Math.abs(gas.pressure - ratedP) / ratedP <= 0.3;
  checks[4].detail = `当前 ${gas.pressure.toFixed(0)} Pa；${gas.category} 额定 ${ratedP} Pa（偏离 ${(((gas.pressure - ratedP) / ratedP) * 100).toFixed(
    0,
  )}%）`;

  const meta = REGIME_META[regime];
  const verdictReasons: string[] = [
    `${gas.name}（${gas.category}，热值 ${gas.calorific} MJ/m³，压力 ${gas.pressure} Pa）驱动 ${burner.name}`,
    `总热功率 ${totalPowerKW.toFixed(2)} kW，燃气流量 ${totalGasFlowMH.toFixed(2)} m³/h`,
    ...(flags.length === 0
      ? [`内外环均处于稳定燃烧区间：${meta.label}`]
      : flags.map((f) => REGIME_META[f].desc.split('，')[0])),
    `估算锅底热效率 ${(heat.efficiency * 100).toFixed(1)}%，峰值热流 ${heat.maxWcm2.toFixed(1)} W/cm²`,
  ];

  return {
    fingerprint: fingerprintOf({ p, burner, gas }),
    rings: { outer, inner },
    regime,
    flags,
    verdict: meta.label,
    verdictReasons,
    checks,
    totalPowerKW,
    totalGasFlowMH,
    coMgPerMJ,
    coPpm,
    heat,
    stableBlue: regime === 'blue',
  };
}

/** 复现校验：同一输入评估两次，输出规范化后必须完全一致 */
export function reproducibilityCheck(input: EvalInput): { ok: boolean; fp1: string; fp2: string; ms: number } {
  const t0 = (globalThis as { performance?: { now: () => number } }).performance?.now?.() ?? Date.now();
  const a = evaluate(input);
  const b = evaluate(input);
  const t1 = (globalThis as { performance?: { now: () => number } }).performance?.now?.() ?? Date.now();
  return {
    ok: a.fingerprint === b.fingerprint && JSON.stringify(a) === JSON.stringify(b),
    fp1: a.fingerprint,
    fp2: b.fingerprint,
    ms: t1 - t0,
  };
}
