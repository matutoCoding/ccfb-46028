// 页面 4：火焰仿真 —— WebGPU/WGSL 体渲染舞台 + 工况判定 + 场景复现
import { h, card, button, sliderRow, selectRow, toast } from '../dom';
import { regimeBadge, statTile, checkList } from '../widgets';
import { FlameStage, type StageStats } from '../../render/stage';
import { SCENARIOS, QUALITY_META, REGIME_META } from '../../core/constants';
import { saveCurrentExperiment } from '../../core/seed';
import { navigate } from '../router';
import type { PageModule } from '../router';
import type { RenderQuality } from '../../core/types';

export const SimPage: PageModule = {
  mount(root, ctx) {
    const { store, engine } = ctx;
    root.classList.add('page', 'page-sim');

    root.appendChild(
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', { class: 'page-title', text: '火焰形态仿真' }),
          h('p', { class: 'page-desc', text: 'WGSL 光线步进体渲染内外焰与湍流，风致偏斜实时可见；右侧工况判定完全由当前参数经确定性模型推导，同一参数重复计算结果一致。' }),
        ),
        h('div', { class: 'page-head-actions' },
          button('复现校验（两次计算）', () => runRepro(), { variant: 'ghost', icon: 'check' }),
          button('存入试验记录', () => saveRecord(), { variant: 'primary', icon: 'save' }),
        ),
      ),
    );

    const layout = h('div', { class: 'sim-layout' });
    root.appendChild(layout);
    const leftCol = h('div', { class: 'sim-left' });
    layout.appendChild(leftCol);

    // ---------- 左：舞台 ----------
    const stageCard = card(null, { class: 'stage-card' });
    const stageWrap = h('div', { class: 'stage-wrap' });
    const stageHost = h('div', { class: 'stage-host' });
    stageWrap.appendChild(stageHost);

    // HUD 覆盖层
    const hudRegime = h('div', { class: 'hud hud-regime' });
    const hudFps = h('div', { class: 'hud hud-fps' },
      h('span', { class: 'fps-dot' }),
      h('span', { class: 'fps-text', text: '— fps' }),
      h('span', { class: 'hud-sep', text: '|' }),
      h('span', { class: 'backend-text', text: '初始化渲染器…' }),
    );
    const hudWind = h('div', { class: 'hud hud-wind' });
    stageWrap.appendChild(hudRegime);
    stageWrap.appendChild(hudFps);
    stageWrap.appendChild(hudWind);
    stageCard.body.appendChild(stageWrap);

    // 舞台下控制条：场景 + 播放 + 质量
    const scenarioBar = h('div', { class: 'scenario-bar' });
    for (const scen of SCENARIOS) {
      scenarioBar.appendChild(
        button(scen.name, () => applyScenario(scen.id), {
          variant: scen.target === 'blue' ? 'success' : 'ghost',
          size: 'sm',
          title: scen.hint,
        }),
      );
    }
    stageCard.body.appendChild(scenarioBar);

    const stageControls = h('div', { class: 'stage-controls' });
    const pauseBtn = button('暂停动画', () => togglePause(), { variant: 'ghost', size: 'sm', icon: 'pause' });
    const qualitySel = selectRow<RenderQuality>(
      '渲染质量',
      [
        { value: 'low', label: '流畅（28步/0.62×）' },
        { value: 'medium', label: '均衡（44步/0.8×）' },
        { value: 'high', label: '精细（64步/1×）' },
      ],
      store.params.quality,
      (q) => {
        store.update((s) => { s.params.quality = q; });
        stage?.setQuality(q);
      },
    );
    stageControls.appendChild(pauseBtn);
    stageControls.appendChild(qualitySel);
    stageCard.body.appendChild(stageControls);

    // 风 + α 控制
    const ctrlCard = card('环境与燃烧调节', { subtitle: '风速/风向只改变形态与受热；α 决定燃烧工况' });
    const windSpeedRow = sliderRow({
      label: '环境风速', value: store.params.windSpeed, min: 0, max: 8, step: 0.1, unit: ' m/s',
      format: (v) => `${v.toFixed(1)} m/s`, accent: '#7ef0d4',
      onChange: (v) => store.update((s) => { s.params.windSpeed = v; }),
    });
    const windAngleRow = sliderRow({
      label: '风向（0°=向右，90°=朝向镜头）', value: store.params.windAngle, min: 0, max: 360, step: 1, unit: '°',
      format: (v) => `${v.toFixed(0)}°`, accent: '#7ef0d4',
      onChange: (v) => store.update((s) => { s.params.windAngle = v; }),
    });
    const alphaRow = sliderRow({
      label: '一次空气系数 α', value: store.params.alpha, min: 0.25, max: 1.15, step: 0.01,
      format: (v) => `α=${v.toFixed(2)}`, accent: '#5ec8ff',
      onChange: (v) => store.update((s) => { s.params.alpha = v; }),
    });
    ctrlCard.body.appendChild(h('div', { class: 'slider-group' }, windSpeedRow.el, windAngleRow.el, alphaRow.el));
    leftCol.appendChild(stageCard.el);
    leftCol.appendChild(ctrlCard.el);

    // ---------- 右：判定与指标 ----------
    const rightCol = h('div', { class: 'sim-right' });
    layout.appendChild(rightCol);

    const verdictCard = card('工况判定（参数 → 判据 → 结论）');
    const verdictHost = h('div');
    verdictCard.body.appendChild(verdictHost);
    const checksHost = h('div');
    verdictCard.body.appendChild(h('div', { class: 'block-subtitle', text: '逐项判据检查' }));
    verdictCard.body.appendChild(checksHost);
    rightCol.appendChild(verdictCard.el);

    const metricsCard = card('关键仿真量');
    const metricsHost = h('div', { class: 'stat-grid-3' });
    metricsCard.body.appendChild(metricsHost);
    rightCol.appendChild(metricsCard.el);

    const ringCard = card('内外环分项');
    const ringHost = h('div');
    ringCard.body.appendChild(ringHost);
    rightCol.appendChild(ringCard.el);

    const reproCard = card('复现性校验', { subtitle: '同一参数连续两次纯函数计算' });
    const reproHost = h('div', { class: 'repro-host' });
    reproCard.body.appendChild(reproHost);
    rightCol.appendChild(reproCard.el);
    renderReproIdle();

    // ---------- 舞台初始化 ----------
    let stage: FlameStage | null = null;
    let destroyed = false;
    const fpsText = hudFps.querySelector('.fps-text') as HTMLElement;
    const backendText = hudFps.querySelector('.backend-text') as HTMLElement;
    const fpsDot = hudFps.querySelector('.fps-dot') as HTMLElement;

    const onStats = (s: StageStats) => {
      fpsText.textContent = `${s.fps} fps`;
      backendText.textContent = `${s.backend}${s.adaptive ? ` · 自适应 ${Math.round(s.scale * 100)}% / ${s.steps}步` : ''}`;
      fpsDot.classList.toggle('ok', s.fps >= 30);
      fpsDot.classList.toggle('warn', s.fps < 30 && s.fps >= 20);
      fpsDot.classList.toggle('bad', s.fps < 20);
    };

    FlameStage;
    stage = new FlameStage(stageHost, onStats);
    const initBackend = stage.init(store.params.quality);
    initBackend.then((isGpu) => {
      if (destroyed || !stage) return;
      backendText.textContent = isGpu ? 'WebGPU 初始化完成' : '已切换 Canvas2D 兼容渲染';
      stage.setFrameInput({ burner: store.burner, params: store.params, result: engine.result });
    });

    let paused = false;
    function togglePause() {
      paused = !paused;
      stage?.setPaused(paused);
      pauseBtn.innerHTML = `${paused ? '继续动画' : '暂停动画'}`;
      pauseBtn.querySelector('.btn-icon')?.remove();
      pauseBtn.insertBefore(h('span', { class: 'btn-icon', html: paused ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7Z"/></svg>' : '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>' }), pauseBtn.firstChild);
    }

    function applyScenario(id: string) {
      const scen = SCENARIOS.find((s) => s.id === id)!;
      store.update((s) => {
        const b = s.burners.find((x) => x.id === s.params.burnerId)!;
        const g = s.gases.find((x) => x.id === s.params.gasId)!;
        scen.apply(b, g, s.params);
      });
      // 同步本页滑块读数
      windSpeedRow.setValue(store.params.windSpeed);
      windAngleRow.setValue(store.params.windAngle);
      alphaRow.setValue(store.params.alpha);
      const r = engine.result;
      const target = scen.target;
      const hit = target === 'wind' ? store.params.windSpeed >= 3 : r.regime === target;
      toast(`场景「${scen.name}」已应用 → 当前判定：${REGIME_META[r.regime].label}${hit ? '（符合预期）' : '（请检查参数）'}`, hit ? 'success' : 'warn', 3400);
    }

    async function saveRecord() {
      const snap = engine.snapshot();
      const r = engine.result;
      const rec = await saveCurrentExperiment(snap, r);
      toast(`试验记录已保存：${rec.name}（${REGIME_META[r.regime].short}），含参数快照与对比照片`, 'success', 3600);
      setTimeout(() => navigate('records', { highlight: rec.id }), 600);
    }

    function runRepro() {
      const res = engine.checkDeterminism();
      renderReproResult(res.ok, res.fp1, res.fp2, res.ms);
      toast(res.ok ? '复现校验通过：两次计算指纹一致' : '复现校验失败', res.ok ? 'success' : 'error');
    }

    function renderReproIdle() {
      reproHost.innerHTML = '';
      reproHost.appendChild(h('p', { class: 'muted-text', text: '模型为纯函数：无随机数、无时钟参与结果。点击右上角或下方按钮运行两次 evaluate 并比对指纹。' }));
      reproHost.appendChild(button('立即运行复现校验', () => runRepro(), { variant: 'primary', size: 'sm', icon: 'check' }));
    }

    function renderReproResult(ok: boolean, fp1: string, fp2: string, ms: number) {
      reproHost.innerHTML = '';
      reproHost.appendChild(h('div', { class: `repro-result ${ok ? 'ok' : 'bad'}` },
        h('span', { class: 'repro-icon', html: ok ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m4 12 5 5L20 6"/></svg>' : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>' }),
        h('div', {},
          h('div', { class: 'repro-title', text: ok ? '两次仿真结果完全一致' : '结果不一致' }),
          h('div', { class: 'repro-fp', text: `指纹 A ${fp1} / B ${fp2} · 单次评估 ${ms.toFixed(1)} ms` }),
        ),
      ));
      reproHost.appendChild(button('再跑一次', () => runRepro(), { variant: 'ghost', size: 'sm' }));
    }

    // ---------- 结果刷新 ----------
    function refresh() {
      const r = engine.result;
      const m = REGIME_META[r.regime];

      hudRegime.innerHTML = '';
      hudRegime.appendChild(regimeBadge(r.regime, 'lg'));
      hudRegime.appendChild(h('span', { class: 'hud-regime-text', text: m.label, style: { color: m.color } }));

      // 风 HUD 罗盘
      hudWind.innerHTML = '';
      hudWind.appendChild(h('div', {
        class: 'wind-compass', title: `风速 ${store.params.windSpeed} m/s`,
        html: `<svg width="46" height="46" viewBox="0 0 46 46" xmlns="http://www.w3.org/2000/svg">
          <circle cx="23" cy="23" r="20" fill="rgba(8,14,24,0.62)" stroke="rgba(126,240,212,0.5)" stroke-width="1.2"/>
          <circle cx="23" cy="23" r="2.4" fill="#7ef0d4"/>
          <g transform="rotate(${store.params.windAngle} 23 23)">
            <line x1="23" y1="23" x2="23" y2="8" stroke="#7ef0d4" stroke-width="2.4" stroke-linecap="round"/>
            <path d="M23 6 L19.5 12 L26.5 12 Z" fill="#7ef0d4"/>
          </g>
          <text x="23" y="42" text-anchor="middle" font-size="8" fill="rgba(190,220,235,0.8)" font-family="monospace">${store.params.windSpeed.toFixed(1)} m/s</text>
        </svg>`,
      }));

      verdictHost.innerHTML = '';
      verdictHost.appendChild(h('div', { class: 'verdict-line large', style: { borderColor: m.border, background: m.bg } },
        regimeBadge(r.regime, 'lg'),
        h('div', { class: 'verdict-text' },
          h('div', { class: 'verdict-title', text: r.verdict, style: { color: m.color } }),
          ...r.verdictReasons.map((t) => h('div', { class: 'verdict-reason', text: `· ${t}` })),
        ),
      ));
      checksHost.innerHTML = '';
      checksHost.appendChild(checkList(r.checks));

      metricsHost.innerHTML = '';
      metricsHost.appendChild(statTile('总热功率', r.totalPowerKW.toFixed(2), 'kW', '#ffb63d', `${store.gas.name} ${store.gas.category}`));
      metricsHost.appendChild(statTile('燃气流量', r.totalGasFlowMH.toFixed(2), 'm³/h'));
      metricsHost.appendChild(statTile('热效率估算', (r.heat.efficiency * 100).toFixed(1), '%', r.heat.efficiency >= 0.55 ? '#5ec8ff' : '#ffb63d', `吸热 ${r.heat.absorbedKW.toFixed(2)} kW`));
      metricsHost.appendChild(statTile('外焰高度', r.rings.outer.flameHeight.toFixed(0), 'mm', '#5ec8ff', `内焰锥 ${r.rings.outer.innerHeight.toFixed(0)} mm`));
      metricsHost.appendChild(statTile('峰值热流', r.heat.maxWcm2.toFixed(1), 'W/cm²', '#ff8a3d', `网格峰值 ${(r.heat.max / 1000).toFixed(0)} kW/m²`));
      metricsHost.appendChild(statTile('CO 估算', r.coMgPerMJ.toLocaleString(), 'mg/MJ', r.coMgPerMJ > 500 ? '#ff6b6b' : '#7ef0d4', `≈${r.coPpm} ppm（模型相对值）`));

      ringHost.innerHTML = '';
      const table = h('table', { class: 'data-table ring-table' },
        h('thead', {}, h('tr', {},
          h('th', { text: '环' }), h('th', { text: '孔数' }), h('th', { text: 'v出口 m/s' }),
          h('th', { text: '回火指数' }), h('th', { text: '离焰指数' }), h('th', { text: '黄焰' }),
          h('th', { text: '焰高 mm' }), h('th', { text: '工况' }),
        )),
        h('tbody', {}, ...(['outer', 'inner'] as const).map((rid) => {
          const rr = r.rings[rid];
          return h('tr', {},
            h('td', { text: rr.ringName, class: 'td-strong' }),
            h('td', { text: String(rr.holeCount) }),
            h('td', { text: rr.exitVelocity.toFixed(2) }),
            h('td', { text: rr.flashIndex.toFixed(2), style: { color: rr.flashIndex >= 1 ? '#ff6b6b' : 'inherit' } }),
            h('td', { text: rr.liftIndex.toFixed(2), style: { color: rr.liftIndex >= 1 ? '#7ef0d4' : 'inherit' } }),
            h('td', { text: rr.yellowIndex.toFixed(2), style: { color: rr.yellowIndex > 0.5 ? '#ffb63d' : 'inherit' } }),
            h('td', { text: rr.flameHeight.toFixed(0) }),
            h('td', {}, regimeBadge(rr.regime, 'sm')),
          );
        })),
      );
      ringHost.appendChild(table);

      // 同步滑块读数（场景/外部改参后）
      windSpeedRow.setValue(store.params.windSpeed);
      windAngleRow.setValue(store.params.windAngle);
      alphaRow.setValue(store.params.alpha);
    }

    const unsub = engine.subscribe(() => {
      refresh();
      stage?.setFrameInput({ burner: store.burner, params: store.params, result: engine.result });
    });
    refresh();
    stage?.setFrameInput({ burner: store.burner, params: store.params, result: engine.result });

    return () => {
      destroyed = true;
      unsub();
      stage?.destroy();
    };
  },
};
