// ============================================================
// 燃气灶火焰仿真系统 —— 领域类型定义
// 所有仿真输入/输出均为可序列化的纯数据，保证 IndexedDB 持久化
// 与"同参数两次仿真结果完全一致"。
// ============================================================

/** 气源种类 */
export type GasKind = 'natural' | 'lpg';

/** 气源（天然气 / 液化石油气） */
export interface GasSource {
  id: string;
  name: string;          // 如 "天然气 12T"
  kind: GasKind;
  /** 低热值 MJ/m³（标准状态） */
  calorificValue: number;
  /** 额定供气压力 Pa（表压） */
  pressure: number;
  /** 标准状态密度 kg/m³ */
  density: number;
  /** 理论空气需要量 m³ 空气 / m³ 燃气 */
  stoichAir: number;
  /** 化学当量层流燃烧速度基准 cm/s（λ1=1 附近） */
  flameSpeed: number;
  /** 一次空气不足时黄焰敏感阈值（一次空气系数低于该值判黄焰） */
  yellowLambdaThreshold: number;
  /** 备注 */
  note: string;
  /** 内置种子数据标记 */
  builtin?: boolean;
}

/** 火孔排布环（内环 / 外环） */
export interface RingSpec {
  id: string;
  /** 环名称，如 "外环"、"内环" */
  name: string;
  /** 火孔中心分布圆半径 mm */
  radius: number;
  /** 火孔数量 */
  holeCount: number;
  /** 圆孔直径 mm（槽孔时为槽宽） */
  holeDiameter: number;
  /** 槽孔长度 mm（holeShape='slot' 时有效） */
  slotLength?: number;
  /** 孔型 */
  holeShape: 'round' | 'slot';
  /** 火孔轴线倾角 °，相对竖直方向；正值向外倾，负值向内倾 */
  tiltAngle: number;
  /** 是否启用该环 */
  enabled: boolean;
}

/** 炉头 */
export interface Burner {
  id: string;
  /** 炉头名称，如 "双环猛火炉头 R130" */
  name: string;
  /** 型号 */
  model: string;
  /** 炉头外径 mm */
  outerDiameter: number;
  /** 额定热负荷 kW（设计值，供参考） */
  ratedPower: number;
  /** 喷嘴孔径 mm：按气源种类分别配置（同一炉头换气源需换喷嘴） */
  nozzleMm: Record<GasKind, number>;
  /** 火孔环（至少内环+外环） */
  rings: RingSpec[];
  /** 备注 */
  note: string;
  builtin?: boolean;
}

/** 一次仿真运行参数（工况旋钮） */
export interface SimInput {
  burnerId: string;
  gasId: string;
  /** 一次空气系数 λ1（实际一次空气 / 理论一次空气），0.30 ~ 1.00 */
  primaryAirRatio: number;
  /** 火力档位 0.15 ~ 1.00（阀门开度，线性缩放流量） */
  powerLevel: number;
  /** 环境风速 m/s，0 ~ 8 */
  windSpeed: number;
  /** 风向 °（风吹向的方位角，0=+Z 方向，顺时针） */
  windDirection: number;
  /** 环境温度 ℃ */
  ambientTemp: number;
  /** 锅底直径 mm */
  potDiameter: number;
  /** 锅底距炉头火孔平面高度 mm */
  potGap: number;
}

/** 单环计算结果 */
export interface RingResult {
  ringId: string;
  ringName: string;
  /** 环半径 mm */
  radius: number;
  /** 火孔总通流面积 mm² */
  totalAreaMm2: number;
  /** 该环分配到的混合气体积流量 m³/s */
  mixFlow: number;
  /** 火孔出口速度 m/s */
  exitVelocity: number;
  /** 出口速度 cm/s */
  exitVelocityCmS: number;
  /** 该工况下有效层流燃烧速度 cm/s */
  flameSpeed: number;
  /** 速度/燃烧速度比 VR（离焰/回火核心指标） */
  velocityRatio: number;
  /** 锥孔本征锥高 mm */
  coneHeight: number;
  /** 计算火焰舌高度 mm（外焰可见高度） */
  flameHeight: number;
  /** 该环热功率 kW */
  heatPower: number;
  /** 单孔确定性高度系数（种子扰动 0.85~1.15 的均值代表） */
  heightJitter: number;
}

/** 工况状态码 */
export type ConditionCode = 'blue' | 'yellow' | 'lift' | 'flashback';

/** 工况判定结果 */
export interface ConditionVerdict {
  /** 主工况（按安全优先级：回火 > 离焰 > 黄焰 > 蓝焰） */
  primary: ConditionCode;
  /** 中文主标签 */
  label: string;
  /** 同时存在的现象标记 */
  flags: {
    yellow: boolean;
    lift: boolean;
    flashback: boolean;
    drift: boolean;
  };
  /** 各现象严重度 0..1 */
  severity: {
    yellow: number;
    lift: number;
    flashback: number;
    drift: number;
  };
  /** 规则判据trace：每条给出指标值、阈值、是否触发，供UI解释 */
  reasons: VerdictReason[];
  /** 最不利速度比（跨环 min/max） */
  vrMin: number;
  vrMax: number;
}

export interface VerdictReason {
  key: string;
  text: string;
  metric: string;
  value: number;
  threshold: number;
  triggered: boolean;
  severity: number;
}

