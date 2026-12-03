// 真实物理结果 -> Dawn GPU 渲染（每帧独立子进程，规避原生绑定间歇段错误）
// 输出五种工况 PNG，并验证：同参数两次独立渲染的 PNG 逐字节一致
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { runSimulation } from '../src/core/physics';
import { seedData } from '../src/seed';
import type { ExperimentInput, PortLayout, SimulationResult } from '../src/types';

const COND_CODE = { normal: 0, yellow: 1, liftoff: 2, flashback: 3 } as const;

function buildSimUniform(result: SimulationResult, layout: PortLayout, input: ExperimentInput): number[] {
  const data = new ArrayBuffer(160);
  const u32 = new Uint32Array(data);
  const f32 = new Float32Array(data);
  u32[0] = result.rings.length;
  u32[1] = COND_CODE[result.condition];
  u32[2] = result.renderSeed;
  u32[3] = 0;
  f32[4] = result.tiltTan;
  f32[5] = Math.cos(input.windDirection);
  f32[6] = Math.sin(input.windDirection);
  f32[7] = result.yellowIndex;
  result.rings.forEach((ring, i) => {
    const base = 8 + i * 4;
    const lr = layout.rings.find((x) => x.id === ring.ringId);
    const tilt = lr?.tiltRad ?? 0;
    f32[base] = ring.radius;
    f32[base + 1] = ring.flameHeight;
    f32[base + 2] = ring.liftoffGap;
    f32[base + 3] = ring.portDiameter;
    const ex = 24 + i * 4;
    f32[ex] = Math.cos(tilt);
    f32[ex + 1] = Math.sin(tilt);
    f32[ex + 2] = ring.portCount;
    f32[ex + 3] = COND_CODE[ring.condition];
  });
  return Array.from(new Float32Array(data));
}

// 与 camera.ts 默认参数一致
function buildCamUniform(): number[] {
  const yaw = 0.7, pitch = 0.52, dist = 185;
  const eye = {
    x: dist * Math.cos(pitch) * Math.sin(yaw),
    y: 36 + dist * Math.sin(pitch),
    z: dist * Math.cos(pitch) * Math.cos(yaw),
  };
  const cam = new Float32Array(12);
  cam.set([eye.x, eye.y, eye.z, 0], 0);
  cam.set([0, 36, 0, 0], 4);
  cam.set([1, Math.tan(Math.PI / 8), 0.5, 0], 8);
  return Array.from(cam);
}

function renderFrame(payload: Record<string, unknown>): { ok: boolean; out: string } {
  const r = spawnSync(process.execPath, ['scripts/gpu-frame-worker.mjs', '0'], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 60000,
  });
  if (r.status !== 0) return { ok: false, out: `${r.stderr} ${r.stdout}` };
  try {
    const parsed = JSON.parse(r.stdout.trim().split('\n').pop()!);
    return { ok: parsed.ok === true, out: r.stdout };
  } catch {
    return { ok: false, out: r.stdout };
  }
}

const seed = seedData();
const byId = {
  burner: new Map(seed.burners.map((b) => [b.id, b])),
  gas: new Map(seed.gases.map((g) => [g.id, g])),
  layout: new Map(seed.layouts.map((l) => [l.id, l])),
};
const cam = buildCamUniform();

const scenarios = [
  { file: '01-normal', recIndex: 0 },
  { file: '02-yellow', recIndex: 1 },
  { file: '03-liftoff', recIndex: 2 },
  { file: '04-flashback', recIndex: 3 },
  { file: '05-wind', recIndex: 5 },
];

let failures = 0;
const firstPng = new Map<string, Buffer>();

for (const sc of scenarios) {
  const rec = seed.records[sc.recIndex];
  const { input } = rec;
  const burner = byId.burner.get(input.burnerId)!;
  const gas = byId.gas.get(input.gasId)!;
  const layout = byId.layout.get(input.layoutId)!;
  const result = runSimulation(input, burner, gas, layout);
  const payload = {
    file: sc.file,
    condition: result.condition,
    sim: buildSimUniform(result, layout, input),
    cam,
  };
  const rendered = renderFrame(payload);
  if (!rendered.ok) {
    console.error(`✗ ${sc.file} 渲染失败: ${rendered.out}`);
    failures++;
    continue;
  }
  const pngPath = `scripts/out/${sc.file}-${result.condition}.png`;
  firstPng.set(sc.file, readFileSync(pngPath));
  console.log(`✓ ${sc.file}: 工况=${result.condition} 指纹=${result.fingerprint} ${rendered.out.trim()}`);
}

// 确定性：同一工况在全新进程里再渲一次，PNG 逐字节比对
const detSc = scenarios[0];
const rec = seed.records[detSc.recIndex];
const result = runSimulation(rec.input, byId.burner.get(rec.input.burnerId)!, byId.gas.get(rec.input.gasId)!, byId.layout.get(rec.input.layoutId)!);
const detPayload = {
  file: '06-determinism-check',
  condition: result.condition,
  sim: buildSimUniform(result, byId.layout.get(rec.input.layoutId)!, rec.input),
  cam,
};
const det = renderFrame(detPayload);
if (!det.ok) {
  console.error(`✗ 确定性复渲失败: ${det.out}`);
  failures++;
} else {
  const a = firstPng.get(detSc.file)!;
  const b = readFileSync(`scripts/out/06-determinism-check-${result.condition}.png`);
  if (a.equals(b)) console.log('✓ GPU 帧确定性：独立进程两次渲染 PNG 逐字节一致');
  else {
    console.error('✗ GPU 帧不一致');
    failures++;
  }
}

process.exit(failures ? 1 : 0);
