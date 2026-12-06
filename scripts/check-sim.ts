/**
 * 无浏览器复现性自检: node --experimental-strip-types scripts/check-sim.ts
 * 校验:
 *  1. 同一 SimInput 两次仿真结果完全一致(含体素场逐字节)
 *  2. 四种工况(蓝焰/黄焰/离焰/回火)都能由参数变化稳定触发
 *  3. 参数种子对输入敏感且确定
 */
import { runSimulation } from '../src/sim/physics';
import { generateVoxelField } from '../src/sim/voxel-field';
import { seedFromInput, stableStringify } from '../src/sim/rng';
import type { Burner, GasSource, PortLayout, SimInput, FlameRegime } from '../src/sim/types';

const burner: Burner = {
  id: 'b1', name: '测试炉头', innerDiameter: 46, innerBandWidth: 7,
  outerDiameter: 120, outerBandWidth: 9, capThickness: 6, note: '',
  createdAt: 0, updatedAt: 0,
};
const gasNG: GasSource = {
  id: 'g1', name: 'NG', kind: 'NG', calorificValue: 36, relativeDensity: 0.555,
  ratedPressure: 2000, stoichAir: 9.52, yellowTipAlpha: 0.55, note: '', createdAt: 0, updatedAt: 0,
};
const gasLPG: GasSource = {
  id: 'g2', name: 'LPG', kind: 'LPG', calorificValue: 95.5, relativeDensity: 1.55,
  ratedPressure: 2800, stoichAir: 24.6, yellowTipAlpha: 0.6, note: '', createdAt: 0, updatedAt: 0,
};
const layout: PortLayout = {
  id: 'l1', name: '测试布置', burnerId: 'b1',
  rings: [
    { id: 'ri', zone: 'inner', radius: 19.5, diameter: 1.6, pitch: 6.5, tilt: 8, countOverride: null },
    { id: 'ro', zone: 'outer', radius: 55.5, diameter: 1.8, pitch: 7.2, tilt: 12, countOverride: null },
  ],
  createdAt: 0, updatedAt: 0,
};

const baseInput = (over: Partial<SimInput>): SimInput => ({
  layoutId: 'l1', burnerId: 'b1', gasId: 'g1',
  primaryAlpha: 0.72, heatInput: 3.8, windSpeed: 0, windDirection: 0,
  potHeight: 26, potDiameter: 220,
  ...over,
});

let failures = 0;
const check = (name: string, cond: boolean, detail = ''): void => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failures++;
};

// 1. 复现性
const inp = baseInput({});
const r1 = runSimulation(inp, burner, gasNG, layout);
const r2 = runSimulation(structuredClone(inp), burner, gasNG, layout);
check('同输入两次仿真 JSON 一致', stableStringify(r1) === stableStringify(r2));
check('仿真种子与输入哈希一致', r1.field.seed === seedFromInput(inp), `seed=${r1.field.seed}`);

const f1 = generateVoxelField(r1, layout, burner);
const f2 = generateVoxelField(r2, layout, burner);
let voxelSame = f1.data.length === f2.data.length;
if (voxelSame) for (let i = 0; i < f1.data.length; i++) if (f1.data[i] !== f2.data[i]) { voxelSame = false; break; }
check('体素场逐字节一致', voxelSame, `${f1.data.length} bytes`);

// 微调参数 → 种子必须变化
const seedA = seedFromInput(baseInput({ primaryAlpha: 0.72 }));
const seedB = seedFromInput(baseInput({ primaryAlpha: 0.73 }));
check('参数微调改变种子', seedA !== seedB);

// 2. 四种工况均可触发
const regimeOf = (over: Partial<SimInput>, gas: GasSource = gasNG): FlameRegime =>
  runSimulation(baseInput(over), burner, gas, layout).regime;

const blue = regimeOf({ primaryAlpha: 0.72, heatInput: 3.8 });
const yellow = regimeOf({ primaryAlpha: 0.45, heatInput: 3.8 });
const lift = regimeOf({ primaryAlpha: 0.9, heatInput: 6.0 });
// 低负荷使孔速跌入回火临界(α 高于黄焰极限, 避免黄焰抢先触发)
const flashback = regimeOf({ primaryAlpha: 0.65, heatInput: 0.8 });

check('蓝焰可触发', blue === 'blue', blue);
check('黄焰可触发', yellow === 'yellow', yellow);
check('离焰可触发', lift === 'lift', lift);
check('回火可触发', flashback === 'flashback', flashback);

// 3. 物理量合理性
check('焰高为正且在合理区间(5~400mm)', r1.flameHeight > 5 && r1.flameHeight < 400, `${r1.flameHeight.toFixed(1)}mm`);
check('热效率在 0~62% 区间', r1.heat.efficiency > 0 && r1.heat.efficiency <= 0.62, `${(r1.heat.efficiency * 100).toFixed(1)}%`);
check('热流网格 48×48', r1.heat.flux.length === 48 * 48);
check('燃气流量为正', r1.gasFlow > 0);

// LPG 同布置结果应不同于 NG
const rLpg = runSimulation(baseInput({ gasId: 'g2' }), burner, gasLPG, layout);
check('不同气源产生不同结果', stableStringify(rLpg) !== stableStringify(r1));

console.log(`\n${failures === 0 ? '✅ 全部检查通过' : `❌ ${failures} 项失败`}`);
process.exit(failures === 0 ? 0 : 1);
