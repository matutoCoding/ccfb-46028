// ============================================================
// 种子试验数据：3 种炉头 × 2 种气源，10 组布置/工况场景，
// 由真实仿真引擎计算结果（不是手写结论），覆盖蓝焰/黄焰/离焰/
// 回火/风偏全部工况，并包含小孔密排、大孔、槽孔等布置变体。
// 每条记录首次启动时写入 IndexedDB，并配套生成合成"实测照片"。
// ============================================================
import type { Burner, ConditionCode, ExperimentRecord, GasSource, RingSpec, SimInput } from '../core/types';
import { SEED_GASES, SEED_BURNERS, getSeedGas, getSeedBurner, variantBurner } from './catalog';
import { makeRecord } from '../core/physics';

export interface SeedScenario {
  id: string;
  recordId: string;
  title: string;
  note: string;
  tags: string[];
  burnerId: string;
  gasId: string;
  input: Omit<SimInput, 'burnerId' | 'gasId'>;
  /** 期望主工况（verify 脚本与验收用） */
  expect: ConditionCode;
  /** 炉头变体环参数覆盖（不填则用目录标准炉头） */
  ringPatches?: Record<string, Partial<RingSpec>>;
  burnerName?: string;
  createdAt: number;
}

const T0 = new Date(2026, 10, 18, 9, 0, 0).getTime();
const MIN = 60_000;

const basePot = { potDiameter: 260, potGap: 60, ambientTemp: 25 };

