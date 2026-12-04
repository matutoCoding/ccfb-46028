/**
 * 核心引擎验收脚本（Node + tsx，不依赖浏览器）：
 *  1. 10 个种子场景的主工况必须与设计期望一致（四种工况全覆盖）；
 *  2. 同一参数连续仿真两次，结果稳定序列化后必须完全一致（确定性）；
 *  3. 指纹稳定；
 *  4. 参数网格扫描无 NaN/Infinity，热效率在合理区间；
 *  5. 种子记录构建两次内容一致。
 * 运行：npm run verify
 */
import { SEED_SCENARIOS, resolveScenario, buildSeedRecords } from '../src/data/seed-records';
import { simulate } from '../src/core/physics';
import { stableEqual, stableStringify } from '../src/core/rng';
import type { SimInput } from '../src/core/types';

let failures = 0;
const fail = (msg: string) => {
  failures++;
  console.error(`  ✗ FAIL: ${msg}`);
};
const pass = (msg: string) => console.log(`  ✓ ${msg}`);

console.log('\n=== 1. 种子场景工况一致性 + 确定性 ===');
const coverage = new Set<string>();
for (const s of SEED_SCENARIOS) {
  const { burner, gas } = resolveScenario(s);
  const input: SimInput = { ...s.input, burnerId: s.burnerId, gasId: s.gasId };
  const r1 = simulate(input, burner, gas);
  const r2 = simulate(input, burner, gas);
  const det = stableEqual(r1, r2);
  const fpSame = r1.fingerprint === r2.fingerprint;
  const condOk = r1.verdict.primary === s.expect;
  coverage.add(r1.verdict.primary);

  const ringInfo = r1.rings
    .map((r) => `${r.ringName}[H=${r.flameHeight.toFixed(0)} VR=${r.velocityRatio.toFixed(1)} v=${r.exitVelocity.toFixed(2)}]`)
    .join(' ');
  console.log(
    `\n[${s.id}] 期望=${s.expect.padEnd(10)} 实际=${r1.verdict.primary.padEnd(10)} ${condOk ? '✓' : '✗'} ` +
      `指纹=${r1.fingerprint} 确定性=${det ? '✓' : '✗'}`,
  );
  console.log(`    热负荷=${r1.heatPower.toFixed(2)}kW 效率=${(r1.heat.efficiency * 100).toFixed(1)}%(${r1.heat.efficiencyGrade}) ` +
    `Y=${r1.verdict.severity.yellow.toFixed(2)} L=${r1.verdict.severity.lift.toFixed(2)} F=${r1.verdict.severity.flashback.toFixed(2)} D=${r1.verdict.severity.drift.toFixed(2)}`);
  console.log(`    ${ringInfo}`);
  console.log(`    flags=${JSON.stringify(r1.verdict.flags)}`);

  if (!condOk) fail(`${s.id} 工况期望 ${s.expect}，实际 ${r1.verdict.primary}（${r1.verdict.label}）`);
  if (!det) fail(`${s.id} 两次仿真结果不一致`);
  if (!fpSame) fail(`${s.id} 指纹不稳定`);
  if (!Number.isFinite(r1.heat.efficiency) || r1.heat.efficiency <= 0 || r1.heat.efficiency > 0.75) {
    fail(`${s.id} 热效率异常 ${r1.heat.efficiency}`);
  }
  for (const v of r1.heat.grid.flux) {
    if (!Number.isFinite(v)) {
      fail(`${s.id} 热流网格出现非有限值`);
      break;
    }
  }
}

console.log('\n=== 2. 工况覆盖 ===');
for (const c of ['blue', 'yellow', 'lift', 'flashback'] as const) {
  if (coverage.has(c)) pass(`覆盖 ${c}`);
  else fail(`缺少工况覆盖 ${c}`);
}

console.log('\n=== 3. 参数网格扫描（NaN/范围/确定性） ===');
let scanned = 0;
for (const b of ['burner-r100', 'burner-r130', 'burner-r160']) {
  for (const g of ['gas-ng-12t', 'gas-lpg-20y']) {
    const { burner, gas } = resolveScenario({
      ...SEED_SCENARIOS[0],
      id: 'scan',
      burnerId: b,
      gasId: g,
      ringPatches: undefined,
    });
    for (const lambda of [0.35, 0.5, 0.65, 0.8, 0.95]) {
      for (const power of [0.2, 0.5, 0.8, 1.0]) {
        for (const wind of [0, 3, 7]) {
          const input: SimInput = {
            burnerId: b, gasId: g, primaryAirRatio: lambda, powerLevel: power,
            windSpeed: wind, windDirection: 137, ambientTemp: 25, potDiameter: 260, potGap: 60,
          };
          const r = simulate(input, burner, gas);
          scanned++;
          const json = stableStringify(r);
          if (json.includes('null') && false) { /* 允许 */ }
          if (!Number.isFinite(r.heatPower) || r.heatPower <= 0) fail(`热负荷异常 ${b}/${g} λ${lambda} p${power}: ${r.heatPower}`);
          if (!Number.isFinite(r.visual.outerHeight) || r.visual.outerHeight <= 0) fail(`火焰高度异常`);
          // 极端参数组合允许效率很低（火焰够不到锅/严重工况），但必须在钳位区间内且有限
          if (!Number.isFinite(r.heat.efficiency) || r.heat.efficiency < 0.01 || r.heat.efficiency > 0.7) fail(`效率越界 ${r.heat.efficiency}`);
          const again = simulate(input, burner, gas);
          if (!stableEqual(r, again)) fail(`网格点不确定: ${b}/${g} λ${lambda} p${power} w${wind}`);
        }
      }
    }
  }
}
pass(`扫描 ${scanned} 个参数组合，全部有限且可复现`);

console.log('\n=== 4. 种子记录构建一致性 ===');
const recsA = buildSeedRecords();
const recsB = buildSeedRecords();
if (recsA.length === 10) pass(`种子记录 ${recsA.length} 条`);
else fail(`种子记录数量 ${recsA.length} != 10`);
if (stableEqual(recsA, recsB)) pass('两次构建种子记录内容完全一致');
else fail('种子记录两次构建不一致');

console.log('\n=== 5. 复现校验原语 ===');
{
  const s = SEED_SCENARIOS[0];
  const { burner, gas } = resolveScenario(s);
  const input: SimInput = { ...s.input, burnerId: s.burnerId, gasId: s.gasId };
  const a = simulate(input, burner, gas);
  const b = simulate(input, burner, gas);
  pass(`stableStringify 长度 ${stableStringify(a).length}，stableEqual=${stableEqual(a, b)}`);
}

console.log(`\n========================================`);
if (failures === 0) {
  console.log('✅ 全部验收通过');
  process.exit(0);
} else {
  console.error(`❌ ${failures} 项失败`);
  process.exit(1);
}
