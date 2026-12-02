// 领域模型类型定义 —— 燃气灶火焰仿真与检测系统

/** 工况（火焰形态）分类 */
export type Regime = 'blue' | 'yellow' | 'lift' | 'flashback';

export const REGIME_META: Record<
  Regime,
  { label: string; short: string; color: string; desc: string; priority: number }
> = {
  flashback: {
    label: '回火',
    short: '回火',
    color: '#f43f5e',
    desc: '火孔出口混合气速度低于火焰传播速度，火焰缩回火孔内部，有烧坏炉头与爆燃风险。',
    priority: 4,
  },
  lift: {
    label: '离焰',
    short: '离焰',
    color: '#fb923c',
    desc: '火孔出口气流速度过高或受横风扰动，火焰根部脱离火孔，严重时熄火。',
    priority: 3,
  },
  yellow: {
    label: '黄焰',
    short: '黄焰',
    color: '#facc15',
    desc: '一次空气不足，燃气不完全燃烧析出碳粒，火焰发黄冒烟，CO 升高、热效率下降。',
    priority: 2,
  },
  blue: {
    label: '稳定蓝焰',
    short: '蓝焰',
    color: '#38bdf8',
    desc: '一次空气配比合适，火焰呈蓝色、内外焰清晰、根部稳定，燃烧充分。',
    priority: 1,
  },
};

export type RingId = 'outer' | 'inner';

/** 单个火孔环（内环 / 外环）的几何与布置参数，单位见字段名 */
export interface RingSpec {
  id: RingId;
  label: string;
  /** 火孔环中心圆半径 mm（炉头按内外环和尺寸建立） */
  radiusMm: number;
  /** 环管（分火器）径向宽度 mm，用于建模与示意 */
  widthMm: number;
  /** 每排火孔数量 */
  holeCount: number;
  /** 火孔直径 mm */
  holeDiameterMm: number;
  /** 排数：1 单排 / 2 双排交错 */
  rows: 1 | 2;
  /** 火孔倾角 deg：0 垂直向上，正值向外倾，负值向内倾 */
  tiltDeg: number;
  /** 该环是否启用 */
  enabled: boolean;
  /** 配套喷嘴（引射器喷嘴）孔径 mm，按气源种类分别匹配 */
  injectorByGas: Record<GasKind, number>;
}

/** 炉头 */
export interface Burner {
  id: string;
  name: string;
  model: string;
  desc: string;
  /** 炉头本体外径 mm（不含锅架） */
  bodyRadiusMm: number;
  outer: RingSpec;
  inner: RingSpec;
  builtin?: boolean;
}

export type GasKind = 'natural' | 'lpg' | 'custom';

/** 气源 */
export interface GasSource {
  id: string;
  name: string;
  kind: GasKind;
  /** 低热值 MJ/m³ */
  calorificValue: number;
  /** 供气压力 kPa（表压） */
  pressureKpa: number;
  /** 标准状态密度 kg/m³ */
  densityKgM3: number;
  /** 理论空气量 m³ 空气 / m³ 燃气 */
  stoichAir: number;
  /** 化学计量附近层流火焰速度 m/s */
  flameSpeedMs: number;
  /** 火孔淬熄直径参考 mm（越小越不易回火） */
  quenchMm: number;
  builtin?: boolean;
}

/** 仿真输入参数（可序列化快照） */
export interface SimParams {
  burner: Burner;
  gas: GasSource;
  /** 一次空气系数 α（一次空气量 / 理论空气量） */
  primaryAir: number;
  /** 横风风速 m/s */
  windSpeed: number;
  /** 风向角度 deg，0 = 世界坐标 +X 方向，逆时针 */
  windDirDeg: number;
  /** 锅底距火孔平面高度 mm */
  potHeightMm: number;
  /** 锅底半径 mm */
  potRadiusMm: number;
  /** 视觉/数据随机种子（同参数同种子 => 同结果） */
  seed: number;
}

