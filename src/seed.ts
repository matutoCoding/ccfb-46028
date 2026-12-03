// 种子数据：3 种炉头 × 2 种气源，预置覆盖四种工况的试验记录。
// 预置记录的结果由 runSimulation 在播种时现算，保证与仿真页同源同结果。
import { runSimulation } from './core/physics';
import type {
  Burner,
  ExperimentInput,
  ExperimentRecord,
  GasSource,
  PortLayout,
  PortRing,
} from './types';
import { calcSpacing, rad, uid } from './util';

function ring(
  id: string,
  name: string,
  radius: number,
  portDiameter: number,
  portCount: number,
  tiltDeg: number,
  heatShare: number,
): PortRing {
  return {
    id,
    name,
    radius,
    portDiameter,
    portCount,
    spacing: calcSpacing(radius, portCount),
    tiltRad: rad(tiltDeg),
    heatShare,
  };
}

const BASE_TIME = Date.UTC(2026, 10, 20, 2, 0, 0);

const BURNERS: Burner[] = [
  {
    id: 'b130',
    name: '130mm 双环大气式炉头',
    model: 'B-130D',
    heatInput: 4.2,
    innerNozzleDiameter: 0.95,
    outerNozzleDiameter: 1.35,
    createdAt: BASE_TIME,
    remark: '主力家用机型，内外双环',
    rings: [
      ring('r-in', '内环', 28, 1.2, 60, 15, 0.32),
      ring('r-out', '外环', 52, 1.5, 96, 0, 0.68),
    ],
  },
  {
    id: 'b100',
    name: '100mm 紧凑型炉头',
    model: 'B-100C',
    heatInput: 3.0,
    innerNozzleDiameter: 0.8,
    outerNozzleDiameter: 1.15,
    createdAt: BASE_TIME + 1000,
    remark: '小灶/台式灶配套',
    rings: [
      ring('c-in', '内环', 20, 1.1, 48, 12, 0.3),
      ring('c-out', '外环', 40, 1.35, 80, 0, 0.7),
    ],
  },
  {
    id: 'b160',
    name: '160mm 三环大火力炉头',
    model: 'B-160T',
    heatInput: 5.2,
    innerNozzleDiameter: 1.05,
    outerNozzleDiameter: 1.5,
    createdAt: BASE_TIME + 2000,
    remark: '爆炒机型，内中外三环',
    rings: [
      ring('t-in', '内环', 24, 1.2, 54, 18, 0.22),
      ring('t-mid', '中环', 46, 1.4, 84, 8, 0.33),
      ring('t-out', '外环', 68, 1.6, 120, 0, 0.45),
    ],
  },
];

const GASES: GasSource[] = [
  {
    id: 'gas-ng',
    name: '天然气 12T',
    code: '12T',
    calorificValue: 36,
    pressure: 2000,
    burningVelocity: 0.38,
    stoichAir: 9.6,
    createdAt: BASE_TIME,
    remark: '甲烷为主，城市管网供气',
  },
  {
    id: 'gas-lpg',
    name: '液化石油气 20Y',
    code: '20Y',
    calorificValue: 95,
    pressure: 2800,
    burningVelocity: 0.43,
    stoichAir: 26.5,
    createdAt: BASE_TIME + 1000,
    remark: '丙烷/丁烷混合气，钢瓶供气',
  },
];

/** 由炉头派生一版布置，可逐环覆盖孔径/孔数/倾角 */
function layoutOf(
  burner: Burner,
  id: string,
  name: string,
  override: Record<string, { d?: number; n?: number; tiltDeg?: number }> = {},
  updatedAt: number = BASE_TIME,
): PortLayout {
  return {
    id,
    name,
    burnerId: burner.id,
    updatedAt,
    rings: burner.rings.map((r) => {
      const o = override[r.id] ?? {};
      const d = o.d ?? r.portDiameter;
      const n = o.n ?? r.portCount;
      const tiltDeg = o.tiltDeg ?? (r.tiltRad * 180) / Math.PI;
      return {
        ...r,
        portDiameter: d,
        portCount: n,
        spacing: calcSpacing(r.radius, n),
        tiltRad: rad(tiltDeg),
      };
    }),
  };
}

