// ============================================================
// 内置种子目录：3 种炉头（内外环 + 尺寸差异）× 2 种气源
// 喷嘴孔径按各自气源压力/密度与额定负荷用孔口方程标定，
// 保证满档时热负荷接近铭牌额定值。
// ============================================================
import type { Burner, GasSource, SimInput } from '../core/types';

export const SEED_GASES: GasSource[] = [
  {
    id: 'gas-ng-12t',
    name: '天然气 12T',
    kind: 'natural',
    calorificValue: 36.0, // MJ/m³（低热值）
    pressure: 2000, // Pa 额定供气压力
    density: 0.72, // kg/m³（标准状态）
    stoichAir: 9.5, // m³ 空气/m³ 燃气
    flameSpeed: 38, // cm/s 基准层流燃烧速度
    yellowLambdaThreshold: 0.6,
    note: '城市管道天然气，甲烷为主，额定压力 2.0 kPa，蓝焰区间较宽。',
    builtin: true,
  },
  {
    id: 'gas-lpg-20y',
    name: '液化石油气 20Y',
    kind: 'lpg',
    calorificValue: 104.0,
    pressure: 2800,
    density: 2.0,
    stoichAir: 24.5,
    flameSpeed: 42,
    yellowLambdaThreshold: 0.72,
    note: '瓶装液化气（丙烷/丁烷），热值高、需空气量大，一次空气不足时更易黄焰。',
    builtin: true,
  },
];

export const SEED_BURNERS: Burner[] = [
  {
    id: 'burner-r100',
    name: '小户型双环炉头 R100',
    model: 'ZR-R100',
    outerDiameter: 100,
    ratedPower: 3.8,
    nozzleMm: { natural: 1.63, lpg: 1.14 },
    note: '外径 100mm 紧凑型双环，适合小台面/公寓灶；外环 48 孔、内环 24 孔。',
    builtin: true,
    rings: [
      {
        id: 'r100-out',
        name: '外环',
        radius: 42,
        holeCount: 48,
        holeDiameter: 1.6,
        holeShape: 'round',
        tiltAngle: 6,
        enabled: true,
      },
      {
        id: 'r100-in',
        name: '内环',
        radius: 18,
        holeCount: 24,
        holeDiameter: 1.4,
        holeShape: 'round',
        tiltAngle: 0,
        enabled: true,
      },
    ],
  },
  {
    id: 'burner-r130',
    name: '标准双环炉头 R130',
    model: 'ZR-R130',
    outerDiameter: 130,
    ratedPower: 5.0,
    nozzleMm: { natural: 1.87, lpg: 1.3 },
    note: '外径 130mm 主流嵌入式双环，外环孔微外倾、内环微内倾，火焰环抱锅底。',
    builtin: true,
    rings: [
      {
        id: 'r130-out',
        name: '外环',
        radius: 55,
        holeCount: 64,
        holeDiameter: 1.8,
        holeShape: 'round',
        tiltAngle: 8,
        enabled: true,
      },
      {
        id: 'r130-in',
        name: '内环',
        radius: 24,
        holeCount: 28,
        holeDiameter: 1.6,
        holeShape: 'round',
        tiltAngle: -4,
        enabled: true,
      },
    ],
  },
  {
    id: 'burner-r160',
    name: '猛火双环炉头 R160',
    model: 'ZR-R160',
    outerDiameter: 160,
    ratedPower: 5.2,
    nozzleMm: { natural: 1.9, lpg: 1.33 },
    note: '外径 160mm 猛火型，外环 80 孔 Φ2.0 外倾 12°，热负荷大、焰幕宽。',
    builtin: true,
    rings: [
      {
        id: 'r160-out',
        name: '外环',
        radius: 68,
        holeCount: 80,
        holeDiameter: 2.0,
        holeShape: 'round',
        tiltAngle: 12,
        enabled: true,
      },
      {
        id: 'r160-in',
        name: '内环',
        radius: 28,
        holeCount: 32,
        holeDiameter: 1.8,
        holeShape: 'round',
        tiltAngle: -6,
        enabled: true,
      },
    ],
  },
];

/** 仿真页默认工况（打开即见稳定蓝焰） */
export function defaultSessionInput(): Omit<SimInput, 'burnerId' | 'gasId'> {
  return {
    primaryAirRatio: 0.72,
    powerLevel: 1.0,
    windSpeed: 0,
    windDirection: 0,
    ambientTemp: 25,
    potDiameter: 260,
    potGap: 60,
  };
}

export function getSeedBurner(id: string): Burner {
  const b = SEED_BURNERS.find((x) => x.id === id);
  if (!b) throw new Error(`未知炉头 ${id}`);
  return structuredClone(b);
}

export function getSeedGas(id: string): GasSource {
  const g = SEED_GASES.find((x) => x.id === id);
  if (!g) throw new Error(`未知气源 ${id}`);
  return structuredClone(g);
}

/** 用环参数覆盖生成布局变体炉头（用于种子试验：小孔密排/大孔等） */
export function variantBurner(
  baseId: string,
  variantId: string,
  name: string,
  ringPatches: Record<string, Partial<Burner['rings'][number]>>,
): Burner {
  const b = getSeedBurner(baseId);
  return {
    ...b,
    id: variantId,
    name,
    model: `${b.model}-VAR`,
    builtin: false,
    rings: b.rings.map((r) => ({ ...r, ...(ringPatches[r.id] ?? {}) })),
  };
}
