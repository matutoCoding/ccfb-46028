// ============================================================
// 默认数据集：3 种炉头 × 2 种气源（测试数据以此为基础派生）
// 所有尺寸单位 mm，压力 Pa，热值 MJ/m³
// ============================================================
import type { BurnerSpec, GasSpec, ProjectParams, Regime, RenderQuality } from './types';

export const APP_NAME = '燃气灶火焰形态仿真与检测系统';
export const APP_SUBTITLE = 'TypeScript + WebGPU/WGSL 体渲染 · IndexedDB 试验库';
export const STORAGE_KEY = 'gas-flame-lab-workspace-v1';
export const DB_NAME = 'gas-flame-lab';
export const DB_VERSION = 1;
export const SEED_VERSION = 3;

/** 物理模型标定常数（集中管理，便于校准与审计） */
export const MODEL = {
  /** 喷嘴流量系数 */
  nozzleCd: 0.62,
  /** 火焰速度高斯曲线宽度（当量比方向） */
  flameSigma: 0.42,
  /** 回火判据：vExit <= sEff * KFlash 即判定回火（含管内速度剖面/锚定裕度） */
  kFlash: 2.2,
  /** 离焰判据：liftIndex = vExit / (sAnchor * KLift)，>=1 离焰 */
  kLift: 26,
  /** 黄焰指数过渡带宽（α 方向） */
  yellowBand: 0.18,
  /** 风速偏转动量系数 */
  windDeflectK: 1.15,
  /** 热场网格分辨率 N×N */
  heatGrid: 80,
  /** 蓝焰基准燃烧完全度 */
  completenessBlue: 0.985,
  /** 蓝焰良好对齐时的锅底基础捕获率（对应热效率约 60%） */
  captureBase: 0.62,
  /** 锅架默认高度 mm */
  defaultPotHeight: 30,
  /** 默认锅底半径 mm */
  defaultPotRadius: 120,
} as const;

export const REGIME_META: Record<
  Regime,
  { label: string; short: string; color: string; bg: string; border: string; desc: string }
> = {
  blue: {
    label: '稳定蓝焰',
    short: '蓝焰',
    color: '#5ec8ff',
    bg: 'rgba(46,140,255,0.14)',
    border: 'rgba(94,200,255,0.55)',
    desc: '一次空气充足，预混燃烧充分，内焰清晰、外焰呈蓝色，热效率高、CO 低。',
  },
  yellow: {
    label: '黄焰（不完全燃烧）',
    short: '黄焰',
    color: '#ffb63d',
    bg: 'rgba(255,166,32,0.14)',
    border: 'rgba(255,182,61,0.6)',
    desc: '一次空气系数过低，析出碳粒发出橙黄辐射，火焰拉长、冒烟，CO 升高、热效率下降。',
  },
  lift: {
    label: '离焰（脱火）',
    short: '离焰',
    color: '#7ef0d4',
    bg: 'rgba(64,220,190,0.13)',
    border: 'rgba(126,240,212,0.6)',
    desc: '火孔出口速度超过火焰传播/锚定能力，焰根脱离火孔并抬升，严重时熄火。',
  },
  flashback: {
    label: '回火（窜火）',
    short: '回火',
    color: '#ff6b6b',
    bg: 'rgba(255,82,82,0.15)',
    border: 'rgba(255,107,107,0.65)',
    desc: '火焰传播速度大于火孔出口速度，火焰窜入火孔/引射器，伴随爆鸣，危险工况。',
  },
};

export const REGIME_LIST: Regime[] = ['blue', 'yellow', 'lift', 'flashback'];

export const QUALITY_META: Record<RenderQuality, { label: string; steps: number; scale: number; dpr: number }> = {
  low: { label: '流畅（低）', steps: 28, scale: 0.62, dpr: 1 },
  medium: { label: '均衡（中）', steps: 44, scale: 0.8, dpr: 1.25 },
  high: { label: '精细（高）', steps: 64, scale: 1, dpr: 1.5 },
};

