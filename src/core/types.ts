// ============================================================
// 燃气灶火焰仿真系统 —— 核心数据类型
// 所有仿真计算均为纯函数：相同参数 => 相同结果（无随机、无时钟）
// ============================================================

export type GasId = 'ng' | 'lpg';

/** 气源规格（天然气 / 液化气，热值、压力可录入修改） */
export interface GasSpec {
  id: GasId;
  name: string;
  category: string; // 燃气类别，如 12T / 20Y
  /** 低热值 MJ/m³ */
  calorific: number;
  /** 额定供气压力 Pa */
  pressure: number;
  /** 标准状态密度 kg/m³ */
  density: number;
  /** 理论空气量 m³ 空气 / m³ 燃气 */
  stoichAir: number;
  /** 淬熄直径 mm（火孔大于该值时火焰易于窜入） */
  quenchDiameter: number;
  /** 基准层流燃烧速度 m/s（化学当量附近） */
  flameSpeed0: number;
  /** 黄焰临界一次空气系数：α 低于此值判定黄焰 */
  yellowLambda: number;
  /** 默认一次空气系数（切换该气源时的推荐值） */
  defaultAlpha: number;
  /** 推荐喷嘴孔径 mm（按额定热负荷标定） */
  recommendedNozzle: { outer: number; inner: number };
  note: string;
}

export type RingId = 'outer' | 'inner';
export type PortPattern = 'single' | 'double';

/** 单个环（内/外环）的火孔布置与喷嘴参数 */
export interface RingLayout {
  pattern: PortPattern;
  /** 火孔直径 mm */
  holeDiameter: number;
  /** 孔距（弧向间距）mm */
  pitch: number;
  /** 火孔倾角：相对竖直方向向外倾斜的角度 ° */
  tilt: number;
  /** 喷嘴孔径 mm（引射器前的燃气喷嘴） */
  nozzleDiameter: number;
}

/** 炉头规格：按内/外环 + 尺寸建立 */
export interface BurnerSpec {
  id: string;
  name: string;
  short: string;
  desc: string;
  /** 外环火孔中心圆半径 mm */
  outerRadius: number;
  /** 内环火孔中心圆半径 mm */
  innerRadius: number;
  /** 火盖外径 mm（仅用于绘图） */
  capOuterDiameter: number;
  /** 火盖内径 mm */
  capInnerDiameter: number;
  outer: RingLayout;
  inner: RingLayout;
}

/** 完整工况参数（可序列化、可快照存入 IndexedDB） */
export interface ProjectParams {
  burnerId: string;
  gasId: GasId;
  /** 一次空气系数 α（实际一次空气 / 理论空气） */
  alpha: number;
  /** 环境风速 m/s */
  windSpeed: number;
  /** 风向 °：0 = 屏幕向右(+x)，90 = 朝向相机(+z) */
  windAngle: number;
  /** 锅底半径 mm */
  potRadius: number;
  /** 锅架高度：火孔平面到锅底的距离 mm */
  potHeight: number;
  /** 渲染质量档 */
  quality: RenderQuality;
}

export type RenderQuality = 'low' | 'medium' | 'high';

/** 工况类型：蓝焰稳定 / 黄焰 / 离焰 / 回火 */
export type Regime = 'blue' | 'yellow' | 'lift' | 'flashback';

export interface CheckItem {
  key: string;
  label: string;
  /** true = 处于安全/正常区间 */
  pass: boolean;
  /** 是否参与最终工况判定 */
  critical?: boolean;
  detail: string;
}

export interface RingResult {
  ring: RingId;
  ringName: string;
  radius: number;
  /** 实际火孔总数 */
  holeCount: number;
  /** 总开孔面积 mm² */
  portAreaMM2: number;
  /** 单孔面积 mm² */
  holeAreaMM2: number;
  /** 燃气流量 m³/s（喷嘴孔口流量） */
  gasFlow: number;
  /** 燃气流量 m³/h */
  gasFlowMH: number;
  /** 该环热功率 kW */
  powerKW: number;
  /** 火孔出口混合气速度 m/s */
  exitVelocity: number;
  /** 有效火焰传播速度 m/s */
  flameSpeed: number;
  /** 出口速度 / 火焰速度 —— 稳定判据核心比值 */
  stabilityRatio: number;
  /** 回火指数 = sEff·KFlash / vExit，≥1 判定回火 */
  flashIndex: number;
  /** 离焰指数 = vExit / (sAnchor·KLift)，≥1 判定离焰 */
  liftIndex: number;
  /** 黄焰指数 0..1（越大越黄） */
  yellowIndex: number;
  /** 该环判定工况 */
  regime: Regime;
  /** 判定依据（人读） */
  reasons: string[];
  /** 外焰高度 mm */
  flameHeight: number;
  /** 内焰锥高度 mm */
  innerHeight: number;
  /** 离焰抬升间隙 mm */
  liftGap: number;
  /** 风/倾角导致的焰尖水平位移 mm（世界坐标 x,z 分量） */
  bendX: number;
  bendZ: number;
  /** 火焰偏斜角 °（相对竖直） */
  deflectDeg: number;
  /** 锅底平面上的冲击环半径 mm */
  impingementRadius: number;
  /** 颜色参数（供渲染器） */
  palette: FlamePalette;
  /** 体积密度/亮度倍率 */
  intensity: number;
  /** 燃烧完全度 0..1 */
  completeness: number;
  /** 锅底捕获率 0..1 */
  capture: number;
  /** 到达锅底的功率 kW */
  potPowerKW: number;
}

