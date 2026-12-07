/** 火焰仿真页面：WebGPU 体渲染 + 参数调节 + 工况判定 */
import { getState } from '../store';
import { h, clear, labelRow, numInput, slider, toast, pct } from '../dom';
import {
  applyPreset,
  getParams,
  getResult,
  initSessionFor,
  newSeed,
  onSessionChange,
  toRenderState,
  updateParams,
} from '../session';
import { reproducibilityCheck } from '../physics';
import type { FlameRegime, RenderStats } from '../types';
import { createRenderHost, type RenderHost } from '../renderHost';
import { saveCurrentExperiment } from './recordActions';

const REGIME_BADGE: Record<FlameRegime, string> = {
  'normal-blue': 'badge-blue',
  yellow: 'badge-yellow',
  lift: 'badge-purple',
  flashback: 'badge-red',
};
const REGIME_NAME: Record<FlameRegime, string> = {
  'normal-blue': '正常蓝焰',
  yellow: '黄焰',
  lift: '离焰',
  flashback: '回火',
};

let host: RenderHost | null = null;

export function renderSimPage(root: HTMLElement): void {
  const s = getState();
  if (!getParams() || getParams()!.burnerId !== s.selectedBurnerId) {
    initSessionFor(s.selectedBurnerId, s.selectedGasId);
  }
  clear(root);

  const canvas = h('canvas', { class: 'flame-canvas' }) as HTMLCanvasElement;
  const statsEl = h('div', { class: 'render-stats muted' }, '初始化渲染器…');
  const badgeEl = h('span', { class: 'badge' }, '');
  const verdictEl = h('pre', { class: 'verdict' }, '');
  const diagEl = h('div', { class: 'diag-table-wrap' });
  const metricEl = h('div', { class: 'metric-grid' });

  const controls = h('div', { class: 'card controls-card' },
    h('h2', {}, '工况参数'),
    burnerGasSelectors(),
    h('div', { class: 'preset-row' },
      ...(['normal-blue', 'yellow', 'lift', 'flashback'] as FlameRegime[]).map((r) =>
        h('button', {
          class: `btn preset ${REGIME_BADGE[r]}`,
          onclick: () => {
            applyPreset(r);
            toast(`已切换到「${REGIME_NAME[r]}」预置参数`, 'info');
          },
        }, REGIME_NAME[r]),
      ),
    ),
    alphaControl(),
    h('div', { class: 'grid-2' },
      labelRow('供气压力 (Pa)', numInput(getParams()!.supplyPressure, 50, 200, 10000,
        (v) => updateParams({ supplyPressure: v }))),
      windControl(),
      labelRow('风向 (°)', slider(getParams()!.windDirection, 0, 360, 5,
        (v) => updateParams({ windDirection: v }))),
      labelRow('噪声种子', numInput(getParams()!.seed, 1, 0, 2147483647,
        (v) => updateParams({ seed: Math.round(v) }))),
    ),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn ghost', onclick: () => newSeed() }, '🎲 换湍流形态（种子）'),
      h('button', {
        class: 'btn',
        onclick: async () => {
          const p = getParams()!;
          const burner = getState().burners.find((b) => b.id === p.burnerId)!;
          const gas = getState().gases.find((g) => g.id === p.gasId)!;
          const check = reproducibilityCheck(burner, gas, p, 3);
          toast(check.passed ? '复现性自检通过：3 次仿真结果完全一致' : `复现失败：字段 ${check.mismatchField} 不一致`,
            check.passed ? 'ok' : 'error');
        },
      }, '复现性自检'),
    ),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn primary', onclick: () => saveCurrentExperiment() }, '💾 存入试验记录'),
    ),
  );

  const viewer = h('div', { class: 'card viewer-card' },
    h('div', { class: 'viewer-head' },
      h('h2', {}, '火焰体渲染（WGSL 光线步进）'),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn tiny ghost', onclick: () => host?.resetCamera() }, '重置视角'),
      ),
    ),
    h('div', { class: 'canvas-wrap' }, canvas, h('div', { class: 'canvas-overlay' }, badgeEl)),
    statsEl,
    h('h3', {}, '判定结论'),
    verdictEl,
    metricEl,
    h('h3', {}, '分环诊断'),
    diagEl,
  );

  root.append(h('div', { class: 'sim-grid' }, viewer, controls));

  const draw = (): void => {
    const result = getResult();
    const params = getParams();
    if (!result || !params) return;
    badgeEl.className = `badge ${REGIME_BADGE[result.regime]}`;
    badgeEl.textContent = REGIME_NAME[result.regime];
    verdictEl.textContent = result.verdict;
    clear(metricEl);
    metricEl.append(
      metricBox('实际热负荷', `${result.actualLoad.toFixed(2)} kW`),
      metricBox('燃气流量', `${result.gasFlow.toFixed(3)} m³/h`),
      metricBox('一次空气量', `${result.primaryAirFlow.toFixed(2)} m³/h`),
      metricBox('火焰高度', `${result.flameHeight.toFixed(1)} mm`),
      metricBox('风偏位移', `${result.flameTilt.toFixed(1)} mm`),
      metricBox('离焰指数', result.metrics.liftIndex.toFixed(2), result.metrics.liftIndex > 1),
      metricBox('回火指数', result.metrics.flashbackIndex.toFixed(2), result.metrics.flashbackIndex > 1),
      metricBox('黄焰指数', result.metrics.yellowIndex.toFixed(2), result.metrics.yellowIndex > 1),
    );
    clear(diagEl);
    diagEl.append(
      h('table', { class: 'data-table' },
        h('thead', {}, h('tr', {},
          h('th', {}, '环'), h('th', {}, '孔数'), h('th', {}, '出口流速 m/s'),
          h('th', {}, '燃烧速度 m/s'), h('th', {}, 'v/Sl'), h('th', {}, '内锥高 mm'), h('th', {}, '工况'),
        )),
        h('tbody', {},
          ...result.rings.map((d) =>
            h('tr', {},
              h('td', {}, d.ringName),
              h('td', {}, String(d.portCount)),
              h('td', {}, d.exitVelocity.toFixed(3)),
              h('td', {}, d.laminarSpeed.toFixed(3)),
              h('td', {}, d.velocityRatio.toFixed(2)),
              h('td', {}, d.innerConeHeight.toFixed(1)),
              h('td', {}, h('span', { class: `badge ${REGIME_BADGE[d.regime]}` }, REGIME_NAME[d.regime])),
            ),
          ),
        ),
      ),
    );
  };
  draw();
  onSessionChange(draw);

  // 渲染器初始化（WebGPU 失败自动回退 CPU）
  host = createRenderHost();
  Promise.resolve(host.init(canvas, (st: RenderStats) => {
    statsEl.textContent = st.gpuAvailable
      ? `${host?.mode === 'cpu' ? 'CPU 回退渲染（浏览器未提供 WebGPU）' : 'WebGPU 体渲染'} · ${st.fps} FPS · 帧耗时 ${st.frameMs}ms · 内部分辨率 ${pct(st.resolutionScale, 0)}`
      : `CPU 回退渲染（浏览器未提供 WebGPU）· ${st.fps} FPS`;
    statsEl.classList.toggle('fps-bad', st.gpuAvailable && st.fps < 28 && host?.mode === 'webgpu');
  })).then(() => host?.start(canvas, toRenderState));
}

