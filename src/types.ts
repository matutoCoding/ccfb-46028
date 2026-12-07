/**
 * 全局领域模型 —— 燃气灶火焰仿真系统
 * 所有长度在存储层统一用毫米(mm)，进入物理/渲染层前转米(m)。
 */

/** 气源 */
export interface GasSource {
  id: string;
  name: string;
  /** 基准热值，单位 MJ/m³（标态） */
  calorificValue: number;
  /** 相对密度（相对空气，空气=1） */
  relativeDensity: number;
  /** 额定供气压力，单位 Pa */
  pressure: number;
  /** 喷嘴流量系数 Cd，无量纲，通常 0.82~0.95 */
  nozzleDischarge: number;
  /** 化学计量一次空气需求量（m³ 空气 / m³ 燃气） */
  stoichAir: number;
  /** 燃气-空气混合物层流燃烧速度基准，单位 m/s */
  laminarSpeedBase: number;
  /** 黄焰倾向系数 0~1，越大越易黄焰（含碳量越高越大） */
  yellowProne: number;
  /** 备注 */
  note?: string;
}

/** 单个火孔环（内环/外环）的几何定义 */
export interface BurnerRing {
  id: string;
  /** 环名称：内环 / 外环 */
  name: string;
  /** 环中心半径，mm */
  radius: number;
  /** 单孔孔径，mm */
  portDiameter: number;
  /** 孔间距（相邻孔中心弧长），mm；0 或留空表示自动均布 */
  portSpacing: number;
  /** 火孔倾角，度，0=竖直，正值向外倾斜 */
  tilt: number;
  /** 火孔数量（由孔距/周长计算，也可手动覆盖）；0 表示自动 */
  portCount: number;
  /** 该环是否启用 */
  enabled: boolean;
}

/** 炉头 */
export interface Burner {
  id: string;
  name: string;
  /** 炉头总外径，mm */
  outerDiameter: number;
  /** 喷嘴直径，mm */
  nozzleDiameter: number;
  /** 额定热负荷，kW */
  ratedLoad: number;
  rings: BurnerRing[];
  note?: string;
}

/** 火孔布置（一次试验的可编辑快照，源自炉头） */
export interface PortLayout {
  burnerId: string;
  rings: BurnerRing[];
}

/** 火焰工况 */
export type FlameRegime =
  | 'normal-blue'   // 正常蓝焰
  | 'yellow'        // 黄焰
  | 'lift'          // 离焰
  | 'flashback';    // 回火

/** 仿真输入工况 */
export interface SimParams {
  burnerId: string;
  gasId: string;
  layout: PortLayout;
  /** 一次空气比 α（实际一次空气量 / 理论空气需求量），通常 0.4~1.2 */
  primaryAirRatio: number;
  /** 实际供气压力，Pa（默认取气源额定压力） */
  supplyPressure: number;
  /** 环境风速，m/s（0~3） */
  windSpeed: number;
  /** 风向（水平面角度，度，0=+X 方向） */
  windDirection: number;
  /** 锅底高度（火孔面到锅底），mm；0 表示不放锅 */
  potHeight: number;
  /** 锅底面有效直径，mm */
  potDiameter: number;
  /** 体积噪声种子（同参数必须相同 → 确定性） */
  seed: number;
}

/** 单环的诊断输出 */
export interface RingDiagnostic {
  ringId: string;
  ringName: string;
  portCount: number;
  /** 火孔总截面积，mm² */
  totalArea: number;
  /** 火孔出口混合气流速，m/s */
  exitVelocity: number;
  /** 层流燃烧速度，m/s */
  laminarSpeed: number;
  /** 速度比 v/Sl */
  velocityRatio: number;
  /** 该环判定工况 */
  regime: FlameRegime;
  /** 内焰锥高度，mm */
  innerConeHeight: number;
}

/** 仿真结果（纯数据，可序列化存 IndexedDB） */
export interface SimResult {
  /** 输入参数的确定性哈希，复现性自检用 */
  paramsHash: number;
  /** 燃气流量，m³/h（标态） */
  gasFlow: number;
  /** 实际热负荷，kW */
  actualLoad: number;
  /** 一次空气量，m³/h */
  primaryAirFlow: number;
  /** 混合气体积流量，m³/h */
  mixtureFlow: number;
  /** 整体工况（取最严重环） */
  regime: FlameRegime;
  /** 各工况安全裕度指标 */
  metrics: {
    /** 离焰指数 v/(kl*Sl)，>1 离焰 */
    liftIndex: number;
    /** 回火指数 Sl/(kf*v)，>1 回火 */
    flashbackIndex: number;
    /** 黄焰指数，>1 黄焰 */
    yellowIndex: number;
  };
  /** 综合外焰高度，mm */
  flameHeight: number;
  /** 火焰在风速下的横向偏移，mm */
  flameTilt: number;
  /** 火焰颜色描述（用于体渲染调色与报告） */
  color: { r: number; g: number; b: number; label: string };
  /** 各环诊断 */
  rings: RingDiagnostic[];
  /** 锅底热流分布（径向，中心→外缘归一化采样 64 点），单位 kW/m² */
  heatProfile: number[];
  /** 平均热流密度，kW/m² */
  avgHeatFlux: number;
  /** 峰值热流密度，kW/m² */
  peakHeatFlux: number;
  /** 估算热效率，0~1 */
  thermalEfficiency: number;
  /** 有效受热功率，kW */
  absorbedPower: number;
  /** 判定说明（人话） */
  verdict: string;
}

/** 试验记录 */
export interface ExperimentRecord {
  id: string;
  name: string;
  createdAt: number;
  params: SimParams;
  result: SimResult;
  /** 实测照片（dataURL，可空） */
  photo?: {
    dataUrl: string;
    /** 拍摄参数备注 */
    note?: string;
  };
  /** 与实测对比的结论备注 */
  compareNote?: string;
  tags: string[];
}

/** 体渲染运行时统计 */
export interface RenderStats {
  fps: number;
  frameMs: number;
  resolutionScale: number;
  gpuAvailable: boolean;
}
