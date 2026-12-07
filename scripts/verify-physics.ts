/** Node 侧物理验证（不依赖浏览器/DOM） */
import { simulate, reproducibilityCheck } from '../src/physics.ts';
import { SEED_BURNERS, SEED_GASES } from '../src/seed.ts';

const gas = SEED_GASES[0];
let failures = 0;
for (const burner of SEED_BURNERS) {
  const params = {
    burnerId: burner.id,
    gasId: gas.id,
    layout: { burnerId: burner.id, rings: burner.rings.map((r) => ({ ...r })) },
    primaryAirRatio: 0.65,
    supplyPressure: gas.pressure,
    windSpeed: 0,
    windDirection: 0,
    potHeight: 28,
    potDiameter: 220,
    seed: 7,
  };
  const r = simulate(burner, gas, params);
  const check = reproducibilityCheck(burner, gas, params, 4);
  console.log(
    `${burner.name}: regime=${r.regime} load=${r.actualLoad.toFixed(2)}kW ` +
      `v=[${r.rings.map((x) => x.exitVelocity.toFixed(3)).join(',')}] Sl=${r.rings[0]?.laminarSpeed.toFixed(3)} ` +
      `ratio=[${r.rings.map((x) => x.velocityRatio.toFixed(2)).join(',')}] ` +
      `flame=${r.flameHeight.toFixed(1)}mm eff=${(r.thermalEfficiency * 100).toFixed(1)}%`,
  );
  if (!check.passed) {
    failures++;
    console.log(`  !! 复现失败: ${check.mismatchField}`);
  }
}

// 四工况预置
const b = SEED_BURNERS[0];
const mk = (alpha: number, scale: number) => ({
  burnerId: b.id,
  gasId: gas.id,
  layout: { burnerId: b.id, rings: b.rings.map((r) => ({ ...r, portDiameter: r.portDiameter * scale })) },
  primaryAirRatio: alpha,
  supplyPressure: gas.pressure,
  windSpeed: 0,
  windDirection: 0,
  potHeight: 28,
  potDiameter: 220,
  seed: 7,
});
console.log('\n--- 四工况预置（天然气 + 标准炉头）---');
const cases: [string, number, number, string][] = [
  ['正常蓝焰', 0.7, 1, 'normal-blue'],
  ['黄焰', 0.35, 1.3, 'yellow'],
  ['离焰', 1.0, 0.55, 'lift'],
  ['回火', 0.85, 3.2, 'flashback'],
];
const got = new Set<string>();
for (const [name, alpha, scale, expect] of cases) {
  const r = simulate(b, gas, mk(alpha, scale));
  got.add(r.regime);
  const ok = r.regime === expect ? 'OK ' : 'XX ';
  if (r.regime !== expect) failures++;
  console.log(
    `${ok}[${name}] got=${r.regime} expect=${expect} v/Sl=${r.rings[0].velocityRatio.toFixed(2)} ` +
      `指数 L/F/Y=${r.metrics.liftIndex.toFixed(2)}/${r.metrics.flashbackIndex.toFixed(2)}/${r.metrics.yellowIndex.toFixed(2)}`,
  );
}

// 液化气高黄焰倾向校验
const lpg = SEED_GASES[1];
const lpgR = simulate(SEED_BURNERS[0], lpg, { ...mk(0.45, 1.2), gasId: lpg.id, supplyPressure: lpg.pressure });
console.log(`\n液化气 α=0.45 大孔: regime=${lpgR.regime}（黄焰倾向测试，期望 yellow）`);
if (lpgR.regime !== 'yellow') failures++;

// 风偏单调性
const calm = simulate(b, gas, { ...mk(0.7, 1), windSpeed: 0 });
const windy = simulate(b, gas, { ...mk(0.7, 1), windSpeed: 2.5 });
console.log(`风偏: 无风=${calm.flameTilt.toFixed(1)}mm 2.5m/s=${windy.flameTilt.toFixed(1)}mm`);
if (!(windy.flameTilt > calm.flameTilt)) failures++;

console.log(`\n${failures === 0 ? 'ALL PASS' : failures + ' FAILURE(S)'}`);
process.exit(failures === 0 ? 0 : 1);
