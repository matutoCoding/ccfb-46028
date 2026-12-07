/** 参数扫描：寻找四工况可分的阈值与预置组合 */
import { simulate, ringPortCount } from '../src/physics';
import { SEED_BURNERS, SEED_GASES } from '../src/seed';

const b = SEED_BURNERS[0];
const g = SEED_GASES[0];

const mk = (alpha: number, scale: number, pressure = g.pressure) => ({
  burnerId: b.id,
  gasId: g.id,
  layout: { burnerId: b.id, rings: b.rings.map((r) => ({ ...r, portDiameter: r.portDiameter * scale })) },
  primaryAirRatio: alpha,
  supplyPressure: pressure,
  windSpeed: 0,
  windDirection: 0,
  potHeight: 28,
  potDiameter: 220,
  seed: 7,
});

console.log('== α 扫描（原孔径）==');
for (const alpha of [0.3, 0.4, 0.5, 0.65, 0.8, 1.0, 1.2, 1.5]) {
  const r = simulate(b, g, mk(alpha, 1));
  console.log(`α=${alpha} regime=${r.regime.padEnd(11)} v/Sl=${r.rings[0].velocityRatio.toFixed(2)} Y=${r.metrics.yellowIndex.toFixed(2)}`);
}

console.log('\n== 孔径扫描（α=0.65）==');
for (const scale of [0.5, 0.65, 0.8, 1, 1.3, 1.6, 2.0, 2.5, 3.0]) {
  const r = simulate(b, g, mk(0.65, scale));
  console.log(`scale=${scale} regime=${r.regime.padEnd(11)} v/Sl=${r.rings[0].velocityRatio.toFixed(2)} F=${r.metrics.flashbackIndex.toFixed(2)} L=${r.metrics.liftIndex.toFixed(2)}`);
}

console.log('\n== 组合扫描 ==');
for (const [alpha, scale] of [[0.35, 1.3], [0.4, 1.5], [0.5, 1.8], [1.1, 2.5], [1.2, 3], [0.9, 0.55], [1.0, 0.5]]) {
  const r = simulate(b, g, mk(alpha, scale));
  console.log(`α=${alpha} s=${scale} -> ${r.regime.padEnd(11)} v/Sl=${r.rings[0].velocityRatio.toFixed(2)} Y=${r.metrics.yellowIndex.toFixed(2)} F=${r.metrics.flashbackIndex.toFixed(2)}`);
}

console.log('\n== 压力扫描（提压可制造离焰，不动孔径）==');
for (const p of [2000, 3000, 4500, 6000, 8000]) {
  const r = simulate(b, g, mk(0.7, 1, p));
  console.log(`P=${p} regime=${r.regime.padEnd(11)} v/Sl=${r.rings[0].velocityRatio.toFixed(2)} load=${r.actualLoad.toFixed(2)}`);
}

console.log('\n炉头孔数/面积:', b.rings.map((r) => `${ringPortCount(r)}孔/${(ringPortCount(r) * Math.PI * r.portDiameter ** 2 / 4).toFixed(0)}mm²`).join(' '));
