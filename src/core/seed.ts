// ============================================================
// 种子试验数据：3 种炉头 × 2 种气源，共 17 组参数快照
// 包含 6 组基线蓝焰 + 黄焰/离焰/回火/侧风/细孔布置等对照工况；
// 每组由同一物理引擎评估，并生成同源“实测照片”存入 IndexedDB。
// buildSeedSpecs 为纯函数（可在 Node 校准脚本中校验覆盖度）。
// ============================================================
import {
  DEFAULT_BURNERS,
  DEFAULT_GASES,
  DEFAULT_PARAMS,
  SCENARIOS,
  SEED_VERSION,
  cloneBurner,
  cloneGas,
} from './constants';
import { evaluate } from './physics';
import { toRecordSummary } from './summary';
import { db, uid } from './db';
import { renderPhotoCanvas, canvasToJpegBlob } from './photoGen';
import type { BurnerSpec, ExperimentRecord, GasId, GasSpec, ProjectParams } from './types';

export interface SeedSpec {
  id: string;
  name: string;
  createdAt: number;
  note: string;
  params: ProjectParams;
  burner: BurnerSpec;
  gas: GasSpec;
  expect: string;
}

const T0 = Date.UTC(2026, 10, 28, 9, 0, 0); // 2026-11-28 起的试验排期
const DAY = 24 * 3600 * 1000;

/** 按气源推荐比例缩放喷嘴，保留炉头自身火力等级（种子矩阵用） */
export function scaleNozzlesForGas(b: BurnerSpec, g: GasSpec): void {
  const ref = DEFAULT_BURNERS[0];
  const kOut = g.recommendedNozzle.outer / ref.outer.nozzleDiameter;
  const kIn = g.recommendedNozzle.inner / ref.inner.nozzleDiameter;
  b.outer.nozzleDiameter = Math.round(b.outer.nozzleDiameter * kOut * 100) / 100;
  b.inner.nozzleDiameter = Math.round(b.inner.nozzleDiameter * kIn * 100) / 100;
}

function baseParams(burnerId: string, gasId: ProjectParams['gasId'], alpha?: number): ProjectParams {
  const g = DEFAULT_GASES.find((x) => x.id === gasId)!;
  return {
    ...DEFAULT_PARAMS,
    burnerId,
    gasId,
    alpha: alpha ?? g.defaultAlpha,
    windSpeed: 0,
    windAngle: 18,
    potRadius: DEFAULT_PARAMS.potRadius,
    potHeight: DEFAULT_PARAMS.potHeight,
    quality: 'medium',
  };
}

