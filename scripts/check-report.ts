import { buildReport } from '../src/pages/report';
import { SEED_BURNERS, SEED_GASES } from '../src/seed';
import { simulate } from '../src/physics';
const b = SEED_BURNERS[0], g = SEED_GASES[0];
const params = {
  burnerId: b.id, gasId: g.id,
  layout: { burnerId: b.id, rings: b.rings.map(r=>({...r})) },
  primaryAirRatio: 0.65, supplyPressure: g.pressure, windSpeed: 0, windDirection: 0,
  potHeight: 28, potDiameter: 220, seed: 7,
};
const result = simulate(b, g, params);
const rec = { id:'exp-t1', name:'测试组', createdAt: Date.now(), params, result, tags:[result.regime] } as any;
const html = buildReport([rec]);
const checks = {
  hasDoctype: html.startsWith('<!doctype html>'),
  hasTitle: html.includes('对比报告'),
  hasRegime: html.includes('正常蓝焰'),
  hasTable: html.includes('<table'),
  hasFingerprint: html.includes('参数指纹'),
  hasEfficiency: html.includes('%'),
  length: html.length,
};
console.log(JSON.stringify(checks, null, 2));
if (!checks.hasDoctype || !checks.hasTitle || !checks.hasTable) process.exit(1);
console.log('REPORT OK');
