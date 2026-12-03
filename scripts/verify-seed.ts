// 种子参数工况校验脚本（node --experimental-strip-types 不可用时用 tsx 替代，此处用 vite-node 链路之外的简单逻辑）
// 直接内联与 physics.ts 相同的公式做快速验证
import { runSimulation } from '../src/core/physics';
import type { Burner, ExperimentInput, GasSource, PortLayout, PortRing } from '../src/types';
import { calcSpacing } from '../src/util';

const NG: GasSource = {
  id: 'gas-ng', name: '天然气 12T', code: '12T', calorificValue: 36, pressure: 2000,
  burningVelocity: 0.38, stoichAir: 9.6, createdAt: 1,
};
const LPG: GasSource = {
  id: 'gas-lpg', name: '液化石油气 20Y', code: '20Y', calorificValue: 95, pressure: 2800,
  burningVelocity: 0.43, stoichAir: 26.5, createdAt: 1,
};

function ring(id: string, name: string, radius: number, d: number, count: number, tiltDeg: number, share: number): PortRing {
  return {
    id, name, radius, portDiameter: d, portCount: count,
    spacing: calcSpacing(radius, count), tiltRad: (tiltDeg * Math.PI) / 180, heatShare: share,
  };
}

const B130: Burner = {
  id: 'b130', name: '130mm 双环大气式炉头', model: 'B-130D', heatInput: 4.2,
  innerNozzleDiameter: 0.95, outerNozzleDiameter: 1.35, createdAt: 1,
  rings: [
    ring('r-in', '内环', 28, 1.2, 60, 15, 0.32),
    ring('r-out', '外环', 52, 1.5, 96, 0, 0.68),
  ],
};
const B100: Burner = {
  id: 'b100', name: '100mm 紧凑型炉头', model: 'B-100C', heatInput: 3.0,
  innerNozzleDiameter: 0.8, outerNozzleDiameter: 1.15, createdAt: 1,
  rings: [
    ring('c-in', '内环', 20, 1.1, 48, 12, 0.3),
    ring('c-out', '外环', 40, 1.35, 80, 0, 0.7),
  ],
};
const B160: Burner = {
  id: 'b160', name: '160mm 三环大火力炉头', model: 'B-160T', heatInput: 5.2,
  innerNozzleDiameter: 1.05, outerNozzleDiameter: 1.5, createdAt: 1,
  rings: [
    ring('t-in', '内环', 24, 1.2, 54, 18, 0.22),
    ring('t-mid', '中环', 46, 1.4, 84, 8, 0.33),
    ring('t-out', '外环', 68, 1.6, 120, 0, 0.45),
  ],
};

function layoutOf(b: Burner, id: string, name: string, override?: Partial<Record<string, { d?: number; n?: number }>>): PortLayout {
  return {
    id, name, burnerId: b.id, updatedAt: 1,
    rings: b.rings.map((r) => {
      const o = override?.[r.id];
      const d = o?.d ?? r.portDiameter;
      const n = o?.n ?? r.portCount;
      return { ...r, portDiameter: d, portCount: n, spacing: calcSpacing(r.radius, n) };
    }),
  };
}

const cases: { name: string; input: ExperimentInput; burner: Burner; gas: GasSource; layout: PortLayout }[] = [
  { name: '1 正常蓝焰 NG/B130', burner: B130, gas: NG, layout: layoutOf(B130, 'l1', '标准布置'),
    input: { burnerId: 'b130', gasId: 'gas-ng', layoutId: 'l1', primaryAirRatio: 0.6, windSpeed: 0, windDirection: 0, potDistance: 26 } },
  { name: '2 黄焰 LPG/B130 λ=0.30', burner: B130, gas: LPG, layout: layoutOf(B130, 'l2', '标准布置'),
    input: { burnerId: 'b130', gasId: 'gas-lpg', layoutId: 'l2', primaryAirRatio: 0.3, windSpeed: 0, windDirection: 0, potDistance: 26 } },
  { name: '3 离焰 稀疏孔 LPG/B130', burner: B130, gas: LPG,
    layout: layoutOf(B130, 'l3', '稀疏孔试验布置', { 'r-in': { n: 32 }, 'r-out': { n: 52 } }),
    input: { burnerId: 'b130', gasId: 'gas-lpg', layoutId: 'l3', primaryAirRatio: 0.65, windSpeed: 0, windDirection: 0, potDistance: 26 } },
  { name: '4 回火 大孔低负荷 NG/B100', burner: B100, gas: NG,
    layout: layoutOf(B100, 'l4', '扩孔试验布置', { 'c-in': { d: 2.8 }, 'c-out': { d: 3.2 } }),
    input: { burnerId: 'b100', gasId: 'gas-ng', layoutId: 'l4', primaryAirRatio: 0.7, windSpeed: 0, windDirection: 0, potDistance: 22, heatInputOverride: 1.2 } },
  { name: '5 正常 大火力 NG/B160', burner: B160, gas: NG, layout: layoutOf(B160, 'l5', '标准布置'),
    input: { burnerId: 'b160', gasId: 'gas-ng', layoutId: 'l5', primaryAirRatio: 0.62, windSpeed: 0, windDirection: 0, potDistance: 30 } },
  { name: '6 风偏 NG/B130 2.5m/s', burner: B130, gas: NG, layout: layoutOf(B130, 'l6', '标准布置'),
    input: { burnerId: 'b130', gasId: 'gas-ng', layoutId: 'l6', primaryAirRatio: 0.6, windSpeed: 2.5, windDirection: 0.5, potDistance: 26 } },
];

for (const c of cases) {
  const r = runSimulation(c.input, c.burner, c.gas, c.layout);
  console.log(`\n${c.name} => 综合工况: ${r.condition}  效率: ${(r.efficiency * 100).toFixed(1)}%  峰值热流: ${r.peakFlux.toFixed(1)} kW/m²  指纹: ${r.fingerprint}`);
  for (const ring of r.rings) {
    console.log(`  ${ring.name}: v=${ring.exitVelocity.toFixed(2)} 回火限=${ring.flashbackLimit.toFixed(2)} 离焰限=${ring.liftoffLimit.toFixed(2)} H=${ring.flameHeight.toFixed(1)}mm YI=${ring.yellowIndex.toFixed(2)} => ${ring.condition}`);
  }
  const r2 = runSimulation(c.input, c.burner, c.gas, c.layout);
  console.log(`  复现检查: ${r2.fingerprint === r.fingerprint ? 'PASS' : 'FAIL'}`);
}