export function buildSeedSpecs(): SeedSpec[] {
  const specs: SeedSpec[] = [];
  let seq = 0;
  const push = (s: Omit<SeedSpec, 'createdAt'>) => {
    seq += 1;
    specs.push({ ...s, createdAt: T0 + seq * 37 * 60 * 1000 + (seq % 5) * 1000 });
  };

  // ---- 1) 6 组基线：3 炉头 × 2 气源（蓝焰） ----
  for (const b0 of DEFAULT_BURNERS) {
    for (const g0 of DEFAULT_GASES) {
      const b = cloneBurner(b0);
      const g = cloneGas(g0);
      scaleNozzlesForGas(b, g);
      const p = baseParams(b.id, g.id);
      push({
        id: `seed-base-${b.id}-${g.id}`,
        name: `基线 ${b.short} / ${g.name} ${g.category}`,
        note: `出厂火孔布置，喷嘴按${g.name}标定，α=${p.alpha}，无风。`,
        params: p,
        burner: b,
        gas: g,
        expect: 'blue',
      });
    }
  }

  // ---- 2) 黄焰对照（一次空气不足） ----
  {
    const b = cloneBurner(DEFAULT_BURNERS[0]);
    const g = cloneGas(DEFAULT_GASES[0]);
    scaleNozzlesForGas(b, g);
    const p = baseParams('b-classic', 'ng', 0.34);
    push({
      id: 'seed-yellow-b1-ng',
      name: '黄焰 B1/天然气 风门关小',
      note: '一次空气系数降至 0.34，火焰发黄拉长、冒烟，CO 显著升高。',
      params: p,
      burner: b,
      gas: g,
      expect: 'yellow',
    });
  }
  {
    const b = cloneBurner(DEFAULT_BURNERS[1]);
    const g = cloneGas(DEFAULT_GASES[1]);
    scaleNozzlesForGas(b, g);
    const p = baseParams('b-power', 'lpg', 0.42);
    push({
      id: 'seed-yellow-b2-lpg',
      name: '黄焰 B2/液化气 一次空气不足',
      note: '液化气理论空气量大，α=0.42 时严重缺氧，外环橙黄长焰。',
      params: p,
      burner: b,
      gas: g,
      expect: 'yellow',
    });
  }
  {
    const b = cloneBurner(DEFAULT_BURNERS[2]);
    const g = cloneGas(DEFAULT_GASES[0]);
    scaleNozzlesForGas(b, g);
    const p = baseParams('b-wide', 'ng', 0.4);
    push({
      id: 'seed-yellow-b3-ng',
      name: '黄焰 B3/天然气 宽环缺氧',
      note: '宽幅火盖双排孔，α=0.40，环向黄焰连成带状。',
      params: p,
      burner: b,
      gas: g,
      expect: 'yellow',
    });
  }

  // ---- 3) 离焰对照（高出口速度）—— 复用场景预设，保证命中 ----
  const lift = SCENARIOS.find((s) => s.id === 'lift')!;
  const liftCases: Array<[string, GasId, string, string]> = [
    ['b-classic', 'ng', 'seed-lift-b1-ng', '离焰 B1/天然气 小孔大喷嘴'],
    ['b-power', 'lpg', 'seed-lift-b2-lpg', '离焰 B2/液化气 高压快流'],
    ['b-wide', 'ng', 'seed-lift-b3-ng', '离焰 B3/天然气 窄孔高流速'],
  ];
  for (const [bid, gid, id, name] of liftCases) {
    const b = cloneBurner(DEFAULT_BURNERS.find((x) => x.id === bid)!);
    const g = cloneGas(DEFAULT_GASES.find((x) => x.id === gid)!);
    const p = baseParams(bid, gid);
    lift.apply(b, g, p);
    push({
      id,
      name,
      note: '缩小孔径/加大喷嘴并提高压力与 α，火孔出口速度超过锚定能力，焰根抬升。',
      params: p,
      burner: b,
      gas: g,
      expect: 'lift',
    });
  }

  // ---- 4) 回火对照（低速 + 大孔 + 高 α + 低压） ----
  const flash = SCENARIOS.find((s) => s.id === 'flashback')!;
  const flashCases: Array<[string, GasId, string, string]> = [
    ['b-classic', 'ng', 'seed-flash-b1-ng', '回火 B1/天然气 低压大孔'],
    ['b-power', 'lpg', 'seed-flash-b2-lpg', '回火 B2/液化气 低压力窜火'],
    ['b-wide', 'ng', 'seed-flash-b3-ng', '回火 B3/天然气 大孔径高 α'],
  ];
  for (const [bid, gid, id, name] of flashCases) {
    const b = cloneBurner(DEFAULT_BURNERS.find((x) => x.id === bid)!);
    const g = cloneGas(DEFAULT_GASES.find((x) => x.id === gid)!);
    const p = baseParams(bid, gid);
    flash.apply(b, g, p);
    push({
      id,
      name,
      note: '孔径加大到 2.2~2.7mm、压力降至 700~900Pa、小喷嘴、α=0.95，火焰窜入火孔。',
      params: p,
      burner: b,
      gas: g,
      expect: 'flashback',
    });
  }

  // ---- 5) 侧风偏焰 ----
  const wind = SCENARIOS.find((s) => s.id === 'wind')!;
  const windCases: Array<[string, GasId, string, string]> = [
    ['b-power', 'ng', 'seed-wind-b2-ng', '侧风 B2/天然气 5.5m/s'],
    ['b-wide', 'lpg', 'seed-wind-b3-lpg', '侧风 B3/液化气 5.5m/s'],
  ];
  for (const [bid, gid, id, name] of windCases) {
    const b = cloneBurner(DEFAULT_BURNERS.find((x) => x.id === bid)!);
    const g = cloneGas(DEFAULT_GASES.find((x) => x.id === gid)!);
    const p = baseParams(bid, gid);
    wind.apply(b, g, p);
    push({
      id,
      name,
      note: '侧向 5.5m/s 风（24°），体渲染焰柱偏斜，锅底热图下风侧迁移、效率下降。',
      params: p,
      burner: b,
      gas: g,
      expect: 'blue',
    });
  }

  // ---- 6) 火孔布置探索（试验台“十几种布置”的补充样本） ----
  {
    const b = cloneBurner(DEFAULT_BURNERS[0]);
    const g = cloneGas(DEFAULT_GASES[0]);
    scaleNozzlesForGas(b, g);
    b.outer.holeDiameter = 1.2;
    b.outer.pitch = 4.2;
    b.inner.holeDiameter = 1.1;
    b.inner.pitch = 4.0;
    const p = baseParams('b-classic', 'ng', 0.62);
    push({
      id: 'seed-ports-fine-b1',
      name: '火孔探索 B1 细孔密排 φ1.2/4.2',
      note: '外环 80+ 细孔密排，出口速度升高，火焰更短更刚，用于孔距/孔径敏感性对比。',
      params: p,
      burner: b,
      gas: g,
      expect: 'blue',
    });
  }
  {
    const b = cloneBurner(DEFAULT_BURNERS[2]);
    const g = cloneGas(DEFAULT_GASES[0]);
    scaleNozzlesForGas(b, g);
    b.outer.holeDiameter = 1.9;
    b.outer.pitch = 8.0;
    b.outer.tilt = 20;
    const p = baseParams('b-wide', 'ng', 0.6);
    push({
      id: 'seed-ports-wide-tilt-b3',
      name: '火孔探索 B3 大孔外倾 20°',
      note: '大孔 + 20° 外倾，焰环向锅底外缘铺开，热图环带半径增大。',
      params: p,
      burner: b,
      gas: g,
      expect: 'blue',
    });
  }

  return specs;
}

