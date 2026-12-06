/**
 * 种子数据工况校验: 12 组案例的命名工况必须与物理模型实际判定一致。
 * 可在无浏览器环境(CI)运行: 只依赖纯数据与物理模块。
 */
import { runSimulation } from '../src/sim/physics';
import { SEED_BURNERS, SEED_CASES, SEED_GASES, SEED_LAYOUTS, seedCaseToInput } from '../src/db/seed-data';

const bm = new Map(SEED_BURNERS.map((b) => [b.id, b]));
const gm = new Map(SEED_GASES.map((g) => [g.id, g]));
const lm = new Map(SEED_LAYOUTS.map((l) => [l.id, l]));

// 案例名 → 期望工况(命名即规格)
const EXPECT: Record<string, string> = {
  'EXP-01': 'blue', 'EXP-02': 'yellow', 'EXP-03': 'lift', 'EXP-04': 'flashback',
  'EXP-05': 'blue', 'EXP-06': 'yellow', 'EXP-07': 'blue', 'EXP-08': 'blue',
  'EXP-09': 'blue', 'EXP-10': 'blue', 'EXP-11': 'lift', 'EXP-12': 'lift',
};

let fails = 0;
for (const c of SEED_CASES) {
  const input = seedCaseToInput(c);
  const r = runSimulation(input, bm.get(c.burnerId)!, gm.get(c.gasId)!, lm.get(c.layoutId)!);
  const code = c.name.slice(0, 6);
  const expect = EXPECT[code] ?? '?';
  const ok = r.regime === expect;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.name.padEnd(26)} 期望=${expect.padEnd(9)} 实际=${r.regime.padEnd(9)} 孔速=${r.mixtureVelocity.toFixed(2)} 效率=${(r.heat.efficiency * 100).toFixed(0)}%`);
}
console.log(fails ? `\n❌ ${fails} 条种子数据工况与命名不符` : `\n✅ ${SEED_CASES.length} 条种子数据工况全部与命名一致`);
process.exit(fails ? 1 : 0);
