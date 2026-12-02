// 内置基础数据：3 种炉头 × 2 种气源，以及确定性的演示试验场景
import type { Burner, GasSource, RingSpec, SimParams } from './types';
import { hashString } from './rng';

export const MODEL_VERSION = '1.0.0';

/** 天然气（12T 典型值） */
export const NATURAL_GAS: GasSource = {
  id: 'gas-ng-12t',
  name: '天然气 12T',
  kind: 'natural',
  calorificValue: 36.0, // MJ/m³（低热值约 35.6~36.5）
  pressureKpa: 2.0, // 家用天然气额定压力 2000Pa
  densityKgM3: 0.72,
  stoichAir: 9.52, // 约 9.5 m³ 空气/m³ 天然气
  flameSpeedMs: 0.42, // 甲烷-空气层流火焰速度
  quenchMm: 1.2,
  builtin: true,
};

/** 液化石油气（20Y 丙烷为主，典型值） */
export const LPG: GasSource = {
  id: 'gas-lpg-20y',
  name: '液化石油气 20Y',
  kind: 'lpg',
  calorificValue: 93.0, // MJ/m³（气态 LPG 约 90~100）
  pressureKpa: 2.8, // 减压阀出口约 2800Pa
  densityKgM3: 2.05,
  stoichAir: 24.0, // 丙烷理论空气量约 23.8
  flameSpeedMs: 0.46,
  quenchMm: 1.0,
  builtin: true,
};

export const BUILTIN_GASES: GasSource[] = [NATURAL_GAS, LPG];

function ring(partial: Partial<RingSpec> & Pick<RingSpec, 'id' | 'label' | 'radiusMm'>): RingSpec {
  return {
    widthMm: 6,
    holeCount: 48,
    holeDiameterMm: 1.6,
    rows: 1,
    tiltDeg: 8,
    enabled: true,
    injectorByGas: { natural: 1.05, lpg: 0.62, custom: 0.9 },
    ...partial,
  };
}

/** 炉头 A：经典双环 100mm（外环 Φ100 / 内环 Φ46），4.2kW 级 */
export const BURNER_A: Burner = {
  id: 'burner-a-double100',
  name: '双环猛火 A-100',
  model: 'DH-100A',
  desc: '经典内外双环，外环 64 孔密排、内环 28 孔，适用于主流嵌入式灶具。',
  bodyRadiusMm: 58,
  builtin: true,
  outer: ring({
    id: 'outer',
    label: '外环',
    radiusMm: 50,
    widthMm: 7,
    holeCount: 64,
    holeDiameterMm: 1.5,
    rows: 1,
    tiltDeg: 10,
    injectorByGas: { natural: 1.12, lpg: 0.92, custom: 0.95 },
  }),
  inner: ring({
    id: 'inner',
    label: '内环',
    radiusMm: 23,
    widthMm: 6,
    holeCount: 28,
    holeDiameterMm: 1.4,
    rows: 1,
    tiltDeg: 0,
    injectorByGas: { natural: 0.78, lpg: 0.62, custom: 0.66 },
  }),
};

/** 炉头 B：三环? 不——双环加大 130mm 猛火炉头，双排火孔 */
export const BURNER_B: Burner = {
  id: 'burner-b-double130',
  name: '聚能双环 B-130',
  model: 'JN-130B',
  desc: '大尺寸双环，外环双排交错 96 孔、大倾角外扩，爆炒大火力，配聚能锅架。',
  bodyRadiusMm: 72,
  builtin: true,
  outer: ring({
    id: 'outer',
    label: '外环',
    radiusMm: 65,
    widthMm: 9,
    holeCount: 96,
    holeDiameterMm: 1.7,
    rows: 2,
    tiltDeg: 16,
    injectorByGas: { natural: 1.35, lpg: 1.15, custom: 1.1 },
  }),
  inner: ring({
    id: 'inner',
    label: '内环',
    radiusMm: 30,
    widthMm: 7,
    holeCount: 36,
    holeDiameterMm: 1.5,
    rows: 1,
    tiltDeg: 6,
    injectorByGas: { natural: 0.9, lpg: 0.62, custom: 0.75 },
  }),
};