export interface FlamePalette {
  /** 内焰核心色 */
  core: [number, number, number];
  /** 内焰锥色 */
  inner: [number, number, number];
  /** 外焰主体色 */
  outer: [number, number, number];
  /** 焰尖色 */
  tip: [number, number, number];
  /** 辉光色 */
  glow: [number, number, number];
  /** 黄焰混合量 0..1（WGSL / Canvas2D 共用） */
  yellowMix: number;
  /** 回火量 0..1 */
  flashMix: number;
  /** 离焰量 0..1 */
  liftMix: number;
}

export interface HeatField {
  /** 网格边长 N×N */
  grid: number;
  /** 网格半边长 mm（坐标范围 [-extent, extent]） */
  extent: number;
  /** 热流密度 W/m²，长度 grid*grid，行优先（z 行 x 列） */
  values: Float32Array;
  max: number;
  avg: number;
  /** 锅底接收总功率 kW */
  absorbedKW: number;
  /** 热效率（吸热/燃气输入）0..1 */
  efficiency: number;
  /** 平均燃烧完全度 */
  completeness: number;
  /** 平均捕获率 */
  capture: number;
  /** 径向平均剖面 */
  radial: { r: number; q: number }[];
  /** 峰值热流 W/cm² */
  maxWcm2: number;
}

export interface SimResult {
  /** 参数指纹（FNV-1a），用于复现校验 */
  fingerprint: string;
  rings: { outer: RingResult; inner: RingResult };
  /** 整炉主工况（按安全优先级综合） */
  regime: Regime;
  /** 所有被触发的工况标志（可同时出现，如黄焰+离焰） */
  flags: Regime[];
  /** 工况中文结论 */
  verdict: string;
  /** 工况判定说明 */
  verdictReasons: string[];
  /** 逐项检查 */
  checks: CheckItem[];
  totalPowerKW: number;
  totalGasFlowMH: number;
  /** 估算 CO 排放 mg/MJ（相对模型值，用于对比） */
  coMgPerMJ: number;
  /** 估算烟气 CO ppm（参考） */
  coPpm: number;
  /** 热流场 */
  heat: HeatField;
  /** 工况是否稳定蓝焰 */
  stableBlue: boolean;
}

/** 一次完整试验记录（存入 IndexedDB） */
export interface ExperimentRecord {
  id: string;
  name: string;
  createdAt: number;
  /** 完整参数快照（炉头+气源定义一并冻结，保证可复算） */
  snapshot: {
    params: ProjectParams;
    burner: BurnerSpec;
    gas: GasSpec;
  };
  /** 仿真结果摘要（完整结果可由快照重新 evaluate 得到） */
  summary: RecordSummary;
  /** 关联的实测/生成照片 id */
  photoId?: string;
  /** 照片对比结果 */
  comparison?: ComparisonResult;
  /** 数据来源标记 */
  source: 'seed' | 'user';
  note?: string;
}

export interface RecordSummary {
  regime: Regime;
  flags: Regime[];
  totalPowerKW: number;
  outerHeight: number;
  innerHeight: number;
  efficiency: number;
  coMgPerMJ: number;
  windSpeed: number;
  alpha: number;
  burnerName: string;
  gasName: string;
  gasId: GasId;
  burnerId: string;
  fingerprint: string;
}

export interface PhotoRecord {
  id: string;
  experimentId?: string;
  name: string;
  mime: string;
  blob: Blob;
  width: number;
  height: number;
  source: 'seed' | 'upload';
  createdAt: number;
}

export interface ComparisonResult {
  score: number; // 0..1 掩码 IoU
  scale: number;
  offsetX: number;
  offsetY: number;
  opacity: number;
  threshold: number;
  mode: OverlayMode;
  alignedAt: number;
}

export type OverlayMode = 'contour' | 'mask' | 'color';

/** 持久化到 localStorage 的工作区状态 */
export interface WorkspaceState {
  version: number;
  burners: BurnerSpec[];
  gases: GasSpec[];
  params: ProjectParams;
}