export function stopSimRenderer(): void {
  host?.stop();
  host = null;
}

function metricBox(label: string, value: string, alarm = false): HTMLElement {
  return h('div', { class: `metric-box ${alarm ? 'alarm' : ''}` },
    h('div', { class: 'metric-value' }, value),
    h('div', { class: 'metric-label' }, label),
  );
}

function burnerGasSelectors(): HTMLElement {
  const s = getState();
  const p = getParams()!;
  const burnerSel = h('select', {},
    ...s.burners.map((b) => h('option', { value: b.id, selected: b.id === p.burnerId ? 'true' : undefined }, b.name)),
  ) as HTMLSelectElement;
  burnerSel.addEventListener('change', () => {
    initSessionFor(burnerSel.value, p.gasId);
    getState().selectedBurnerId = burnerSel.value;
    renderSimPage(document.getElementById('page-root')!);
  });
  const gasSel = h('select', {},
    ...s.gases.map((g) => h('option', { value: g.id, selected: g.id === p.gasId ? 'true' : undefined }, g.name)),
  ) as HTMLSelectElement;
  gasSel.addEventListener('change', () => {
    initSessionFor(p.burnerId, gasSel.value);
    renderSimPage(document.getElementById('page-root')!);
  });
  return h('div', { class: 'grid-2' },
    labelRow('炉头', burnerSel),
    labelRow('气源', gasSel),
  );
}

function alphaControl(): HTMLElement {
  const p = getParams()!;
  const valueEl = h('strong', {}, p.primaryAirRatio.toFixed(2));
  const range = slider(p.primaryAirRatio, 0.2, 1.6, 0.01, (v) => {
    updateParams({ primaryAirRatio: v });
    valueEl.textContent = v.toFixed(2);
  });
  return h('div', { class: 'alpha-block' },
    h('div', { class: 'range-head' }, h('span', {}, '一次空气比 α'), valueEl),
    range,
    h('div', { class: 'range-scale muted' }, '0.2 富燃易黄焰　·　0.9 燃烧最快　·　1.6 过稀易离焰'),
  );
}

function windControl(): HTMLElement {
  const p = getParams()!;
  const valueEl = h('strong', {}, `${p.windSpeed.toFixed(1)} m/s`);
  const range = slider(p.windSpeed, 0, 3, 0.05, (v) => {
    updateParams({ windSpeed: v });
    valueEl.textContent = `${v.toFixed(1)} m/s`;
  });
  return h('div', {},
    h('div', { class: 'range-head' }, h('span', {}, '环境风速'), valueEl),
    range,
  );
}