/** 炉头 C：紧凑型单环+中心小火盖 80mm（小尺寸 / 台灶） */
export const BURNER_C: Burner = {
  id: 'burner-c-compact80',
  name: ' compact 单环 C-80',
  model: 'CP-80C',
  desc: '紧凑型炉头，外环 40 孔、中心火盖 16 孔，适合小台面与公寓灶。',
  bodyRadiusMm: 46,
  builtin: true,
  outer: ring({
    id: 'outer',
    label: '外环',
    radiusMm: 40,
    widthMm: 6,
    holeCount: 40,
    holeDiameterMm: 1.3,
    rows: 1,
    tiltDeg: 6,
    injectorByGas: { natural: 0.92, lpg: 0.62, custom: 0.78 },
  }),
  inner: ring({
    id: 'inner',
    label: '中心火盖',
    radiusMm: 14,
    widthMm: 5,
    holeCount: 20,
    holeDiameterMm: 1.3,
    rows: 1,
    tiltDeg: 0,
    injectorByGas: { natural: 0.6, lpg: 0.4, custom: 0.5 },
  }),
};

export const BUILTIN_BURNERS: Burner[] = [BURNER_A, BURNER_B, BURNER_C];

export function cloneBurner(b: Burner): Burner {
  return structuredClone(b);
}
export function cloneGas(g: GasSource): GasSource {
  return structuredClone(g);
}

/** 深拷贝一份仿真参数（快照） */
export function cloneParams(p: SimParams): SimParams {
  return structuredClone(p);
}

/** 默认仿真参数（A 炉头 + 天然气 + 标称工况） */
export function defaultParams(): SimParams {
  return {
    burner: cloneBurner(BURNER_A),
    gas: cloneGas(NATURAL_GAS),
    primaryAir: 0.62,
    windSpeed: 0,
    windDirDeg: 35,
    potHeightMm: 26,
    potRadiusMm: 110,
    seed: 20261203,
  };
}

/** 火孔布置预设（在火孔页一键应用到当前选中环） */
export interface HoleLayoutPreset {
  id: string;
  name: string;
  desc: string;
  patch: Partial<RingSpec>;
}

export const HOLE_LAYOUT_PRESETS: HoleLayoutPreset[] = [
  {
    id: 'std-dense',
    name: '标准密排',
    desc: '常规孔径 1.5mm、单排、小孔距，火焰均匀',
    patch: { holeCount: 64, holeDiameterMm: 1.5, rows: 1, tiltDeg: 10 },
  },
  {
    id: 'big-hole-low',
    name: '大孔稳燃',
    desc: '孔径加大到 2.0mm、孔数减少，出口速度降低，防回火',
    patch: { holeCount: 44, holeDiameterMm: 2.0, rows: 1, tiltDeg: 8 },
  },
  {
    id: 'small-hole-fast',
    name: '小孔高速',
    desc: '孔径 1.1mm 密孔，出口流速高，易离焰',
    patch: { holeCount: 80, holeDiameterMm: 1.1, rows: 1, tiltDeg: 12 },
  },
  {
    id: 'double-row',
    name: '双排交错',
    desc: '双排 96 孔交错布置，大火力且火焰更宽',
    patch: { holeCount: 96, holeDiameterMm: 1.7, rows: 2, tiltDeg: 16 },
  },
  {
    id: 'inward-tilt',
    name: '内倾聚火',
    desc: '火孔向内倾斜 -14°，火焰向中心聚拢，锅底中心热流集中',
    patch: { holeCount: 56, holeDiameterMm: 1.5, rows: 1, tiltDeg: -14 },
  },
  {
    id: 'outward-wide',
    name: '外扩宽焰',
    desc: '外倾 22°，火焰外扩覆盖大锅底',
    patch: { holeCount: 60, holeDiameterMm: 1.6, rows: 1, tiltDeg: 22 },
  },
];

/** 种子试验场景定义：每种炉头 × 每种气源各若干工况，覆盖四类火焰 */
export interface SeedScenario {
  key: string;
  name: string;
  burnerId: string;
  gasId: string;
  /** 参数覆盖（相对默认） */
  overrides: {
    primaryAir?: number;
    windSpeed?: number;
    windDirDeg?: number;
    potHeightMm?: number;
    potRadiusMm?: number;
    /** 直接替换某环布置 */
    outer?: Partial<RingSpec>;
    inner?: Partial<RingSpec>;
  };
  note: string;
}