export const SEED_SCENARIOS: SeedScenario[] = [
  {
    id: 'sc-01',
    recordId: 'rec-seed-01',
    title: 'R130 标准双环 + 天然气 λ0.72 满档 蓝焰基线',
    note: '标准布置、无风、一次空气系数 0.72，作为各方案对比基线。火焰稳定，内外环蓝焰清晰，锅底热流呈双环分布。',
    tags: ['基线', '天然气', '蓝焰', '标准布置'],
    burnerId: 'burner-r130',
    gasId: 'gas-ng-12t',
    input: { ...basePot, primaryAirRatio: 0.72, powerLevel: 1.0, windSpeed: 0, windDirection: 0 },
    expect: 'blue',
    createdAt: T0,
  },
  {
    id: 'sc-02',
    recordId: 'rec-seed-02',
    title: 'R130 标准双环 + 液化气 λ0.80 满档 蓝焰',
    note: '换用 20Y 液化气与对应喷嘴，一次空气提高到 0.80（液化气黄焰临界更高），燃烧稳定呈蓝焰。',
    tags: ['液化气', '蓝焰', '换气源'],
    burnerId: 'burner-r130',
    gasId: 'gas-lpg-20y',
    input: { ...basePot, primaryAirRatio: 0.8, powerLevel: 1.0, windSpeed: 0, windDirection: 0 },
    expect: 'blue',
    createdAt: T0 + 26 * MIN,
  },
  {
    id: 'sc-03',
    recordId: 'rec-seed-03',
    title: 'R100 加大孔变体 + 天然气 λ0.50 黄焰',
    note: '一次空气严重不足（λ0.50 < 临界 0.60），焰尖发黄拉长、有析碳倾向；同时加大火孔（外环 Φ2.0/内环 Φ1.8）压低出口速度，避免叠加离焰，形成典型黄焰工况，锅底易积碳、热效率下降。',
    tags: ['天然气', '黄焰', '一次空气不足', '布置变体'],
    burnerId: 'burner-r100',
    gasId: 'gas-ng-12t',
    input: { ...basePot, potDiameter: 240, primaryAirRatio: 0.5, powerLevel: 0.92, windSpeed: 0, windDirection: 0 },
    expect: 'yellow',
    ringPatches: {
      'r100-out': { holeDiameter: 2.0, holeCount: 48, tiltAngle: 6 },
      'r100-in': { holeDiameter: 1.8, holeCount: 24, tiltAngle: 0 },
    },
    burnerName: 'R100 加大孔试验件',
    createdAt: T0 + 58 * MIN,
  },
  {
    id: 'sc-04',
    recordId: 'rec-seed-04',
    title: 'R160 猛火 + 液化气 λ0.60 重度黄焰',
    note: '猛火炉头配液化气但一次空气仅 0.60（低于 0.72 临界），高负荷下黄焰拉长、析碳严重，需加大引射或调大风门。',
    tags: ['液化气', '黄焰', '高负荷'],
    burnerId: 'burner-r160',
    gasId: 'gas-lpg-20y',
    input: { ...basePot, potDiameter: 300, primaryAirRatio: 0.6, powerLevel: 1.0, windSpeed: 0, windDirection: 0 },
    expect: 'yellow',
    createdAt: T0 + 95 * MIN,
  },
  {
    id: 'sc-05',
    recordId: 'rec-seed-05',
    title: 'R160 小孔密排变体 + 天然气 λ0.55 离焰',
    note: '外环改 Φ1.2×110 孔、内环 Φ1.1×44 孔，通流面积减半使出口速度翻倍；λ0.55 时燃烧速度又低，VR 超上限，焰根整体抬升离孔。',
    tags: ['天然气', '离焰', '小孔密排', '布置变体'],
    burnerId: 'burner-r160',
    gasId: 'gas-ng-12t',
    input: { ...basePot, potDiameter: 300, primaryAirRatio: 0.55, powerLevel: 1.0, windSpeed: 0, windDirection: 0 },
    expect: 'lift',
    ringPatches: {
      'r160-out': { holeDiameter: 1.2, holeCount: 110, tiltAngle: 10 },
      'r160-in': { holeDiameter: 1.1, holeCount: 44, tiltAngle: -4 },
    },
    burnerName: 'R160 小孔密排试验件',
    createdAt: T0 + 140 * MIN,
  },
  {
    id: 'sc-06',
    recordId: 'rec-seed-06',
    title: 'R100 大孔变体 + 天然气 λ0.92 低档位 回火',
    note: '火孔加大到外环 Φ2.6/内环 Φ2.2，档位降至 22% 且一次空气接近当量（燃烧速度高），VR 降到回火区间，火焰回缩入孔。',
    tags: ['天然气', '回火', '大孔', '低档位', '布置变体'],
    burnerId: 'burner-r100',
    gasId: 'gas-ng-12t',
    input: { ...basePot, potDiameter: 240, potGap: 45, primaryAirRatio: 0.92, powerLevel: 0.22, windSpeed: 0, windDirection: 0 },
    expect: 'flashback',
    ringPatches: {
      'r100-out': { holeDiameter: 2.6, holeCount: 48, tiltAngle: 4 },
      'r100-in': { holeDiameter: 2.2, holeCount: 24, tiltAngle: 0 },
    },
    burnerName: 'R100 大孔试验件',
    createdAt: T0 + 188 * MIN,
  },
  {
    id: 'sc-07',
    recordId: 'rec-seed-07',
    title: 'R130 + 天然气 4m/s 侧风 蓝焰风偏',
    note: '试验室开门有 4m/s 侧向气流（风向 210°），火焰整体向下风侧偏斜约 30mm，热图热点同步偏移，但未吹脱焰根，工况仍为蓝焰。',
    tags: ['天然气', '蓝焰', '风偏', '环境风'],
    burnerId: 'burner-r130',
    gasId: 'gas-ng-12t',
    input: { ...basePot, primaryAirRatio: 0.72, powerLevel: 0.9, windSpeed: 4.0, windDirection: 210 },
    expect: 'blue',
    createdAt: T0 + 230 * MIN,
  },
  {
    id: 'sc-08',
    recordId: 'rec-seed-08',
    title: 'R160 + 液化气 6.5m/s 强风 风致离焰',
    note: '6.5m/s 强侧风（风向 30°）超过稳焰边界，焰根被吹脱并显著倾斜，热效率因热量被带走而下降，需加挡风圈。',
    tags: ['液化气', '离焰', '强风', '风偏'],
    burnerId: 'burner-r160',
    gasId: 'gas-lpg-20y',
    input: { ...basePot, potDiameter: 300, primaryAirRatio: 0.78, powerLevel: 0.95, windSpeed: 6.5, windDirection: 30 },
    expect: 'lift',
    createdAt: T0 + 275 * MIN,
  },
  {
    id: 'sc-09',
    recordId: 'rec-seed-09',
    title: 'R100 加大孔 + 液化气 λ0.58 黄焰',
    note: '液化气一次空气不足（λ0.58<0.72）；同时把孔径加大以降低出口速度，避免叠加离焰，形成以黄焰为主的典型工况。',
    tags: ['液化气', '黄焰', '加大孔', '布置变体'],
    burnerId: 'burner-r100',
    gasId: 'gas-lpg-20y',
    input: { ...basePot, potDiameter: 240, primaryAirRatio: 0.58, powerLevel: 0.95, windSpeed: 0, windDirection: 0 },
    expect: 'yellow',
    ringPatches: {
      'r100-out': { holeDiameter: 1.9, holeCount: 48, tiltAngle: 6 },
      'r100-in': { holeDiameter: 1.7, holeCount: 24, tiltAngle: 0 },
    },
    burnerName: 'R100 加大孔试验件',
    createdAt: T0 + 330 * MIN,
  },
  {
    id: 'sc-10',
    recordId: 'rec-seed-10',
    title: 'R130 槽孔布置 + 天然气 λ0.72 蓝焰',
    note: '外环改长条槽孔 1.4×3.2mm×64、内环 1.2×2.6mm×28，槽孔通流面积大、出口速度低，火焰扁平贴炉头；配 35mm 低锅架让矮焰充分接触锅底，蓝焰稳定。',
    tags: ['天然气', '蓝焰', '槽孔', '布置变体'],
    burnerId: 'burner-r130',
    gasId: 'gas-ng-12t',
    input: { ...basePot, potDiameter: 260, potGap: 35, primaryAirRatio: 0.72, powerLevel: 1.0, windSpeed: 0, windDirection: 0 },
    expect: 'blue',
    ringPatches: {
      'r130-out': { holeShape: 'slot', holeDiameter: 1.4, slotLength: 3.2, holeCount: 64 },
      'r130-in': { holeShape: 'slot', holeDiameter: 1.2, slotLength: 2.6, holeCount: 28 },
    },
    burnerName: 'R130 槽孔试验件',
    createdAt: T0 + 390 * MIN,
  },
];

/** 解析场景为完整炉头/气源对象 */
export function resolveScenario(s: SeedScenario): { burner: Burner; gas: GasSource } {
  const gas = getSeedGas(s.gasId);
  let burner: Burner;
  if (s.ringPatches) {
    burner = variantBurner(s.burnerId, `burner-var-${s.id}`, s.burnerName ?? '布置变体炉头', s.ringPatches);
  } else {
    burner = getSeedBurner(s.burnerId);
  }
  return { burner, gas };
}

/** 构建全部种子试验记录（结果由引擎实时计算，确定性） */
export function buildSeedRecords(): ExperimentRecord[] {
  return SEED_SCENARIOS.map((s) => {
    const { burner, gas } = resolveScenario(s);
    const input: SimInput = { ...s.input, burnerId: s.burnerId, gasId: s.gasId };
    const rec = makeRecord(s.recordId, s.title, input, burner, gas, {
      note: s.note,
      tags: s.tags,
      createdAt: s.createdAt,
      photoKind: 'synthetic',
      photoId: `photo-${s.recordId}`,
    });
    return rec;
  });
}

/** 供 UI 下拉使用的目录摘要 */
export const CATALOG_SUMMARY = { burners: SEED_BURNERS, gases: SEED_GASES };
