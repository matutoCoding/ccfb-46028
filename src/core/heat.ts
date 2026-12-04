// ============================================================
// 锅底受热模型：把各环火焰的热流投影到锅底平面，
// 生成热流密度网格 / 径向剖面 / 热效率估计。
// 纯函数、确定性、无随机数。
// ============================================================
import type {
  Burner,
  GasSource,
  HeatGrid,
  HeatResult,
  RadialProfile,
  RingResult,
  SimInput,
  FlameVisual,
} from './types';
import { clamp, rad, smoothstep } from './rng';

const GRID_N = 96;

/** 高斯环核在平面上的归一化系数（长度单位 mm，输出 kW/mm² 后再换算） */
function ringKernel(
  px: number,
  pz: number,
  cx: number,
  cz: number,
  ringRadius: number,
  sigma: number,
): number {
  const dx = px - cx;
  const dz = pz - cz;
  const rho = Math.hypot(dx, dz);
  const g = Math.exp(-((rho - ringRadius) ** 2) / (2 * sigma * sigma));
  // ∫ 环高斯 dA ≈ 2π·R·σ·√(2π)
  const norm = 2 * Math.PI * Math.max(ringRadius, 1) * sigma * Math.sqrt(2 * Math.PI);
  return g / norm; // 单位 1/mm²
}

