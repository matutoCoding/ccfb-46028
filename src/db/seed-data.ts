/**
 * 出厂演示数据(纯数据层, 不依赖 DOM/IndexedDB, 可在 Node 测试中直接引用):
 * 3 种炉头 × 2 种气源, 多套火孔布置与 12 组覆盖全部工况的试验参数。
 */
import type { Burner, GasSource, PortLayout, PortRing, SimInput } from '../sim/types';

const now = 1796000000000; // 固定时间戳, 保证种子数据本身可复现

export const SEED_GASES: GasSource[] = [
  {
    id: 'gas_ng_12t',
    name: '天然气 12T',
    kind: 'NG',
    calorificValue: 36.0,
    relativeDensity: 0.555,
    ratedPressure: 2000,
    stoichAir: 9.52,
    yellowTipAlpha: 0.55,
    note: '国标 12T 甲烷为主, 额定压力 2.0kPa',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'gas_lpg_20y',
    name: '液化石油气 20Y',
    kind: 'LPG',
    calorificValue: 95.5,
    relativeDensity: 1.55,
    ratedPressure: 2800,
    stoichAir: 24.6,
    yellowTipAlpha: 0.60,
    note: '丙烷/丁烷混合气, 额定压力 2.8kPa, 黄焰倾向更高',
    createdAt: now,
    updatedAt: now,
  },
];

export const SEED_BURNERS: Burner[] = [
  {
    id: 'burner_std_42',
    name: 'B42 标准四环炉头',
    innerDiameter: 46,
    innerBandWidth: 7,
    outerDiameter: 120,
    outerBandWidth: 9,
    capThickness: 6,
    note: '台式灶主流规格, 外环 120mm',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'burner_high_56',
    name: 'B56 大火力炉头',
    innerDiameter: 58,
    innerBandWidth: 8,
    outerDiameter: 138,
    outerBandWidth: 11,
    capThickness: 7,
    note: '猛火灶, 额定负荷 4.5kW 级',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'burner_mini_30',
    name: 'B30 迷你内环炉头',
    innerDiameter: 34,
    innerBandWidth: 6,
    outerDiameter: 92,
    outerBandWidth: 7,
    capThickness: 5,
    note: '小灶/煲汤灶, 低负荷稳焰设计',
    createdAt: now,
    updatedAt: now,
  },
];

function ring(
  id: string,
  zone: 'inner' | 'outer',
  radius: number,
  diameter: number,
  pitch: number,
  tilt: number,
  countOverride: number | null = null,
): PortRing {
  return { id, zone, radius, diameter, pitch, tilt, countOverride };
}

export const SEED_LAYOUTS: PortLayout[] = [
  {
    id: 'layout_std_baseline',
    name: 'B42 基准圆孔布置',
    burnerId: 'burner_std_42',
    rings: [
      ring('r_in_1', 'inner', 19.5, 1.6, 6.5, 8),
      ring('r_out_1', 'outer', 55.5, 1.8, 7.2, 12),
    ],
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'layout_std_dense',
    name: 'B42 加密小孔布置',
    burnerId: 'burner_std_42',
    rings: [
      ring('r_in_2', 'inner', 19.5, 1.3, 5.4, 8),
      ring('r_out_2', 'outer', 55.5, 1.5, 6.0, 12),
    ],
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'layout_high_wide',
    name: 'B56 大孔疏排',
    burnerId: 'burner_high_56',
    rings: [
      ring('r_in_3', 'inner', 25, 2.0, 8.0, 10),
      ring('r_out_3', 'outer', 63.5, 2.4, 9.5, 15),
    ],
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'layout_mini_stable',
    name: 'B30 稳焰密孔',
    burnerId: 'burner_mini_30',
    rings: [
      ring('r_in_4', 'inner', 14, 1.2, 4.8, 6),
      ring('r_out_4', 'outer', 42.5, 1.4, 5.6, 10),
    ],
    createdAt: now,
    updatedAt: now,
  },
];

/** 试验案例定义: 命名工况与参数经 verify-seed 脚本逐一校验一致 */
export interface SeedCaseDef {
  name: string;
  layoutId: string;
  burnerId: string;
  gasId: string;
  alpha: number;
  heat: number;
  wind: number;
  rating: 'good' | 'acceptable' | 'bad';
  note: string;
}

