// 物理模型校准 / 工况覆盖矩阵脚本（不参与前端构建）
// 运行：npm run calib  （esbuild 打包后用 node 执行）
import { DEFAULT_BURNERS, DEFAULT_GASES, DEFAULT_PARAMS, SCENARIOS, cloneBurner, cloneGas } from '../src/core/constants';
import { evaluate } from '../src/core/physics';
import type { BurnerSpec, GasSpec, ProjectParams } from '../src/core/types';

function line(s: string) {
  console.log(s);
}

const failures: string[] = [];

function applyGasDefaults(b: BurnerSpec, g: GasSpec) {
  // 直接使用气源推荐喷嘴（气体页“应用推荐喷嘴”行为）
  b.outer.nozzleDiameter = g.recommendedNozzle.outer;
  b.inner.nozzleDiameter = g.recommendedNozzle.inner;
}

/** 种子矩阵用法：以 B1+NG 出厂喷嘴为基准，按气源推荐比例缩放，保留各炉头火力等级 */
function applyGasNozzleScale(b: BurnerSpec, g: GasSpec) {
  const ref = DEFAULT_BURNERS[0];
  const kOut = g.recommendedNozzle.outer / ref.outer.nozzleDiameter;
  const kIn = g.recommendedNozzle.inner / ref.inner.nozzleDiameter;
  b.outer.nozzleDiameter = Math.round(b.outer.nozzleDiameter * kOut * 100) / 100;
  b.inner.nozzleDiameter = Math.round(b.inner.nozzleDiameter * kIn * 100) / 100;
}

function show(tag: string, b: BurnerSpec, g: GasSpec, p: ProjectParams) {
  const r = evaluate({ params: p, burner: b, gas: g });
  const o = r.rings.outer;
  const i = r.rings.inner;
  line(
    `[${tag}] => 主工况=${r.regime.padEnd(10)} flags=[${r.flags.join(',') || 'blue'}] ` +
      `P=${r.totalPowerKW.toFixed(2)}kW η=${(r.heat.efficiency * 100).toFixed(1)}% ` +
      `H外=${o.flameHeight.toFixed(0)} H内=${o.innerHeight.toFixed(0)} 间隙=${o.liftGap.toFixed(0)} ` +
      `v外=${o.exitVelocity.toFixed(2)} s=${o.flameSpeed.toFixed(3)} F=${o.flashIndex.toFixed(2)} L=${o.liftIndex.toFixed(2)} Y=${o.yellowIndex.toFixed(2)} ` +
      `孔数外=${o.holeCount} 面积=${o.portAreaMM2.toFixed(0)}mm² ` +
      `| 内环 F=${i.flashIndex.toFixed(2)} L=${i.liftIndex.toFixed(2)} Y=${i.yellowIndex.toFixed(2)} regime=${i.regime}`,
  );
  return r;
}

line('================ 基线矩阵：3 炉头 × 2 气源（推荐喷嘴 + 默认 α） ================');
for (const b0 of DEFAULT_BURNERS) {
  for (const g0 of DEFAULT_GASES) {
    const b = cloneBurner(b0);
    const g = cloneGas(g0);
    applyGasNozzleScale(b, g);
    const p: ProjectParams = { ...DEFAULT_PARAMS, burnerId: b.id, gasId: g.id, alpha: g.defaultAlpha };
    const r = show(`基线 ${b.short}+${g.name} α=${p.alpha} 喷嘴外=${b.outer.nozzleDiameter}`, b, g, p);
    if (r.regime !== 'blue') {
      line(`  !! 基线应为蓝焰，实际 ${r.regime}`);
      failures.push(`baseline ${b.id}+${g.id} => ${r.regime}`);
    }
  }
}

line('');
line('================ 场景矩阵：一键工况预设（在 B1+NG 与 B2+LPG 上验证） ================');
for (const scen of SCENARIOS) {
  for (const [bid, gid] of [
    ['b-classic', 'ng'],
    ['b-power', 'lpg'],
    ['b-wide', 'ng'],
  ] as const) {
    const b0 = DEFAULT_BURNERS.find((x) => x.id === bid)!;
    const g0 = DEFAULT_GASES.find((x) => x.id === gid)!;
    const b = cloneBurner(b0);
    const g = cloneGas(g0);
    applyGasDefaults(b, g);
    const p: ProjectParams = { ...DEFAULT_PARAMS, burnerId: b.id, gasId: g.id, alpha: g.defaultAlpha };
    scen.apply(b, g, p);
    const r = show(`场景 ${scen.name} @${b.short}+${g.name}`, b, g, p);
    if (scen.target !== 'wind' && r.regime !== scen.target) {
      failures.push(`${scen.id}@${bid}+${gid}: 期望 ${scen.target}，实际 ${r.regime} flags=[${r.flags.join(',')}]`);
    }
    if (scen.target === 'wind' && p.windSpeed < 3) {
      failures.push(`wind 场景风速未设置`);
    }
  }
}

line('');
line('================ 单调性抽查：α 扫描（B1+NG，默认布置） ================');
{
  const b = cloneBurner(DEFAULT_BURNERS[0]);
  const g = cloneGas(DEFAULT_GASES[0]);
  applyGasDefaults(b, g);
  for (const a of [0.3, 0.4, 0.46, 0.5, 0.55, 0.66, 0.8, 0.95, 1.1]) {
    const p: ProjectParams = { ...DEFAULT_PARAMS, alpha: a };
    const r = evaluate({ params: p, burner: b, gas: g });
    line(`α=${a.toFixed(2)} -> ${r.regime.padEnd(10)} Y=${r.rings.outer.yellowIndex.toFixed(2)} F=${r.rings.outer.flashIndex.toFixed(2)} L=${r.rings.outer.liftIndex.toFixed(2)} H=${r.rings.outer.flameHeight.toFixed(0)}`);
  }
}

line('');
line('================ 确定性抽查：同参数评估两次指纹一致 ================');
{
  const b = cloneBurner(DEFAULT_BURNERS[1]);
  const g = cloneGas(DEFAULT_GASES[1]);
  applyGasDefaults(b, g);
  const p: ProjectParams = { ...DEFAULT_PARAMS, gasId: 'lpg', alpha: 0.78, windSpeed: 4 };
  const r1 = evaluate({ params: p, burner: b, gas: g });
  const r2 = evaluate({ params: p, burner: b, gas: g });
  line(`fp1=${r1.fingerprint} fp2=${r2.fingerprint} equal=${r1.fingerprint === r2.fingerprint} heatEq=${r1.heat.values.join(',') === r2.heat.values.join(',')}`);
  if (r1.fingerprint !== r2.fingerprint) failures.push('指纹不确定');
}

line('');
if (failures.length) {
  line('❌ 校准未通过：');
  failures.forEach((f) => line('  - ' + f));
  process.exit(1);
} else {
  line('✅ 校准通过：6 组基线全部蓝焰，所有工况场景命中目标。');
}