/** 火焰视觉参数（渲染器与2D绘制共用，保证所见即所算） */
export interface FlameVisual {
  /** 外焰高度 mm（取外环） */
  outerHeight: number;
  /** 内焰高度 mm（取内环） */
  innerHeight: number;
  /** 黄焰因子 0..1（0=纯净蓝焰，1=重度黄焰） */
  yellowFactor: number;
  /** 离焰抬升间隙 mm（火孔平面到焰根） */
  liftGap: number;
  /** 回火回退深度 mm（焰根进入炉头） */
  flashbackDepth: number;
  /** 焰尖风偏位移 mm */
  tipDriftMm: number;
  /** 风偏方向单位向量 [x, z] */
  windVec: [number, number];
  /** 闪烁强度 0..1 */
  flicker: number;
  /** 综合燃烧品质 0..1（1=最佳） */
  combustionQuality: number;
}

/** 完整仿真结果（纯数据，可序列化入库） */
export interface SimResult {
  /** 结果指纹：canonical 参数 + 关键输出的 FNV 哈希，用于复现校验 */
  fingerprint: string;
  /** 输入回显（含解析后的炉头/气源快照关键值） */
  input: SimInput;
  gas: {
    id: string;
    name: string;
    kind: GasKind;
    calorificValue: number;
    pressure: number;
    density: number;
    stoichAir: number;
    flameSpeed: number;
    yellowLambdaThreshold: number;
  };
  burner: {
    id: string;
    name: string;
    model: string;
    outerDiameter: number;
    ratedPower: number;
    nozzleMm: Record<GasKind, number>;
    rings: RingSpec[];
  };
  /** 喷嘴燃气流量 m³/s */
  gasFlow: number;
  /** 喷嘴出口流速 m/s */
  nozzleVelocity: number;
  /** 实际热负荷 kW */
  heatPower: number;
  /** 一次空气量 m³/s */
  primaryAirFlow: number;
  /** 一次混合气量 m³/s */
  mixFlowTotal: number;
  /** 火孔面热流密度 kW/m² */
  portHeatFlux: number;
  /** 各环结果 */
  rings: RingResult[];
  /** 工况判定 */
  verdict: ConditionVerdict;
  /** 视觉参数 */
  visual: FlameVisual;
  /** 锅底受热结果 */
  heat: HeatResult;
  /** 模型版本（参数模型演进时区分） */
  modelVersion: string;
  /** 仿真计算时间戳（仅记录用，不参与指纹） */
  computedAt?: number;
}

// ---------------- 锅底受热 ----------------

export interface HeatGrid {
  /** 网格边长（格点数 N×N） */
  size: number;
  /** 域边长 mm（= 锅底直径） */
  domainMm: number;
  /** 行优先热流密度 kW/m²，长度 size*size */
  flux: Float32Array;
  /** 坐标（mm，相对锅底中心），长度 size */
  coords: Float32Array;
}

export interface RadialProfile {
  /** 半径 mm（0..potDiameter/2） */
  r: number[];
  /** 周向平均热流 kW/m² */
  mean: number[];
  /** 迎风侧（逆风? 定义为风来向一侧）平均 */
  upwind: number[];
  /** 下风侧平均 */
  downwind: number[];
}

export interface HeatResult {
  grid: HeatGrid;
  profile: RadialProfile;
  /** 到达锅底的总热功率 kW（网格积分） */
  potReceivedPower: number;
  /** 估计热效率 0..1 */
  efficiency: number;
  /** 效率等级标签 */
  efficiencyGrade: string;
  /** 最高热流密度 kW/m² */
  maxFlux: number;
  /** 平均热流密度 kW/m² */
  meanFlux: number;
  /** 热点相对锅底中心偏移 mm */
  hotSpotOffset: number;
  /** 热分布不均匀度（变异系数） */
  uniformityCv: number;
  /** 各环沉积功率 kW */
  ringDeposit: number[];
  /** 燃烧完全度（黄焰/回火/离焰折减） */
  combustionEfficiency: number;
}

// ---------------- 试验记录 ----------------

export interface ExperimentRecord {
  id: string;
  /** 记录名称，如 "R130+天然气 λ0.52 黄焰" */
  title: string;
  createdAt: number;
  /** 操作员/备注 */
  note: string;
  /** 完整仿真结果（含参数快照） */
  result: SimResult;
  /** 实测照片 Blob 不在结构化字段；照片单独存 photos 表，用 photoId 关联 */
  photoId?: string;
  /** 合成/上传照片的来源标记 */
  photoKind?: 'synthetic' | 'uploaded' | 'none';
  /** 标签 */
  tags: string[];
}

export interface PhotoAsset {
  id: string;
  recordId: string;
  /** 图片 Blob（jpeg/png） */
  blob: Blob;
  kind: 'synthetic' | 'uploaded';
  width: number;
  height: number;
  createdAt: number;
}

/** 全局设置/选择状态（localStorage 持久化） */
export interface SessionState {
  burnerId: string;
  gasId: string;
  input: Omit<SimInput, 'burnerId' | 'gasId'>;
  /** 叠加对比对齐参数 */
  overlay: OverlayAlign;
}

export interface OverlayAlign {
  offsetX: number; // 相对画布宽度比例 -0.2..0.2
  offsetY: number; // 相对画布高度比例
  scale: number;   // 0.6..1.8
  opacity: number; // 0..1 照片不透明度
  blend: GlobalCompositeOperation;
  showOutline: boolean;
  outlineOpacity: number;
}