export const SEED_CASES: SeedCaseDef[] = [
  { name: 'EXP-01 基准蓝焰(NG)', layoutId: 'layout_std_baseline', burnerId: 'burner_std_42', gasId: 'gas_ng_12t', alpha: 0.72, heat: 3.8, wind: 0, rating: 'good', note: '出厂基准工况, 火焰短而稳' },
  { name: 'EXP-02 一次风不足黄焰(NG)', layoutId: 'layout_std_baseline', burnerId: 'burner_std_42', gasId: 'gas_ng_12t', alpha: 0.42, heat: 3.8, wind: 0, rating: 'bad', note: '风门开度偏小, CO 超标风险' },
  { name: 'EXP-03 大负荷离焰(NG)', layoutId: 'layout_high_wide', burnerId: 'burner_high_56', gasId: 'gas_ng_12t', alpha: 0.9, heat: 6.0, wind: 0, rating: 'bad', note: '大火位孔速过高, 火焰根部脱离火孔' },
  { name: 'EXP-04 低压回火(LPG)', layoutId: 'layout_mini_stable', burnerId: 'burner_mini_30', gasId: 'gas_lpg_20y', alpha: 0.78, heat: 0.45, wind: 0, rating: 'bad', note: '最小火位孔速低于火焰传播速度, 回火入喷嘴' },
  { name: 'EXP-05 LPG 正常蓝焰', layoutId: 'layout_std_baseline', burnerId: 'burner_std_42', gasId: 'gas_lpg_20y', alpha: 0.74, heat: 3.5, wind: 0, rating: 'good', note: '液化石油气标定工况' },
  { name: 'EXP-06 LPG 黄焰', layoutId: 'layout_std_baseline', burnerId: 'burner_std_42', gasId: 'gas_lpg_20y', alpha: 0.48, heat: 3.5, wind: 0, rating: 'acceptable', note: '黄焰尖端, 需调大风门' },
  { name: 'EXP-07 有风偏焰(NG)', layoutId: 'layout_std_baseline', burnerId: 'burner_std_42', gasId: 'gas_ng_12t', alpha: 0.72, heat: 3.8, wind: 1.6, rating: 'acceptable', note: '模拟实验室抽风 1.6m/s' },
  { name: 'EXP-08 加密小孔抗离焰(NG)', layoutId: 'layout_std_dense', burnerId: 'burner_std_42', gasId: 'gas_ng_12t', alpha: 0.8, heat: 4.5, wind: 0, rating: 'good', note: '小孔方案在高负荷下仍稳定' },
  { name: 'EXP-09 大孔疏排回火边界(LPG)', layoutId: 'layout_high_wide', burnerId: 'burner_high_56', gasId: 'gas_lpg_20y', alpha: 0.66, heat: 3.0, wind: 0, rating: 'acceptable', note: '低负荷边界, 回火裕度很小, 继续关阀将回火' },
  { name: 'EXP-10 迷你炉低负荷蓝焰', layoutId: 'layout_mini_stable', burnerId: 'burner_mini_30', gasId: 'gas_ng_12t', alpha: 0.7, heat: 1.6, wind: 0, rating: 'good', note: '煲汤小火稳定燃烧' },
  { name: 'EXP-11 强风脱火边界(NG)', layoutId: 'layout_std_baseline', burnerId: 'burner_std_42', gasId: 'gas_ng_12t', alpha: 0.86, heat: 4.6, wind: 2.4, rating: 'bad', note: '强风叠加高孔速, 接近完全脱火' },
  { name: 'EXP-12 高α离焰(LPG)', layoutId: 'layout_high_wide', burnerId: 'burner_high_56', gasId: 'gas_lpg_20y', alpha: 0.95, heat: 5.2, wind: 0, rating: 'bad', note: '一次风过量叠加大孔, 火焰吹离' },
];

/** 由案例定义构造仿真输入(供 Node 验证与浏览器播种共用) */
export function seedCaseToInput(c: SeedCaseDef): SimInput {
  return {
    layoutId: c.layoutId,
    burnerId: c.burnerId,
    gasId: c.gasId,
    primaryAlpha: c.alpha,
    heatInput: c.heat,
    windSpeed: c.wind,
    windDirection: 0,
    potHeight: 26,
    potDiameter: 220,
  };
}