/** 单环计算结果 */
export interface RingResult {
  id: RingId;
  label: string;
  enabled: boolean;
  /** 火孔总数（含排数） */
  holeTotal: number;
  /** 总开孔面积 mm² */
  holeAreaMm2: number;
  /** 相邻火孔弧距 mm */
  pitchMm: number;
  /** 喷嘴流量 m³/s */
  gasFlowM3s: number;
  /** 燃气流量 m³/h */
  gasFlowM3h: number;
  /** 该环热功率 kW */
  powerKw: number;
  /** 火孔出口混合气平均速度 m/s */
  mixVelocityMs: number;
  /** 一次混合气当量比 φ = 1/α */
  equivalenceRatio: number;
  /** 有效锚定火焰速度 m/s（富氧? 富燃扩散锚定修正后） */
  anchorSpeedMs: number;
  /** 回火临界速度 m/s */
  backVelocityMs: number;
  /** 离焰临界速度 m/s（含孔径淬熄/持焰修正） */
  liftVelocityMs: number;
  /** 三类风险分 0..1+（>阈值即触发） */
  yellowRisk: number;
  flashRisk: number;
  liftRisk: number;
  /** 该环工况 */
  regime: Regime;
  /** 外焰（整体火焰）高度 mm，自火孔平面起 */
  outerHeightMm: number;
  /** 内焰（蓝色锥）高度 mm */
  innerHeightMm: number;
  /** 黄焰混合系数 0（全蓝）..1（全黄） */
  yellowMix: number;
  /** 估计火焰温度 ℃ */
  flameTempC: number;
  /** 风致焰尖偏移 mm（世界 xz） */
  bendXMm: number;
  bendZMm: number;
  /** 离焰时根部抬升间隙 mm */
  liftGapMm: number;
  /** 倾角导致的焰心径向偏移 mm（到锅底平面） */
  tiltOffsetMm: number;
}

/** 锅底热流场 */
export interface HeatField {
  /** 网格边长点数 */
  resolution: number;
  /** 场覆盖半径 mm（= potRadiusMm） */
  extentMm: number;
  /** 热流密度 kW/m²，长度 resolution²，行优先（y 行） */
  q: number[];
  /** 径向剖面：半径 mm 与平均热流 kW/m² */
  radial: { rMm: number; qKwM2: number }[];
  maxKwM2: number;
  meanKwM2: number;
  /** 不均匀度 CV（标准差/均值） */
  uniformityCv: number;
  /** 峰值所在半径 mm */
  peakRadiusMm: number;
  /** 锅底接收功率 kW */
  potPowerKw: number;
}

/** 效率因子分解 */
export interface EfficiencyBreakdown {
  base: number;
  regimeFactor: number;
  airFactor: number;
  distanceFactor: number;
  windFactor: number;
  coverageFactor: number;
  /** 综合估计热效率 0..1 */
  eta: number;
}

/** 完整仿真结果（纯函数输出，可结构化克隆存储） */
export interface SimulationResult {
  /** 参数规范化哈希，用于确定性复核 */
  hash: string;
  createdAt: number;
  rings: RingResult[];
  /** 综合工况（按安全优先级 + 风险阈值判定） */
  regime: Regime;
  /** 是否同时存在多种异常（组合工况） */
  combined: Regime[];
  /** 工况判定依据文字 */
  verdict: string;
  /** 总燃气流量 m³/h */
  totalGasFlowM3h: number;
  /** 输入热功率 kW */
  totalPowerKw: number;
  heat: HeatField;
  efficiency: EfficiencyBreakdown;
  /** 整炉代表火焰参数（外环为主） */
  flame: {
    outerHeightMm: number;
    innerHeightMm: number;
    yellowMix: number;
    flameTempC: number;
    bendXMm: number;
    bendZMm: number;
    liftGapMm: number;
  };
  /** 模型版本，参数/公式变更时递增 */
  modelVersion: string;
}

/** 试验记录（IndexedDB 文档） */
export interface ExperimentRecord {
  id: string;
  name: string;
  createdAt: number;
  scenario?: string;
  builtinSeed?: boolean;
  params: SimParams;
  result: SimulationResult;
  /** 列表缩略图 dataURL（Canvas2D 离屏渲染） */
  thumbDataUrl?: string;
  /** 实测照片 Blob（合成标定照片或用户上传） */
  photoBlob?: Blob;
  photoName?: string;
  photoKind?: 'synthetic' | 'upload';
  note?: string;
  tags?: string[];
}

/** 照片火焰检测结果 */
export interface PhotoDetection {
  width: number;
  height: number;
  /** 火焰掩膜（1=火焰像素），长度 width*height */
  mask: Uint8ClampedArray | null;
  /** 每像素类别：0 非火焰，1 蓝焰，2 黄/橙焰 */
  maskKind: Uint8Array | null;
  bbox: { x: number; y: number; w: number; h: number } | null;
  flamePixelCount: number;
  blueCount: number;
  yellowCount: number;
  blueRatio: number;
  yellowRatio: number;
  centroid: { x: number; y: number } | null;
  /** 检测工况推断（仅颜色维度：蓝焰/黄焰） */
  inferredRegime: Regime | null;
}
