// 标定/自检入口：被 scripts/calibrate.mjs 用 esbuild 打包后在 Node 运行
import { SEED_SCENARIOS, buildScenarioParams, defaultParams, BUILTIN_BURNERS, BUILTIN_GASES } from '../src/core/data';
import { evaluateParams, determinismCheck } from '../src/core/physics';
import type { Regime } from '../src/core/types';

const EXPECTED: Record<string, Regime> = {
  'a-ng-blue': 'blue',
  'a-ng-yellow': 'yellow',
  'a-ng-lift': 'lift',
  'a-ng-back': 'flashback',
  'a-lpg-blue': 'blue',
  'a-lpg-yellow-wind': 'yellow',
  'b-ng-blue': 'blue',
  'b-ng-wind': 'blue',
  'b-ng-lift': 'lift',
  'b-lpg-blue': 'blue',
  'b-lpg-back': 'flashback',
  'c-ng-blue': 'blue',
  'c-ng-yellow': 'yellow',
  'c-lpg-blue': 'blue',
  'c-lpg-lift-wind': 'lift',
};

function fmtRing(r: any): string {
  return [
    `${r.id} ${r.regime.padEnd(9)}`,
    `vMix=${String(r.mixVelocityMs).padStart(5)}`,
    `vBack=${String(r.backVelocityMs).padStart(5)}`,
    `vLift=${String(r.liftVelocityMs).padStart(5)}`,
    `F=${r.flashRisk.toFixed(2)}`,
    `L=${r.liftRisk.toFixed(2)}`,
    `Y=${r.yellowRisk.toFixed(2)}`,
    `Hout=${String(r.outerHeightMm).padStart(5)}`,
    `Hin=${String(r.innerHeightMm).padStart(4)}`,
    `yMix=${r.yellowMix.toFixed(2)}`,
    `P=${r.powerKw}kW`,
  ].join(' ');
}

let pass = 0;
let fail = 0;
console.log('================ 种子场景工况标定 ================');
for (const s of SEED_SCENARIOS) {
  const p = buildScenarioParams(s);
  const res = evaluateParams(p);
  const exp = EXPECTED[s.key];
  const ok = res.regime === exp;
  if (ok) pass++; else fail++;
  console.log(`\n[${ok ? 'PASS' : 'FAIL'}] ${s.key}  期望=${exp} 实际=${res.regime}  eta=${res.efficiency.eta}  P=${res.totalPowerKw}kW`);
  for (const r of res.rings) if (r.enabled) console.log('   ' + fmtRing(r));
  if (!ok) console.log('   verdict: ' + res.verdict);
}

console.log('\n================ 默认草稿 (A100+NG α=.62) ================');
const dp = defaultParams();
const dr = evaluateParams(dp);
console.log('regime =', dr.regime, ' hash =', dr.hash);
dr.rings.forEach((r) => console.log('  ' + fmtRing(r)));
const dc = determinismCheck(dp);
console.log('确定性自检:', dc);

console.log('\n================ α 扫描 (A100+NG 默认布置, 无风) ================');
for (let a = 0.25; a <= 1.0001; a += 0.05) {
  const p = defaultParams();
  p.primaryAir = Math.round(a * 100) / 100;
  const r = evaluateParams(p);
  const o = r.rings[0];
  console.log(`α=${p.primaryAir.toFixed(2)} => ${r.regime.padEnd(9)} Y=${o.yellowRisk.toFixed(2)} F=${o.flashRisk.toFixed(2)} L=${o.liftRisk.toFixed(2)} H=${o.outerHeightMm} yMix=${o.yellowMix.toFixed(2)}`);
}

console.log('\n================ 孔径扫描 (A100+NG α=.62, 孔数64) ================');
for (let d = 0.9; d <= 2.4001; d += 0.1) {
  const p = defaultParams();
  p.burner.outer.holeDiameterMm = Math.round(d * 10) / 10;
  const r = evaluateParams(p);
  const o = r.rings[0];
  console.log(`d=${p.burner.outer.holeDiameterMm.toFixed(1)} => ${r.regime.padEnd(9)} F=${o.flashRisk.toFixed(2)} L=${o.liftRisk.toFixed(2)} vMix=${o.mixVelocityMs}`);
}

console.log('\n================ 风速扫描 (A100+NG α=.62) ================');
for (let w = 0; w <= 6.0001; w += 0.5) {
  const p = defaultParams();
  p.windSpeed = w;
  const r = evaluateParams(p);
  const o = r.rings[0];
  console.log(`wind=${w.toFixed(1)} => ${r.regime.padEnd(9)} L=${o.liftRisk.toFixed(2)} bend=(${o.bendXMm},${o.bendZMm}) eta=${r.efficiency.eta}`);
}

console.log('\n================ 炉头×气源 功率概览 ================');
for (const b of BUILTIN_BURNERS) {
  for (const g of BUILTIN_GASES) {
    const p = defaultParams();
    p.burner = structuredClone(b);
    p.gas = structuredClone(g);
    p.primaryAir = g.kind === 'lpg' ? 0.58 : 0.62;
    const r = evaluateParams(p);
    console.log(`${b.model} + ${g.name}: P=${r.totalPowerKw}kW flow=${r.totalGasFlowM3h}m3/h regime=${r.regime}`);
  }
}

console.log(`\n================ 结果: ${pass} passed / ${fail} failed ================`);
if (fail > 0) process.exit(1);
