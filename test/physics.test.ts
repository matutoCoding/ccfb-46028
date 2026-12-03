// 物理模型测试：确定性、工况判定与参数自洽、单调性、合理区间
import { describe, expect, it } from 'vitest';
import { runSimulation, MODEL_VERSION } from '../src/core/physics';
import type { Burner, ExperimentInput, GasSource, PortLayout, PortRing } from '../src/types';
import { calcSpacing, rad } from '../src/util';

function ring(id: string, radius: number, d: number, n: number, share: number, tiltDeg = 0): PortRing {
  return {
    id, name: id, radius, portDiameter: d, portCount: n,
    spacing: calcSpacing(radius, n), tiltRad: rad(tiltDeg), heatShare: share,
  };
}

const NG: GasSource = {
  id: 'g1', name: 'NG', code: '12T', calorificValue: 36, pressure: 2000,
  burningVelocity: 0.38, stoichAir: 9.6, createdAt: 0,
};
const LPG: GasSource = {
  id: 'g2', name: 'LPG', code: '20Y', calorificValue: 95, pressure: 2800,
  burningVelocity: 0.43, stoichAir: 26.5, createdAt: 0,
};

const BURNER: Burner = {
  id: 'b1', name: '测试炉头', model: 'T1', heatInput: 4.2,
  innerNozzleDiameter: 0.95, outerNozzleDiameter: 1.35, createdAt: 0,
  rings: [ring('in', 28, 1.2, 60, 0.32, 15), ring('out', 52, 1.5, 96, 0.68)],
};

function layout(override: Record<string, { d?: number; n?: number }> = {}): PortLayout {
  return {
    id: 'l1', name: 'L', burnerId: 'b1', updatedAt: 0,
    rings: BURNER.rings.map((r) => {
      const o = override[r.id] ?? {};
      const d = o.d ?? r.portDiameter;
      const n = o.n ?? r.portCount;
      return { ...r, portDiameter: d, portCount: n, spacing: calcSpacing(r.radius, n) };
    }),
  };
}

function baseInput(patch: Partial<ExperimentInput> = {}): ExperimentInput {
  return {
    burnerId: 'b1', gasId: 'g1', layoutId: 'l1',
    primaryAirRatio: 0.6, windSpeed: 0, windDirection: 0, potDistance: 26, ...patch,
  };
}

describe('确定性', () => {
  it('同参数两次仿真指纹与完整结果一致', () => {
    const input = baseInput();
    const r1 = runSimulation(input, BURNER, NG, layout());
    const r2 = runSimulation(structuredClone(input), BURNER, NG, structuredClone(layout()));
    expect(r1.fingerprint).toBe(r2.fingerprint);
    expect(r1.fingerprint).toHaveLength(8);
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));
    expect(r1.modelVersion).toBe(MODEL_VERSION);
  });

  it('参数变化必然改变指纹', () => {
    const base = runSimulation(baseInput(), BURNER, NG, layout());
    const changed = runSimulation(baseInput({ primaryAirRatio: 0.61 }), BURNER, NG, layout());
    expect(changed.fingerprint).not.toBe(base.fingerprint);
  });

  it('仿真不修改输入对象', () => {
    const input = baseInput();
    const snap = JSON.stringify(input);
    runSimulation(input, BURNER, NG, layout());
    expect(JSON.stringify(input)).toBe(snap);
  });
});