export const SEED_SCENARIOS: SeedScenario[] = [
  // ---------- A-100 双环 ----------
  {
    key: 'a-ng-blue',
    name: 'A100+天然气 标称蓝焰',
    burnerId: 'burner-a-double100',
    gasId: 'gas-ng-12t',
    overrides: { primaryAir: 0.62, windSpeed: 0, potHeightMm: 26, potRadiusMm: 110 },
    note: '出厂标称布置，一次空气 62%，内外焰清晰的基准工况。',
  },
  {
    key: 'a-ng-yellow',
    name: 'A100+天然气 低一次风黄焰',
    burnerId: 'burner-a-double100',
    gasId: 'gas-ng-12t',
    overrides: {
      primaryAir: 0.34,
      windSpeed: 0,
      outer: { holeCount: 64, holeDiameterMm: 1.5, rows: 1, tiltDeg: 10 },
    },
    note: '一次空气不足（α=0.34），外环出现碳粒黄焰，模拟风门关闭过小。',
  },
  {
    key: 'a-ng-lift',
    name: 'A100+天然气 小孔高速离焰',
    burnerId: 'burner-a-double100',
    gasId: 'gas-ng-12t',
    overrides: {
      primaryAir: 0.78,
      outer: { holeCount: 108, holeDiameterMm: 0.9, rows: 1, tiltDeg: 12 },
    },
    note: '火孔缩小到 0.9mm 并加密到 108 孔，出口混合气速度超过离焰临界，焰根抬升。',
  },
  {
    key: 'a-ng-back',
    name: 'A100+天然气 大孔低流速回火',
    burnerId: 'burner-a-double100',
    gasId: 'gas-ng-12t',
    overrides: {
      primaryAir: 0.5,
      outer: { holeCount: 48, holeDiameterMm: 2.4, rows: 1, tiltDeg: 6 },
      inner: { holeCount: 16, holeDiameterMm: 2.4, rows: 1, tiltDeg: 0 },
    },
    note: '火孔加大到 Φ2.4、总开孔面积大增，出口速度低于回火临界，外环强烈回火。',
  },
  {
    key: 'a-lpg-blue',
    name: 'A100+液化气 标称蓝焰',
    burnerId: 'burner-a-double100',
    gasId: 'gas-lpg-20y',
    overrides: { primaryAir: 0.58, windSpeed: 0, potHeightMm: 24, potRadiusMm: 110 },
    note: '液化气热值高、理论空气量大，配 0.66mm 喷嘴，α=0.58 时蓝焰稳定。',
  },
  {
    key: 'a-lpg-yellow-wind',
    name: 'A100+液化气 黄焰伴横风',
    burnerId: 'burner-a-double100',
    gasId: 'gas-lpg-20y',
    overrides: { primaryAir: 0.3, windSpeed: 2.2, windDirDeg: 20, potHeightMm: 26 },
    note: '液化气一次风严重不足且有 2.2m/s 横风，黄焰偏斜、燃烧恶化。',
  },
  // ---------- B-130 猛火双排 ----------
  {
    key: 'b-ng-blue',
    name: 'B130+天然气 双排猛火蓝焰',
    burnerId: 'burner-b-double130',
    gasId: 'gas-ng-12t',
    overrides: { primaryAir: 0.6, windSpeed: 0, potHeightMm: 30, potRadiusMm: 130 },
    note: '双排交错 96 孔大外环，α=0.60，大火力蓝焰覆盖大锅底。',
  },
  {
    key: 'b-ng-wind',
    name: 'B130+天然气 横风偏焰',
    burnerId: 'burner-b-double130',
    gasId: 'gas-ng-12t',
    overrides: { primaryAir: 0.64, windSpeed: 3.0, windDirDeg: 115, potHeightMm: 30, potRadiusMm: 130 },
    note: '3.0m/s 侧风（开窗/风扇），火焰明显向下风向偏斜但根部稳定、未离焰。',
  },
  {
    key: 'b-ng-lift',
    name: 'B130+天然气 细孔风扰离焰',
    burnerId: 'burner-b-double130',
    gasId: 'gas-ng-12t',
    overrides: {
      primaryAir: 0.75,
      windSpeed: 1.8,
      windDirDeg: 60,
      outer: { holeCount: 140, holeDiameterMm: 1.05, rows: 2, tiltDeg: 20 },
    },
    note: '双排细孔 140 个 + 大倾角 + 微风扰动，外环孔口速度过高，出现离焰。',
  },
  {
    key: 'b-lpg-blue',
    name: 'B130+液化气 猛火蓝焰',
    burnerId: 'burner-b-double130',
    gasId: 'gas-lpg-20y',
    overrides: { primaryAir: 0.55, windSpeed: 0, potHeightMm: 28, potRadiusMm: 130 },
    note: 'B130 配液化气 0.8mm 喷嘴，α=0.55，双排火焰饱满蓝色。',
  },
  {
    key: 'b-lpg-back',
    name: 'B130+液化气 回火试验',
    burnerId: 'burner-b-double130',
    gasId: 'gas-lpg-20y',
    overrides: {
      primaryAir: 0.66,
      outer: { holeCount: 60, holeDiameterMm: 2.2, rows: 1, tiltDeg: 4 },
      inner: { holeCount: 28, holeDiameterMm: 2.0, rows: 1, tiltDeg: 0 },
    },
    note: '大孔径单排布置 + 较高一次风，孔口流速不足，内环先回火。',
  },
  // ---------- C-80 紧凑 ----------
  {
    key: 'c-ng-blue',
    name: 'C80+天然气 紧凑蓝焰',
    burnerId: 'burner-c-compact80',
    gasId: 'gas-ng-12t',
    overrides: { primaryAir: 0.63, windSpeed: 0, potHeightMm: 22, potRadiusMm: 95 },
    note: '紧凑型炉头标称工况，小锅底受热集中。',
  },
  {
    key: 'c-ng-yellow',
    name: 'C80+天然气 风门过小黄焰',
    burnerId: 'burner-c-compact80',
    gasId: 'gas-ng-12t',
    overrides: { primaryAir: 0.38 },
    note: '小炉头引射能力弱，α=0.38 即出现明显黄焰。',
  },
  {
    key: 'c-lpg-blue',
    name: 'C80+液化气 紧凑蓝焰',
    burnerId: 'burner-c-compact80',
    gasId: 'gas-lpg-20y',
    overrides: { primaryAir: 0.6, windSpeed: 0, potHeightMm: 20, potRadiusMm: 95 },
    note: 'C80 配液化气小孔喷嘴 0.55/0.36mm，燃烧稳定。',
  },
  {
    key: 'c-lpg-lift-wind',
    name: 'C80+液化气 风致离焰',
    burnerId: 'burner-c-compact80',
    gasId: 'gas-lpg-20y',
    overrides: {
      primaryAir: 0.66,
      windSpeed: 5.0,
      windDirDeg: 250,
      outer: { holeCount: 48, holeDiameterMm: 1.1, rows: 1, tiltDeg: 10 },
    },
    note: '5.0m/s 强横风 + 细孔，小炉头持焰能力弱，火焰被吹离火孔。',
  },
];

/** 由场景定义构造完整 SimParams（确定性 seed 由 key 哈希） */
export function buildScenarioParams(s: SeedScenario): SimParams {
  const burner = structuredClone(BUILTIN_BURNERS.find((b) => b.id === s.burnerId)!) as Burner;
  const gas = structuredClone(BUILTIN_GASES.find((g) => g.id === s.gasId)!) as GasSource;
  const o = s.overrides;
  if (o.outer) Object.assign(burner.outer, o.outer);
  if (o.inner) Object.assign(burner.inner, o.inner);
  return {
    burner,
    gas,
    primaryAir: o.primaryAir ?? 0.62,
    windSpeed: o.windSpeed ?? 0,
    windDirDeg: o.windDirDeg ?? 0,
    potHeightMm: o.potHeightMm ?? 26,
    potRadiusMm: o.potRadiusMm ?? 110,
    seed: hashString('flame-lab::' + s.key) >>> 0,
  };
}