export function computeHeat(
  input: SimInput,
  burner: Burner,
  gas: GasSource,
  ringResults: RingResult[],
  visual: FlameVisual,
  heatPower: number,
): HeatResult {
  const D = input.potDiameter;
  const half = D / 2;
  const N = GRID_N;
  const coords = new Float32Array(N);
  for (let i = 0; i < N; i++) coords[i] = -half + (D * i) / (N - 1);

  const flux = new Float32Array(N * N);
  const cell = D / (N - 1); // mm
  const cellAreaM2 = (cell / 1000) ** 2;

  const windX = visual.windVec[0];
  const windZ = visual.windVec[1];
  const windSpeed = input.windSpeed;

  // 焰根高度：离焰时焰根抬升 liftGap；回火时焰根回退 flashbackDepth（负值）
  const rootY = visual.liftGap - visual.flashbackDepth;

  // 各环在锅底高度处的位置与沉积权重
  const ringDep = ringResults.map((rr) => {
    const spec = burner.rings.find((r) => r.id === rr.ringId) ?? burner.rings[0];
    const H = rr.flameHeight;
    const g = input.potGap;
    // 焰尖世界高度 = 焰根 + 火焰长度；据此判断火焰是否够得到锅底
    const tipY = rootY + H;
    const impinge = smoothImpinge((tipY - g) / Math.max(H, 1));
    // 倾角使环半径在锅面处外扩/内收
    const tiltShift = g * Math.tan(rad(spec.tiltAngle));
    const rPot = Math.max(4, rr.radius + tiltShift);
    // 风在锅面高度造成的偏移（弯曲剖面 t^1.6），弯曲从焰根起算
    const tPot = clamp((g - rootY) / Math.max(H, 1), 0, 1);
    const driftAtPot = visual.tipDriftMm * Math.pow(tPot, 1.6);
    const cx = windX * driftAtPot;
    const cz = windZ * driftAtPot;
    const sigma = clamp(0.12 * g + 0.05 * rPot + spec.holeDiameter * 2.2, 8, 46);
    // 该环热功率按通流面积分配（与物理引擎一致）
    const ringPower = rr.heatPower;
    // 环核承载 90% 热量的空间分布，其余 10% 为整体高温燃气弥漫项（能量守恒）
    return { rr, spec, rPot, sigma, cx, cz, impinge, ringPower, tipY };
  });

  // 背景高温燃气弥漫项（整体对流），与环核共同构成总热功率
  const avgImp = ringDep.reduce((s, d) => s + d.impinge * d.ringPower, 0) / Math.max(heatPower, 1e-9);
  const bgSigma = half * 0.62;
  const bgNorm = 2 * Math.PI * bgSigma * bgSigma; // 二维高斯归一
  const bgPower = heatPower * 0.1 * avgImp;
  const RING_ENERGY_FRAC = 0.9;

  let sumFlux = 0;
  let sumFlux2 = 0;
  let count = 0;
  let maxFlux = 0;
  let sx = 0;
  let sz = 0;
  let sw = 0;
  let received = 0;

  for (let j = 0; j < N; j++) {
    const z = coords[j];
    for (let i = 0; i < N; i++) {
      const x = coords[i];
      const rho = Math.hypot(x, z);
      let q = 0; // kW/mm²
      for (const d of ringDep) {
        // 沉积功率 × 撞击系数 × 环核能量份额；核归一化后单位 kW/mm²
        q += d.ringPower * d.impinge * RING_ENERGY_FRAC * ringKernel(x, z, d.cx, d.cz, d.rPot, d.sigma);
      }
      // 背景弥漫热
      q += (bgPower / bgNorm) * Math.exp(-(rho * rho) / (2 * bgSigma * bgSigma));

      // 只在锅底圆盘内统计（圆盘外仍保留网格值供画图）
      const inDisk = rho <= half;
      const qKwM2 = q * 1e6; // kW/mm² -> kW/m²
      flux[j * N + i] = qKwM2;
      if (qKwM2 > maxFlux) maxFlux = qKwM2;
      if (inDisk) {
        sumFlux += qKwM2;
        sumFlux2 += qKwM2 * qKwM2;
        count++;
        received += q * (cell * cell); // kW/mm² * mm² = kW
        // 热流质心（热点偏移）
        const w = q;
        sx += x * w;
        sz += z * w;
        sw += w;
      }
    }
  }

  const meanFlux = count ? sumFlux / count : 0;
  const variance = count ? Math.max(0, sumFlux2 / count - meanFlux * meanFlux) : 0;
  const cv = meanFlux > 0 ? Math.sqrt(variance) / meanFlux : 0;
  const hotOffset = sw > 0 ? Math.hypot(sx / sw, sz / sw) : 0;

  // 径向剖面：周向平均 + 迎风/下风半侧平均
  const bins = 40;
  const rMax = half;
  const rArr: number[] = [];
  const meanArr: number[] = [];
  const upArr: number[] = [];
  const downArr: number[] = [];
  // 风来向 = 风向量反方向；定义 upwind 为 -windVec 一侧
  const ux = -windX;
  const uz = -windZ;
  for (let b = 0; b < bins; b++) {
    const r0 = (rMax * b) / bins;
    const r1 = (rMax * (b + 1)) / bins;
    const rc = (r0 + r1) / 2;
    let m = 0;
    let mu = 0;
    let md = 0;
    let cu = 0;
    let cd = 0;
    let cm = 0;
    // 在该环带内采样网格
    for (let j = 0; j < N; j += 2) {
      const z = coords[j];
      for (let i = 0; i < N; i += 2) {
        const x = coords[i];
        const rho = Math.hypot(x, z);
        if (rho < r0 || rho >= r1) continue;
        const q = flux[j * N + i];
        cm++;
        m += q;
        const align = (x * ux + z * uz) / Math.max(rho, 1e-6); // 与迎风方向对齐度
        if (align > 0.25) {
          mu += q;
          cu++;
        } else if (align < -0.25) {
          md += q;
          cd++;
        }
      }
    }
    rArr.push(rc);
    meanArr.push(cm ? m / cm : 0);
    upArr.push(cu ? mu / cu : 0);
    downArr.push(cd ? md / cd : 0);
  }

  const profile: RadialProfile = { r: rArr, mean: meanArr, upwind: upArr, downwind: downArr };

  // ---- 热效率估计（工程经验模型，与工况判定联动）----
  // 燃烧完全度：黄焰（析碳/不完全燃烧）、离焰（燃烧不完全且热量逸散）、回火（燃烧异常）折减
  const combustionEfficiency = clamp(
    1 - 0.34 * visual.yellowFactor - 0.2 * liftOf(visual) - 0.38 * flashOf(visual),
    0.35,
    1,
  );
  // 风把高温烟气吹离锅底
  const windLoss = clamp(windSpeed * 0.022, 0, 0.22);
  // 最佳锅高约为加权焰尖高度的 0.8（火焰恰好包裹锅底）
  const tipWeighted = ringDep.reduce((s, d) => s + d.tipY * d.ringPower, 0) / Math.max(heatPower, 1e-9);
  const gOpt = clamp(0.8 * tipWeighted, 30, 110);
  const gapFactor = clamp(1 - 0.42 * Math.abs(input.potGap - gOpt) / Math.max(gOpt, 1), 0.5, 1);
  // 到达锅底平面的热流中，约 68% 经对流/辐射进入锅体，其余散失到环境
  const transfer = 0.68;
  const arrivalRatio = clamp(received / Math.max(heatPower, 1e-9), 0, 1.15);
  const efficiency = clamp(
    arrivalRatio * transfer * combustionEfficiency * (1 - windLoss) * gapFactor,
    0.02,
    0.68,
  );

  const grade =
    efficiency >= 0.63 ? '一级能效' : efficiency >= 0.59 ? '二级能效' : efficiency >= 0.55 ? '三级能效（合格）' : '低于合格线';

  const grid: HeatGrid = { size: N, domainMm: D, flux, coords };

  return {
    grid,
    profile,
    potReceivedPower: received,
    efficiency,
    efficiencyGrade: grade,
    maxFlux,
    meanFlux,
    hotSpotOffset: hotOffset,
    uniformityCv: cv,
    ringDeposit: ringDep.map((d) => d.ringPower * d.impinge),
    combustionEfficiency,
  };
}

/** 撞击系数：火焰相对锅面位置的平滑函数 */
function smoothImpinge(x: number): number {
  // x = (H - g)/H；x>=0.25 充分撞击；x<=-0.15 基本够不到
  return smoothstep(-0.15, 0.25, x);
}

// 从 visual 无法直接拿 severity，用视觉因子反推（抬升/回退量是 severity 的单调映射）
function liftOf(v: FlameVisual): number {
  return clamp(v.liftGap / 28, 0, 1);
}
function flashOf(v: FlameVisual): number {
  return clamp(v.flashbackDepth / 18, 0, 1);
}

// 保留 gas 参数引用以便未来扩展（当前模型按热值/压力已在物理引擎使用）
export type { GasSource };