describe('工况判定', () => {
  it('基准参数为正常蓝焰', () => {
    const r = runSimulation(baseInput(), BURNER, NG, layout());
    expect(r.condition).toBe('normal');
    expect(r.rings.every((x) => x.condition === 'normal')).toBe(true);
  });

  it('一次空气比过低触发黄焰', () => {
    const r = runSimulation(baseInput({ gasId: 'g2', primaryAirRatio: 0.3 }), BURNER, LPG, layout());
    expect(r.condition).toBe('yellow');
    expect(r.yellowIndex).toBeGreaterThanOrEqual(0.5);
  });

  it('孔数减少（流速升高）触发离焰', () => {
    const r = runSimulation(
      baseInput({ gasId: 'g2', primaryAirRatio: 0.65 }),
      BURNER, LPG, layout({ in: { n: 32 }, out: { n: 52 } }),
    );
    expect(r.condition).toBe('liftoff');
    const ring = r.rings[0];
    expect(ring.exitVelocity).toBeGreaterThan(ring.liftoffLimit);
    expect(ring.liftoffGap).toBeGreaterThan(0);
  });

  it('扩孔+低负荷（流速降低）触发回火', () => {
    const r = runSimulation(
      baseInput({ primaryAirRatio: 0.7, heatInputOverride: 1.2 }),
      BURNER, NG, layout({ in: { d: 2.8 }, out: { d: 3.2 } }),
    );
    expect(r.condition).toBe('flashback');
    const fb = r.rings.find((x) => x.condition === 'flashback')!;
    expect(fb.exitVelocity).toBeLessThan(fb.flashbackLimit);
  });

  it('黄焰指数在析碳区间随一次空气比单调下降', () => {
    // λ≥0.6 后空气充足，黄焰指数归零；单调性只在析碳有效区间成立
    const ys = [0.3, 0.4, 0.5, 0.58].map(
      (lam) => runSimulation(baseInput({ gasId: 'g2', primaryAirRatio: lam }), BURNER, LPG, layout()).yellowIndex,
    );
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeLessThan(ys[i - 1]);
    // 充足空气下稳定为 0
    const enough = runSimulation(baseInput({ gasId: 'g2', primaryAirRatio: 0.7 }), BURNER, LPG, layout());
    expect(enough.yellowIndex).toBe(0);
  });

  it('出口流速随孔数减少而升高', () => {
    const dense = runSimulation(baseInput(), BURNER, NG, layout());
    const sparse = runSimulation(baseInput(), BURNER, NG, layout({ out: { n: 48 } }));
    expect(sparse.rings[1].exitVelocity).toBeGreaterThan(dense.rings[1].exitVelocity);
  });
});

describe('热工指标合理区间', () => {
  it('热效率在 8%~72% 之间且有效受热 = 输入×效率', () => {
    const r = runSimulation(baseInput(), BURNER, NG, layout());
    expect(r.efficiency).toBeGreaterThan(0.08);
    expect(r.efficiency).toBeLessThan(0.72);
    expect(r.usefulHeat).toBeCloseTo(r.heatInput * r.efficiency, 6);
  });

  it('异常工况效率低于正常工况', () => {
    const normal = runSimulation(baseInput(), BURNER, NG, layout()).efficiency;
    const yellow = runSimulation(baseInput({ gasId: 'g2', primaryAirRatio: 0.3 }), BURNER, LPG, layout()).efficiency;
    const windy = runSimulation(baseInput({ windSpeed: 3 }), BURNER, NG, layout()).efficiency;
    expect(yellow).toBeLessThan(normal);
    expect(windy).toBeLessThan(normal);
  });

  it('风速越大火焰倾角越大', () => {
    const calm = runSimulation(baseInput({ windSpeed: 0 }), BURNER, NG, layout()).tiltTan;
    const breezy = runSimulation(baseInput({ windSpeed: 2.5 }), BURNER, NG, layout()).tiltTan;
    const strong = runSimulation(baseInput({ windSpeed: 5 }), BURNER, NG, layout()).tiltTan;
    expect(calm).toBe(0);
    expect(breezy).toBeGreaterThan(calm);
    expect(strong).toBeGreaterThan(breezy);
  });

  it('热流图非负且峰值等于网格最大值', () => {
    const r = runSimulation(baseInput(), BURNER, NG, layout());
    expect(r.heatMap.length).toBe(r.gridSize * r.gridSize);
    expect(r.heatMap.every((s) => s.flux >= 0)).toBe(true);
    expect(Math.max(...r.heatMap.map((s) => s.flux))).toBeCloseTo(r.peakFlux, 6);
  });

  it('热负荷覆盖值生效', () => {
    const r = runSimulation(baseInput({ heatInputOverride: 2.0 }), BURNER, NG, layout());
    expect(r.heatInput).toBe(2.0);
  });
});