const LAYOUTS: PortLayout[] = [
  layoutOf(BURNERS[0], 'l-b130-std', 'B130 标准布置', {}, BASE_TIME + 10000),
  layoutOf(BURNERS[1], 'l-b100-std', 'B100 标准布置', {}, BASE_TIME + 20000),
  layoutOf(BURNERS[2], 'l-b160-std', 'B160 标准布置', {}, BASE_TIME + 30000),
  layoutOf(BURNERS[0], 'l-b130-sparse', 'B130 稀疏孔试验布置', {
    'r-in': { n: 32 },
    'r-out': { n: 52 },
  }, BASE_TIME + 40000),
  layoutOf(BURNERS[1], 'l-b100-wide', 'B100 扩孔试验布置', {
    'c-in': { d: 2.8 },
    'c-out': { d: 3.2 },
  }, BASE_TIME + 50000),
];

interface SeedCase {
  name: string;
  note: string;
  burnerId: string;
  gasId: string;
  layoutId: string;
  input: Omit<ExperimentInput, 'burnerId' | 'gasId' | 'layoutId'>;
}

const CASES: SeedCase[] = [
  {
    name: 'B130-天然气-基准蓝焰',
    note: '一次空气 0.60，无风，基准工况',
    burnerId: 'b130', gasId: 'gas-ng', layoutId: 'l-b130-std',
    input: { primaryAirRatio: 0.6, windSpeed: 0, windDirection: 0, potDistance: 26 },
  },
  {
    name: 'B130-液化气-黄焰复现',
    note: '一次空气仅 0.30，引射不足导致析碳黄焰',
    burnerId: 'b130', gasId: 'gas-lpg', layoutId: 'l-b130-std',
    input: { primaryAirRatio: 0.3, windSpeed: 0, windDirection: 0, potDistance: 26 },
  },
  {
    name: 'B130-液化气-稀疏孔离焰',
    note: '孔数减少使出口流速超离焰临界，火焰根部脱离',
    burnerId: 'b130', gasId: 'gas-lpg', layoutId: 'l-b130-sparse',
    input: { primaryAirRatio: 0.65, windSpeed: 0, windDirection: 0, potDistance: 26 },
  },
  {
    name: 'B100-天然气-扩孔低负荷回火',
    note: '孔径扩大+1.2kW 低负荷，出口流速低于回火临界',
    burnerId: 'b100', gasId: 'gas-ng', layoutId: 'l-b100-wide',
    input: { primaryAirRatio: 0.7, windSpeed: 0, windDirection: 0, potDistance: 22, heatInputOverride: 1.2 },
  },
  {
    name: 'B160-天然气-三环大火力',
    note: '额定 5.2kW 满负荷验证',
    burnerId: 'b160', gasId: 'gas-ng', layoutId: 'l-b160-std',
    input: { primaryAirRatio: 0.62, windSpeed: 0, windDirection: 0, potDistance: 30 },
  },
  {
    name: 'B130-天然气-有风偏吹',
    note: '环境风 2.5m/s，验证火焰倾斜与热流偏移',
    burnerId: 'b130', gasId: 'gas-ng', layoutId: 'l-b130-std',
    input: { primaryAirRatio: 0.6, windSpeed: 2.5, windDirection: 0.5, potDistance: 26 },
  },
];

export function seedData(): {
  burners: Burner[];
  gases: GasSource[];
  layouts: PortLayout[];
  records: ExperimentRecord[];
} {
  const burnerMap = new Map(BURNERS.map((b) => [b.id, b]));
  const gasMap = new Map(GASES.map((g) => [g.id, g]));
  const layoutMap = new Map(LAYOUTS.map((l) => [l.id, l]));

  const records: ExperimentRecord[] = CASES.map((c, i) => {
    const burner = burnerMap.get(c.burnerId)!;
    const gas = gasMap.get(c.gasId)!;
    const layout = layoutMap.get(c.layoutId)!;
    const input: ExperimentInput = {
      burnerId: c.burnerId,
      gasId: c.gasId,
      layoutId: c.layoutId,
      ...c.input,
    };
    const result = runSimulation(input, burner, gas, layout);
    return {
      id: uid('rec'),
      name: c.name,
      input,
      snapshot: { burner, gas, layout },
      result,
      photos: [],
      createdAt: BASE_TIME + 86400000 * (i + 1),
      note: c.note,
    };
  });

  return { burners: BURNERS, gases: GASES, layouts: LAYOUTS, records };
}