/** 生成全部种子记录与照片并写入 IndexedDB */
export async function seedDatabase(
  onProgress?: (done: number, total: number, name: string) => void,
): Promise<{ experiments: number; photos: number }> {
  const specs = buildSeedSpecs();
  let photos = 0;
  for (let idx = 0; idx < specs.length; idx++) {
    const spec = specs[idx];
    const result = evaluate({ params: spec.params, burner: spec.burner, gas: spec.gas });
    const canvas = renderPhotoCanvas({ params: spec.params, burner: spec.burner, gas: spec.gas }, result, spec.id);
    const blob = await canvasToJpegBlob(canvas);
    const photoId = `photo-${spec.id}`;
    await db.putPhoto({
      id: photoId,
      experimentId: spec.id,
      name: `${spec.name}（模拟实测）.jpg`,
      mime: 'image/jpeg',
      blob,
      width: 960,
      height: 600,
      source: 'seed',
      createdAt: spec.createdAt + 1000,
    });
    photos++;
    const rec: ExperimentRecord = {
      id: spec.id,
      name: spec.name,
      createdAt: spec.createdAt,
      snapshot: { params: spec.params, burner: spec.burner, gas: spec.gas },
      summary: toRecordSummary(spec.params, spec.burner, spec.gas, result),
      photoId,
      source: 'seed',
      note: spec.note,
    };
    await db.putExperiment(rec);
    onProgress?.(idx + 1, specs.length, spec.name);
  }
  await db.setMeta('seedVersion', SEED_VERSION);
  return { experiments: specs.length, photos };
}

/** 生成一条用户当前工况的试验记录（含同源照片） */
export async function saveCurrentExperiment(
  snapshot: { params: ProjectParams; burner: BurnerSpec; gas: GasSpec },
  result: ReturnType<typeof evaluate>,
  name?: string,
): Promise<ExperimentRecord> {
  const id = uid('exp');
  const now = Date.now();
  const canvas = renderPhotoCanvas(snapshot, result, id);
  const blob = await canvasToJpegBlob(canvas);
  const photoId = `photo-${id}`;
  await db.putPhoto({
    id: photoId,
    experimentId: id,
    name: `${name ?? '当前工况'}（仿真成像）.jpg`,
    mime: 'image/jpeg',
    blob,
    width: 960,
    height: 600,
    source: 'upload',
    createdAt: now,
  });
  const rec: ExperimentRecord = {
    id,
    name: name ?? `试验 ${new Date(now).toLocaleString('zh-CN', { hour12: false })}`,
    createdAt: now,
    snapshot: JSON.parse(JSON.stringify(snapshot)) as ExperimentRecord['snapshot'],
    summary: toRecordSummary(snapshot.params, snapshot.burner, snapshot.gas, result),
    photoId,
    source: 'user',
    note: '由当前工作台参数保存，照片为仿真同源成像。',
  };
  await db.putExperiment(rec);
  return rec;
}