export const DEFAULT_GASES: GasSpec[] = [
  {
    id: 'ng',
    name: '天然气',
    category: '12T',
    calorific: 36.0,
    pressure: 2000,
    density: 0.72,
    stoichAir: 9.52,
    quenchDiameter: 1.8,
    flameSpeed0: 0.42,
    yellowLambda: 0.5,
    defaultAlpha: 0.66,
    recommendedNozzle: { outer: 1.3, inner: 0.9 },
    note: '甲烷为主，额定压力 2000 Pa，理论空气量约 9.5 m³/m³。',
  },
  {
    id: 'lpg',
    name: '液化石油气',
    category: '20Y',
    calorific: 90.0,
    pressure: 2800,
    density: 2.0,
    stoichAir: 24.0,
    quenchDiameter: 1.4,
    flameSpeed0: 0.45,
    yellowLambda: 0.62,
    defaultAlpha: 0.78,
    recommendedNozzle: { outer: 1.05, inner: 0.72 },
    note: '丙烷/丁烷混合气，热值高、密度大，额定压力 2800 Pa，需更大一次空气。',
  },
];

export const DEFAULT_BURNERS: BurnerSpec[] = [
  {
    id: 'b-classic',
    name: 'B1 经典双环炉头',
    short: 'B1 经典双环',
    desc: '家用嵌入式主流结构：内外双环火盖，外环 110mm 节圆，适配 3.2~3.6kW。',
    outerRadius: 55,
    innerRadius: 24,
    capOuterDiameter: 122,
    capInnerDiameter: 16,
    outer: { pattern: 'single', holeDiameter: 1.6, pitch: 5.5, tilt: 0, nozzleDiameter: 1.3 },
    inner: { pattern: 'single', holeDiameter: 1.4, pitch: 5.0, tilt: 0, nozzleDiameter: 0.9 },
  },
  {
    id: 'b-power',
    name: 'B2 猛火双环炉头',
    short: 'B2 猛火双环',
    desc: '大火力结构：外环 124mm 节圆、双排密孔，喷嘴加大，额定 4.6~5.0kW。',
    outerRadius: 62,
    innerRadius: 28,
    capOuterDiameter: 138,
    capInnerDiameter: 18,
    outer: { pattern: 'double', holeDiameter: 1.8, pitch: 5.2, tilt: 4, nozzleDiameter: 1.6 },
    inner: { pattern: 'single', holeDiameter: 1.6, pitch: 4.6, tilt: 0, nozzleDiameter: 1.1 },
  },
  {
    id: 'b-wide',
    name: 'B3 宽幅薄火盖炉头',
    short: 'B3 宽幅薄火盖',
    desc: '宽环低焰结构：外环 140mm 大节圆、火孔外倾 14°，火焰铺开，适配大锅底与爆炒。',
    outerRadius: 70,
    innerRadius: 30,
    capOuterDiameter: 156,
    capInnerDiameter: 20,
    outer: { pattern: 'double', holeDiameter: 1.5, pitch: 6.0, tilt: 14, nozzleDiameter: 1.45 },
    inner: { pattern: 'double', holeDiameter: 1.3, pitch: 4.6, tilt: 8, nozzleDiameter: 0.95 },
  },
];

export const DEFAULT_PARAMS: ProjectParams = {
  burnerId: 'b-classic',
  gasId: 'ng',
  alpha: 0.66,
  windSpeed: 0,
  windAngle: 18,
  potRadius: 120,
  potHeight: 30,
  quality: 'medium',
};

/** 工况快捷场景（在仿真页一键复现四种工况 + 风偏） */
export interface ScenarioPreset {
  id: string;
  name: string;
  target: Regime | 'wind';
  hint: string;
  apply: (b: BurnerSpec, g: GasSpec, p: ProjectParams) => void;
}

