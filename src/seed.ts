/**
 * 种子测试数据：3 种炉头 × 2 种气源，4 组覆盖全部工况的预置试验。
 */
import type { Burner, GasSource } from './types';

export const SEED_GASES: GasSource[] = [
  {
    id: 'gas-ng-12t',
    name: '天然气 12T',
    calorificValue: 36,
    relativeDensity: 0.62,
    pressure: 2000,
    nozzleDischarge: 0.88,
    stoichAir: 9.6,
    laminarSpeedBase: 0.38,
    yellowProne: 0.38,
    note: '甲烷为主，华白数约 50.7，额定压力 2.0 kPa',
  },
  {
    id: 'gas-lpg-20y',
    name: '液化石油气 20Y',
    calorificValue: 96,
    relativeDensity: 1.82,
    pressure: 2800,
    nozzleDischarge: 0.86,
    stoichAir: 26.4,
    laminarSpeedBase: 0.44,
    yellowProne: 0.82,
    note: '丙烷/丁烷混合气，额定压力 2.8 kPa，黄焰倾向高',
  },
];

export const SEED_BURNERS: Burner[] = [
  {
    id: 'burner-std-130',
    name: '标准双环炉头 130mm',
    outerDiameter: 130,
    nozzleDiameter: 1.32,
    ratedLoad: 4.2,
    note: '家用主灶通用结构，黄铜火盖',
    rings: [
      {
        id: 'ring-outer',
        name: '外环',
        radius: 52,
        portDiameter: 1.5,
        portSpacing: 5.2,
        tilt: 12,
        portCount: 0,
        enabled: true,
      },
      {
        id: 'ring-inner',
        name: '内环',
        radius: 22,
        portDiameter: 1.3,
        portSpacing: 4.4,
        tilt: 0,
        portCount: 0,
        enabled: true,
      },
    ],
  },
  {
    id: 'burner-power-150',
    name: '大火力三环炉头 150mm',
    outerDiameter: 150,
    nozzleDiameter: 1.55,
    ratedLoad: 5.0,
    note: '爆炒灶，三环独立供气质流强化',
    rings: [
      {
        id: 'ring-outer',
        name: '外环',
        radius: 62,
        portDiameter: 1.6,
        portSpacing: 5.0,
        tilt: 15,
        portCount: 0,
        enabled: true,
      },
      {
        id: 'ring-mid',
        name: '中环',
        radius: 38,
        portDiameter: 1.4,
        portSpacing: 4.6,
        tilt: 6,
        portCount: 0,
        enabled: true,
      },
      {
        id: 'ring-inner',
        name: '内环',
        radius: 16,
        portDiameter: 1.2,
        portSpacing: 4.0,
        tilt: 0,
        portCount: 0,
        enabled: true,
      },
    ],
  },
  {
    id: 'burner-mini-90',
    name: '小型单环炉头 90mm',
    outerDiameter: 90,
    nozzleDiameter: 0.95,
    ratedLoad: 2.2,
    note: '奶锅/保温灶，单环小火',
    rings: [
      {
        id: 'ring-main',
        name: '主火环',
        radius: 34,
        portDiameter: 1.25,
        portSpacing: 4.2,
        tilt: 8,
        portCount: 0,
        enabled: true,
      },
    ],
  },
];
