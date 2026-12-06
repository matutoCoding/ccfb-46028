/**
 * 全局数据模型 —— 所有持久化对象与仿真结果的类型定义。
 * 单位约定: 长度 mm, 压力 Pa, 热值 MJ/Nm³, 流量 Nm³/s(标态), 温度 ℃。
 */

/** 火孔排布中的环带(内环 / 外环) */
export interface PortRing {
  id: string;
  /** 所属炉头环: inner | outer */
  zone: 'inner' | 'outer';
  /** 火孔直径 mm */
  diameter: number;
  /** 相邻火孔中心距(节距) mm */
  pitch: number;
  /** 火孔轴线相对垂直方向的倾角 °, 0 = 竖直向外 */
  tilt: number;
  /** 该环火孔中心所在半径 mm(可由炉头尺寸约束,默认取环带中径) */
  radius: number;
  /** 火孔数量(由周长/节距推算,可手动覆盖; null 表示自动) */
  countOverride: number | null;
}

/** 炉头: 内外环尺寸 */
export interface Burner {
  id: string;
  name: string;
  /** 内环火盖直径 mm */
  innerDiameter: number;
  /** 内环火盖宽度 mm(火孔分布环带宽度) */
  innerBandWidth: number;
  /** 外环火盖外径 mm */
  outerDiameter: number;
  /** 外环火盖宽度 mm */
  outerBandWidth: number;
  /** 火盖厚度 mm */
  capThickness: number;
  /** 备注 */
  note: string;
  createdAt: number;
  updatedAt: number;
}

/** 气源 */
export interface GasSource {
  id: string;
  name: string;
  /** 天然气 | 液化石油气 | 人工煤气(预留) */
  kind: 'NG' | 'LPG' | 'MG';
  /** 低位热值 MJ/Nm³ */
  calorificValue: number;
  /** 相对密度(空气=1) */
  relativeDensity: number;
  /** 额定供气压力 Pa */
  ratedPressure: number;
  /** 理论空气需要量 Nm³空气/Nm³燃气 */
  stoichAir: number;
  /** 黄焰极限一次空气系数(低于此值出现黄焰) */
  yellowTipAlpha: number;
  note: string;
  createdAt: number;
  updatedAt: number;
}

/** 一套完整火孔布置方案 */
export interface PortLayout {
  id: string;
  name: string;
  burnerId: string;
  rings: PortRing[];
  createdAt: number;
  updatedAt: number;
}

/** 火焰工况类别 */
export type FlameRegime = 'blue' | 'yellow' | 'lift' | 'flashback';

/** 一次仿真的输入参数(决定种子与全部结果, 可完整复现) */
export interface SimInput {
  layoutId: string;
  burnerId: string;
  gasId: string;
  /** 一次空气系数 α (一次空气量/理论空气量) */
  primaryAlpha: number;
  /** 额定热负荷 kW */
  heatInput: number;
  /** 环境风速 m/s (0 = 无风) */
  windSpeed: number;
  /** 风向角 °, 0 = +X 方向, 逆时针 */
  windDirection: number;
  /** 锅底距火孔高度 mm */
  potHeight: number;
  /** 锅底直径 mm */
  potDiameter: number;
}

/** 单环带计算结果 */
export interface RingResult {
  ringId: string;
  zone: 'inner' | 'outer';
  portCount: number;
  portArea: number; // mm² 单孔
  totalArea: number; // mm²
  /** 火孔出口流速 m/s */
  jetVelocity: number;
  /** 层流火焰传播速度 m/s */
  flameSpeed: number;
  /** 火焰高度 mm */
  flameHeight: number;
  /** 该环判定工况 */
  regime: FlameRegime;
  /** 判定裕度: 离焰/回火时为越限程度, 正常时为安全余量 */
  margin: number;
}

/** 锅底热流采样 */
export interface HeatMapResult {
  /** 网格边长(正方形 N×N) */
  grid: number;
  /** 物理直径覆盖范围 mm */
  diameterMM: number;
  /** 行优先热流密度 kW/m², 长度 grid*grid */
  flux: number[];
  /** 平均入射热流 kW/m² */
  meanFlux: number;
  /** 峰值热流 kW/m² */
  peakFlux: number;
  /** 估算热效率 0..1 */
  efficiency: number;
  /** 有效受热功率 kW */
  absorbedKW: number;
}

/** 仿真完整结果(纯数据, 不依赖 Date/Math.random, 同输入必同输出) */
export interface SimResult {
  regime: FlameRegime;
  /** 各环带结果 */
  rings: RingResult[];
  /** 总体火焰高度 mm(取最高环) */
  flameHeight: number;
  /** 火焰主色 RGB 0..1(黄焰偏橙、蓝焰偏蓝) */
  flameColor: [number, number, number];
  /** 内焰(锥)高度 mm */
  innerConeHeight: number;
  /** 黄焰指数 0..1, >0 表示碳析发光占比 */
  sootIndex: number;
  /** 离焰指数 0..1 */
  liftIndex: number;
  /** 回火指数 0..1 */
  flashbackIndex: number;
  /** 燃气流量 Nm³/s */
  gasFlow: number;
  /** 一次空气流量 Nm³/s */
  primaryAirFlow: number;
  /** 混合物流速(火孔出口) m/s 加权 */
  mixtureVelocity: number;
  heat: HeatMapResult;
  /** 体素场参数(供渲染器重建, 避免存大块数据) */
  field: {
    resX: number;
    resY: number;
    resZ: number;
    sizeMM: [number, number, number];
    seed: number;
  };
  /** 判定依据的人类可读说明 */
  reasons: string[];
}

/** 试验记录(IndexedDB 主对象) */
export interface Experiment {
  id: string;
  name: string;
  input: SimInput;
  result: SimResult;
  /** 实测照片 dataURL, 可空 */
  photoDataUrl?: string;
  /** 叠加对齐参数 */
  overlay?: {
    /** 照片不透明度 0..1 */
    opacity: number;
    /** 照片缩放 */
    scale: number;
    /** 照片水平/垂直偏移 mm */
    offsetX: number;
    offsetY: number;
  };
  /** 人工评价 */
  rating: 'good' | 'acceptable' | 'bad' | '';
  note: string;
  tags: string[];
  createdAt: number;
}

export const REGIME_LABEL: Record<FlameRegime, string> = {
  blue: '蓝焰(正常)',
  yellow: '黄焰(不完全燃烧)',
  lift: '离焰/脱火',
  flashback: '回火',
};

export const REGIME_BADGE_CLASS: Record<FlameRegime, string> = {
  blue: 'blue',
  yellow: 'yellow',
  lift: 'lift',
  flashback: 'flash',
};

export const RATING_LABEL: Record<Experiment['rating'], string> = {
  good: '合格',
  acceptable: '可接受',
  bad: '不合格',
  '': '未评价',
};