export const SCENARIOS: ScenarioPreset[] = [
  {
    id: 'blue',
    name: '标准蓝焰',
    target: 'blue',
    hint: '恢复出厂布置、气源额定参数与推荐喷嘴',
    apply: (b, g, p) => {
      const def = DEFAULT_BURNERS.find((x) => x.id === b.id)!;
      b.outer = { ...def.outer };
      b.inner = { ...def.inner };
      b.outerRadius = def.outerRadius;
      b.innerRadius = def.innerRadius;
      // 气源恢复为该气源出厂额定值（场景可能改过压力/热值）
      const gdef = DEFAULT_GASES.find((x) => x.id === g.id)!;
      Object.assign(g, { ...gdef });
      // 喷嘴按当前气源标定
      b.outer.nozzleDiameter = g.recommendedNozzle.outer;
      b.inner.nozzleDiameter = g.recommendedNozzle.inner;
      p.alpha = g.defaultAlpha;
      p.windSpeed = 0;
      p.windAngle = 18;
      p.potHeight = MODEL.defaultPotHeight;
    },
  },
  {
    id: 'yellow',
    name: '黄焰·空气不足',
    target: 'yellow',
    hint: '关小一次空气风门，α 降到黄焰临界以下',
    apply: (b, g, p) => {
      const def = DEFAULT_BURNERS.find((x) => x.id === b.id)!;
      b.outer = { ...def.outer };
      b.inner = { ...def.inner };
      b.outer.nozzleDiameter = g.recommendedNozzle.outer;
      b.inner.nozzleDiameter = g.recommendedNozzle.inner;
      p.alpha = g.id === 'ng' ? 0.34 : 0.42;
      p.windSpeed = 0;
    },
  },
  {
    id: 'lift',
    name: '离焰·出口过快',
    target: 'lift',
    hint: '缩小火孔、加大喷嘴与压力，提高出口速度',
    apply: (b, g, p) => {
      b.outer.pattern = 'single';
      b.outer.holeDiameter = 1.0;
      b.outer.pitch = 4.2;
      b.outer.tilt = 0;
      b.outer.nozzleDiameter = g.id === 'ng' ? 1.55 : 1.25;
      b.inner.holeDiameter = 1.1;
      b.inner.nozzleDiameter = g.id === 'ng' ? 1.05 : 0.85;
      g.pressure = g.id === 'ng' ? 3200 : 3300;
      p.alpha = 0.85;
      p.windSpeed = 0;
    },
  },
  {
    id: 'flashback',
    name: '回火·低速窜火',
    target: 'flashback',
    hint: '大孔径、低压力、小喷嘴、高一次空气',
    apply: (b, g, p) => {
      b.outer.pattern = 'single';
      b.outer.holeDiameter = 2.7;
      b.outer.pitch = 7.5;
      b.outer.tilt = 0;
      b.outer.nozzleDiameter = 0.75;
      b.inner.holeDiameter = 2.2;
      b.inner.nozzleDiameter = 0.6;
      g.pressure = g.id === 'ng' ? 700 : 900;
      p.alpha = 0.95;
      p.windSpeed = 0;
    },
  },
  {
    id: 'wind',
    name: '侧风偏焰',
    target: 'wind',
    hint: '开启 5.5 m/s 侧风，观察体渲染偏斜与热图迁移',
    apply: (b, g, p) => {
      const def = DEFAULT_BURNERS.find((x) => x.id === b.id)!;
      b.outer = { ...def.outer };
      b.inner = { ...def.inner };
      b.outer.nozzleDiameter = g.recommendedNozzle.outer;
      b.inner.nozzleDiameter = g.recommendedNozzle.inner;
      p.alpha = g.defaultAlpha;
      p.windSpeed = 5.5;
      p.windAngle = 24;
    },
  },
];

export function cloneBurner(b: BurnerSpec): BurnerSpec {
  return { ...b, outer: { ...b.outer }, inner: { ...b.inner } };
}

export function cloneGas(g: GasSpec): GasSpec {
  return { ...g };
}

export function gasById(gases: GasSpec[], id: string): GasSpec {
  return gases.find((g) => g.id === id) ?? gases[0];
}

export function burnerById(burners: BurnerSpec[], id: string): BurnerSpec {
  return burners.find((b) => b.id === id) ?? burners[0];
}
