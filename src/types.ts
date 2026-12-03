// ============ 领域模型 ============

/** 炉头火焰工况 */
export type FlameCondition = 'normal' | 'yellow' | 'liftoff' | 'flashback';

/** 火孔环（内环 / 外环） */
export interface PortRing {
  id: string;
  /** 环名称 */
  name: string;
  /** 环半径 mm */
  radius: number;
  /** 火孔直径 mm */
  portDiameter: number;
  /** 火孔数量 */
  portCount: number;
  /** 相邻火孔中心间距 mm（由孔径/数量/半径派生，可被覆盖） */
  spacing: number;
  /** 火孔倾角 rad，0 = 垂直向上，正值向外倾斜 */
  tiltRad: number;
  /** 该环占总热负荷比例 0..1，内外环之和应为 1 */
  heatShare: number;
}

/** 炉头 */
export interface Burner {
  id: string;
  name: string;
  model: string;
  /** 额定热负荷 kW */
  heatInput: number;
  /** 内环喷嘴直径 mm */
  innerNozzleDiameter: number;
  /** 外环喷嘴直径 mm */
  outerNozzleDiameter: number;
  rings: PortRing[];
  createdAt: number;
  remark?: string;
}

/** 气源 */
export interface GasSource {
  id: string;
  name: string;
  /** 代号，如 12T / 20Y */
  code: string;
  /** 热值 MJ/m³ */
  calorificValue: number;
  /** 额定供气压力 Pa */
  pressure: number;
  /** 基准层流燃烧速度 m/s */
  burningVelocity: number;
  /** 理论空气量 m³(空气)/m³(燃气)，0 表示由热值推算 */
  stoichAir: number;
  createdAt: number;
  remark?: string;
}

/** 火孔布置（一次试验的一版布置，可基于炉头环修改） */
export interface PortLayout {
  id: string;
  name: string;
  burnerId: string;
  rings: PortRing[];
  updatedAt: number;
}

/** 试验输入参数 */
export interface ExperimentInput {
  burnerId: string;
  gasId: string;
  layoutId: string;
  /** 一次空气系数（一次空气比）0..1 */
  primaryAirRatio: number;
  /** 环境风速 m/s，0 = 无风 */
  windSpeed: number;
  /** 风向 rad（世界坐标，0 = +X） */
  windDirection: number;
  /** 锅底距火孔高度 mm */
  potDistance: number;
  /** 热负荷覆盖值 kW，undefined 使用炉头额定值 */
  heatInputOverride?: number;
}

/** 单环仿真结果 */
export interface RingResult {
  ringId: string;
  name: string;
  radius: number;
  portDiameter: number;
  portCount: number;
  /** 火孔总截面积 mm² */
  totalPortArea: number;
  /** 火孔出口流速 m/s */
  exitVelocity: number;
  /** 该工况下层流燃烧速度 m/s */
  burningVelocity: number;
  /** 回火临界流速 m/s */
  flashbackLimit: number;
  /** 离焰临界流速 m/s */
  liftoffLimit: number;
  /** 火焰高度 mm（附着时） */
  flameHeight: number;
  /** 离焰间隙 mm */
  liftoffGap: number;
  /** 黄焰指数 0..1+ */
  yellowIndex: number;
  condition: FlameCondition;
}

/** 锅底热流采样点 */
export interface HeatSample {
  x: number;
  y: number;
  /** 热流密度 kW/m² */
  flux: number;
}

/** 仿真结果（输入参数的纯函数，带模型版本号） */
export interface SimulationResult {
  modelVersion: string;
  /** 参数指纹：相同输入 + 相同模型 => 相同指纹 */
  fingerprint: string;
  condition: FlameCondition;
  rings: RingResult[];
  /** 合成工况（取最恶劣环） */
  yellowIndex: number;
  /** 火焰整体倾角 tan(θ) */
  tiltTan: number;
  /** 估算热效率 0..1 */
  efficiency: number;
  /** 有效受热功率 kW */
  usefulHeat: number;
  /** 热输入 kW */
  heatInput: number;
  /** 热流图网格边长（采样数） */
  gridSize: number;
  /** 网格覆盖半径 mm */
  gridRadius: number;
  heatMap: HeatSample[];
  /** 峰值热流 kW/m² */
  peakFlux: number;
  /** 渲染用确定性种子 */
  renderSeed: number;
}

/** 实测照片引用 */
export interface PhotoRef {
  id: string;
  name: string;
  /** data:image/... base64 */
  dataUrl: string;
  /** 叠加透明度 */
  opacity: number;
  /** 缩放 */
  scale: number;
  /** 平移 X mm */
  offsetX: number;
  /** 平移 Y mm */
  offsetY: number;
}

/** 试验记录 */
export interface ExperimentRecord {
  id: string;
  name: string;
  input: ExperimentInput;
  /** 输入参数的快照（炉头/气源/布置冗余存储，保证历史记录可复现） */
  snapshot: {
    burner: Burner;
    gas: GasSource;
    layout: PortLayout;
  };
  result: SimulationResult;
  photos: PhotoRef[];
  createdAt: number;
  note?: string;
}

/** 数据库整体结构版本 */
export interface DbShape {
  burners: Burner[];
  gases: GasSource[];
  layouts: PortLayout[];
  records: ExperimentRecord[];
}
