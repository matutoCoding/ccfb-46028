// 火焰仿真页：参数面板 + 体渲染视口 + 工况判定 + 可复现性自检
import { OrbitCamera } from '../render/camera';
import { FlameRenderer, type RenderFrameStats } from '../render/renderer';
import { FallbackRenderer } from '../render/fallback';
import { conditionVerdict, runSimulation } from '../core/physics';
import { findBurner, findGas, findLayout, getState, saveRecord } from '../state';
import type { ExperimentInput, ExperimentRecord, SimulationResult } from '../types';
import { conditionLabel, deg, fmt, h, uid } from '../util';
import { btn, card, conditionBadge, emptyHint, field, numberInput, select, toast } from '../ui';
import { navigate } from '../router';
import { setPageCleanup } from '../lifecycle';

type AnyRenderer = FlameRenderer | FallbackRenderer;

export function renderSimulation(params: Record<string, string>): HTMLElement {
  const s = getState();
  const page = h('div', { className: 'page sim-page' });
  if (s.burners.length === 0 || s.gases.length === 0) {
    page.appendChild(emptyHint('请先建立炉头与气源数据'));
    return page;
  }

  // ---- 参数状态（仅来自页面选择，渲染结果是它的纯函数）----
  const burnerId = params.burner && findBurner(params.burner) ? params.burner : s.burners[0].id;
  const layoutsForBurner = s.layouts.filter((l) => l.burnerId === burnerId);
  // 无显式参数时取该炉头最早创建的布置（标准布置优先），避免误选试验布置
  const layoutId =
    params.layout && findLayout(params.layout)
      ? params.layout
      : (layoutsForBurner[0]?.id ?? '');
  const input: ExperimentInput = {
    burnerId,
    gasId: s.gases.some((g) => g.id === params.gas) ? params.gas : s.gases[0].id,
    layoutId,
    primaryAirRatio: 0.6,
    windSpeed: 0,
    windDirection: 0,
    potDistance: 26,
  };

  // ---- 布局骨架 ----
  const head = h('div', { className: 'page-head' },
    h('div', {}, h('h2', { text: '火焰形态仿真' }),
      h('p', { text: '调整一次空气比、火孔布置与环境风，体渲染实时呈现内焰/外焰、黄焰、离焰与回火' })),
  );
  page.appendChild(head);

  const viewport = h('div', { className: 'viewport' });
  const canvas = h('canvas', { className: 'render-canvas' }) as HTMLCanvasElement;
  viewport.appendChild(canvas);
  const hud = h('div', { className: 'hud' });
  viewport.appendChild(hud);
  const modeTag = h('div', { className: 'mode-tag' });
  viewport.appendChild(modeTag);

  const panel = h('div', { className: 'sim-panel' });
  const body = h('div', { className: 'sim-body' }, viewport, panel);
  page.appendChild(body);

  // ---- 参数控件 ----
  const burnerSel = select(s.burners.map((b) => ({ value: b.id, label: `${b.name} (${b.model})` })), input.burnerId);
  const gasSel = select(s.gases.map((g) => ({ value: g.id, label: `${g.name} ${g.code}` })), input.gasId);
  const layoutSel = select(
    layoutsForBurner.map((l) => ({ value: l.id, label: l.name })),
    input.layoutId,
  );
  if (layoutsForBurner.length === 0) {
    layoutSel.appendChild(h('option', { value: '', text: '（该炉头还没有布置，请先到火孔布置页创建）' }));
  }
  const lamIn = numberInput(input.primaryAirRatio, 0.01, 0.05, 1.2);
  const windIn = numberInput(input.windSpeed, 0.1, 0, 8);
  const wdirIn = numberInput(deg(input.windDirection), 5, 0, 360);
  const potIn = numberInput(input.potDistance, 1, 5, 80);
  const hovIn = numberInput(findBurner(input.burnerId)!.heatInput, 0.1, 0.2, 10);

  const paramCard = card('试验参数',
    field('炉头', burnerSel),
    field('气源', gasSel),
    field('火孔布置', layoutSel),
    field('一次空气系数 λ', lamIn, '一次空气量 / 理论空气量，越低越易黄焰'),
    field('环境风速 (m/s)', windIn),
    field('风向 (°)', wdirIn, '世界坐标方位角'),
    field('锅底距火孔高度 (mm)', potIn),
    field('热负荷覆盖 (kW)', hovIn, '默认取炉头额定值'),
  );
  panel.appendChild(paramCard);

  const verdictCard = card('工况判定', h('div', { id: 'verdict-box', className: 'verdict-box' }));
  const detailCard = card('火焰与热工指标', h('div', { id: 'metric-box', className: 'metric-box' }));
  panel.append(verdictCard, detailCard);

  const runBtn = btn('▶ 重新仿真', 'primary');
  const checkBtn = btn('🔁 一致性自检（连跑两次比对指纹）');
  const saveBtn = btn('💾 存为试验记录');
  const heatBtn = btn('查看锅底热流 →');
  panel.appendChild(h('div', { className: 'panel-actions' }, runBtn, checkBtn, saveBtn, heatBtn));

  // ---- 渲染器生命周期 ----
  let renderer: AnyRenderer | null = null;
  let camera: OrbitCamera | null = null;
  let currentResult: SimulationResult | null = null;
  let disposed = false;

  async function initRenderer() {
    camera = new OrbitCamera();
    const gpu = await FlameRenderer.create(canvas, camera);
    if (disposed) {
      gpu?.dispose();
      return;
    }
    if (gpu) {
      renderer = gpu;
      modeTag.textContent = 'WebGPU 体渲染 · 光线步进 56 步';
    } else {
      renderer = new FallbackRenderer(canvas);
      modeTag.textContent = '2D 兼容模式（浏览器未提供 WebGPU）';
    }
    renderer.setStatsHandler((st: RenderFrameStats) => {
      const fpsColor = st.fps >= 30 ? 'var(--ok)' : 'var(--danger)';
      hud.innerHTML =
        `<span style="color:${fpsColor}">FPS ${st.fps.toFixed(0)}</span>` +
        `<span>分辨率 ${(st.resolutionScale * 100).toFixed(0)}%</span>` +
        `<span class="mono">指纹 ${currentResult?.fingerprint ?? '—'}</span>`;
    });
    renderer.start();
    applyScene();
  }

  function readInputs() {
    input.burnerId = burnerSel.value;
    input.gasId = gasSel.value;
    input.layoutId = layoutSel.value;
    input.primaryAirRatio = Number(lamIn.value);
    input.windSpeed = Number(windIn.value);
    input.windDirection = (Number(wdirIn.value) * Math.PI) / 180;
    input.potDistance = Number(potIn.value);
    const rated = findBurner(input.burnerId)!.heatInput;
    const v = Number(hovIn.value);
    input.heatInputOverride = Math.abs(v - rated) < 0.001 ? undefined : v;
  }

  function applyScene() {
    readInputs();
    const burner = findBurner(input.burnerId);
    const gas = findGas(input.gasId);
    const layout = findLayout(input.layoutId);
    if (!burner || !gas || !layout) {
      currentResult = null;
      return;
    }
    currentResult = runSimulation(input, burner, gas, layout);
    renderer?.setScene(currentResult, layout, input);
    renderVerdicts(currentResult, layout, burner.heatInput);
  }

  function renderVerdicts(result: SimulationResult, layout: ReturnType<typeof findLayout>, rated: number) {
    const vbox = document.getElementById('verdict-box')!;
    vbox.innerHTML = '';
    vbox.appendChild(
      h('div', { className: 'verdict-head' },
        h('span', { text: '综合工况' }),
        conditionBadge(result.condition),
      ),
    );
    for (const rr of result.rings) {
      const v = conditionVerdict(rr);
      vbox.appendChild(
        h('div', { className: 'verdict-item' },
          h('div', { className: 'verdict-item-head' }, h('strong', { text: rr.name }), conditionBadge(rr.condition)),
          h('small', { text: v.detail }),
        ),
      );
    }

    const mbox = document.getElementById('metric-box')!;
    mbox.innerHTML = '';
    const metric = (label: string, value: string) =>
      h('div', { className: 'metric' }, h('span', { className: 'metric-val', text: value }), h('span', { className: 'metric-label', text: label }));
    const maxH = Math.max(...result.rings.map((r) => r.flameHeight));
    const maxV = Math.max(...result.rings.map((r) => r.exitVelocity));
    mbox.append(
      metric('热输入', `${fmt(result.heatInput, 2)} kW`),
      metric('最大火焰高度', `${fmt(maxH, 1)} mm`),
      metric('最高出口流速', `${fmt(maxV, 2)} m/s`),
      metric('火焰倾角 tanθ', fmt(result.tiltTan, 3)),
      metric('黄焰指数', fmt(result.yellowIndex, 2)),
      metric('估算热效率', `${fmt(result.efficiency * 100, 1)}%`),
      metric('有效受热功率', `${fmt(result.usefulHeat, 2)} kW`),
      metric('峰值热流', `${fmt(result.peakFlux, 1)} kW/m²`),
      metric('额定负荷对照', `${fmt(rated, 1)} kW`),
      metric('模型版本', result.modelVersion),
    );
    void layout;
  }

  // ---- 事件 ----
  for (const el of [lamIn, windIn, wdirIn, potIn, hovIn]) {
    el.addEventListener('input', () => applyScene());
  }
  for (const el of [gasSel, layoutSel]) {
    el.addEventListener('change', () => applyScene());
  }
  burnerSel.addEventListener('change', () => {
    // 炉头变化：刷新布置下拉，重置负荷覆盖值
    const b = findBurner(burnerSel.value)!;
    hovIn.value = String(b.heatInput);
    const next = s.layouts.filter((l) => l.burnerId === b.id);
    layoutSel.innerHTML = '';
    if (next.length === 0) {
      layoutSel.appendChild(h('option', { value: '', text: '（无布置，请先创建）' }));
    } else {
      for (const l of next) layoutSel.appendChild(h('option', { value: l.id, text: l.name }));
    }
    applyScene();
  });
  runBtn.addEventListener('click', () => {
    applyScene();
    toast('仿真完成（结果由参数确定性推导）');
  });
  checkBtn.addEventListener('click', () => {
    readInputs();
    const burner = findBurner(input.burnerId);
    const gas = findGas(input.gasId);
    const layout = findLayout(input.layoutId);
    if (!burner || !gas || !layout) return toast('参数不完整', 'err');
    const r1 = runSimulation(input, burner, gas, layout);
    const r2 = runSimulation(structuredClone(input), burner, gas, layout);
    const same =
      r1.fingerprint === r2.fingerprint &&
      JSON.stringify(r1.heatMap) === JSON.stringify(r2.heatMap) &&
      r1.rings.every((r, i) => r.flameHeight === r2.rings[i].flameHeight && r.condition === r2.rings[i].condition);
    if (same) {
      toast(`✓ 两次仿真完全一致，指纹 ${r1.fingerprint}`);
    } else {
      toast('✗ 两次结果不一致，请检查模型', 'err');
    }
  });
  saveBtn.addEventListener('click', async () => {
    readInputs();
    const burner = findBurner(input.burnerId);
    const gas = findGas(input.gasId);
    const layout = findLayout(input.layoutId);
    if (!burner || !gas || !layout || !currentResult) return toast('参数不完整', 'err');
    const rec: ExperimentRecord = {
      id: uid('rec'),
      name: `${burner.model}-${gas.code}-${conditionLabel(currentResult.condition)}-${new Date().toLocaleString('zh-CN', { hour12: false })}`,
      input: structuredClone(input),
      snapshot: { burner, gas, layout },
      result: currentResult,
      photos: [],
      createdAt: Date.now(),
      note: `一次空气比 ${input.primaryAirRatio}，风速 ${input.windSpeed}m/s`,
    };
    await saveRecord(rec);
    toast('试验记录已存入 IndexedDB');
  });
  heatBtn.addEventListener('click', () => {
    navigate('heat', {
      burner: input.burnerId,
      gas: input.gasId,
      layout: input.layoutId,
      lam: String(input.primaryAirRatio),
      wind: String(input.windSpeed),
      wdir: String(input.windDirection),
      pot: String(input.potDistance),
    });
  });

  initRenderer();

  // 页面卸载/重渲染时释放 GPU 资源
  setPageCleanup(() => {
    disposed = true;
    renderer?.dispose();
  });

  return page;
}
