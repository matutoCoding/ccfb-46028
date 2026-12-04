// ============================================================
// 页面 4：火焰仿真
//  参数控制（炉头/气源/一次空气比/档位/风）→ 确定性引擎 →
//  WebGPU 体积视口 + 工况判定解释 + 指标 + 复现校验 + 存记录。
// ============================================================
import { store } from '../../state';
import { simulate, makeRecord, CONDITION_META } from '../../core/physics';
import { stableEqual } from '../../core/rng';
import type { SimResult } from '../../core/types';
import { el, slider, select, button, card, statCard, conditionBadge, toast, fmt, icon } from '../dom';
import { createSimViewport, type SimViewportHandle } from '../sim-viewport';

export function mountSimPage(root: HTMLElement): () => void {
  root.innerHTML = '';

  // ---------- 左：参数控制 ----------
  const burnerSelect = select(
    '炉头（按内外环/尺寸）',
    store.burners.map((b) => ({ value: b.id, label: `${b.name}（Φ${b.outerDiameter}）` })),
    store.session.burnerId,
    (v) => {
      store.setBurnerId(v);
      scheduleRun();
    },
  );
  const gasSelect = select(
    '气源',
    store.gases.map((g) => ({ value: g.id, label: `${g.name}（${g.calorificValue} MJ/m³ · ${g.pressure}Pa）` })),
    store.session.gasId,
    (v) => {
      store.setGasId(v);
      // 切换气源时给出该气源的推荐一次空气比（液化气更敏感）
      const g = store.getGas(v);
      if (g.kind === 'lpg' && store.session.input.primaryAirRatio < g.yellowLambdaThreshold + 0.05) {
        store.patchInput({ primaryAirRatio: Math.max(store.session.input.primaryAirRatio, 0.78) });
        lambdaSlider.setValue(store.session.input.primaryAirRatio);
      }
      scheduleRun();
    },
  );

  const lambdaSlider = slider({
    label: '一次空气系数 λ1',
    min: 0.3, max: 1, step: 0.01, value: store.session.input.primaryAirRatio,
    accent: '#38bdf8',
    format: (v) => v.toFixed(2),
    onChange: (v) => {
      store.patchInput({ primaryAirRatio: v });
      scheduleRun();
    },
  });
  const powerSlider = slider({
    label: '火力档位（阀门开度）',
    min: 0.15, max: 1, step: 0.01, value: store.session.input.powerLevel,
    accent: '#34d399',
    format: (v) => `${Math.round(v * 100)}%`,
    onChange: (v) => {
      store.patchInput({ powerLevel: v });
      scheduleRun();
    },
  });
  const windSlider = slider({
    label: '环境风速',
    min: 0, max: 8, step: 0.1, value: store.session.input.windSpeed,
    accent: '#7dd3fc',
    format: (v) => `${v.toFixed(1)} m/s`,
    onChange: (v) => {
      store.patchInput({ windSpeed: v });
      scheduleRun();
    },
  });
  const dirSlider = slider({
    label: '风向（风吹向方位角）',
    min: 0, max: 360, step: 5, value: store.session.input.windDirection,
    accent: '#a78bfa',
    format: (v) => `${Math.round(v)}°`,
    onChange: (v) => {
      store.patchInput({ windDirection: v });
      compassArrow.style.transform = `rotate(${v}deg)`;
      scheduleRun();
    },
  });
  const tempSlider = slider({
    label: '环境温度',
    min: -10, max: 45, step: 1, value: store.session.input.ambientTemp,
    accent: '#fb923c',
    format: (v) => `${v.toFixed(0)} ℃`,
    onChange: (v) => {
      store.patchInput({ ambientTemp: v });
      scheduleRun();
    },
  });

  const compassArrow = el('div', {
    style: {
      width: '46px', height: '46px', marginLeft: 'auto', position: 'relative', flex: '0 0 46px',
      borderRadius: '50%', border: '1px solid var(--line-strong)',
      background: 'radial-gradient(circle at 50% 40%, #1b2740, #0c1322)',
    },
    html: `<svg viewBox="0 0 46 46" width="46" height="46">
      <circle cx="23" cy="23" r="19" fill="none" stroke="rgba(148,163,184,.35)" stroke-width="1"/>
      <text x="23" y="9" text-anchor="middle" font-size="8" fill="#9fb0c7">0</text>
      <text x="39" y="26" text-anchor="middle" font-size="8" fill="#9fb0c7">90</text>
      <text x="23" y="42" text-anchor="middle" font-size="8" fill="#9fb0c7">180</text>
      <text x="7" y="26" text-anchor="middle" font-size="8" fill="#9fb0c7">270</text>
      <g id="compass-needle" style="transform-origin:23px 23px; transform: rotate(${store.session.input.windDirection}deg)">
        <path d="M23 12 L27 24 L23 21 L19 24 Z" fill="#a78bfa"/>
        <path d="M23 34 L27 22 L23 25 L19 22 Z" fill="rgba(167,139,250,.4)"/>
      </g>
      <circle cx="23" cy="23" r="2.4" fill="#e6edf7"/>
    </svg>`,
  });
  // 让 slider 行与罗盘并排：把风向滑块包一层
  const dirWrap = el('div', { style: { display: 'flex', alignItems: 'flex-end', gap: '12px' } }, dirSlider, compassArrow);
  dirSlider.style.flex = '1';

  const runBtn = button(`${icon('play', 15)} 运行仿真`, () => runNow(true), 'primary');
  const reproBtn = button(`${icon('check', 15)} 两次一致性校验`, () => runRepro());
  const saveBtn = button(`${icon('records', 15)} 存入试验记录`, () => saveRecord());

  const controlCard = card(
    '工况参数',
    burnerSelect,
    gasSelect,
    el('div', { style: { height: '4px' } }),
    lambdaSlider,
    powerSlider,
    windSlider,
    dirWrap,
    tempSlider,
    el('div.card-actions', runBtn, reproBtn, saveBtn),
    el('p.tiny.muted', { style: { marginTop: '10px', marginBottom: 0 } },
      '参数变化自动重算；判定规则与阈值见右侧"工况判据"。所有计算为纯函数，结果可复现。'),
  );

  // ---------- 右：视口 + 结果 ----------
  const vpHost = el('div');
  const viewport: SimViewportHandle = createSimViewport(vpHost);
  viewport.setResultProvider(() => store.current);

  const verdictHost = el('div');
  const metricsHost = el('div');
  const reproHost = el('div');

  const rightCol = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 } },
    vpHost,
    card(el('h3.card-title', icon('gauge', 17), '工况判断', el('span.sub', '规则引擎 · 阈值显式可追溯')), verdictHost),
    card(el('h3.card-title', icon('flame', 17), '仿真结果指标'), metricsHost),
    card(el('h3.card-title', icon('check', 17), '复现性校验'), reproHost),
  );

  const layout = el('div.layout-sim', controlCard, rightCol);
  const head = el('div.page-head',
    el('h2', '火焰仿真'),
    el('p', '按一次空气比、火力档位与环境风计算火焰高度/颜色与工况；WGSL 体积光线步进渲染内外焰与风偏。' +
      '最关键的工况判断由显式阈值规则给出，参数与结论一一对应。'),
  );
  root.append(head, layout);

  // ---------- 结果渲染 ----------
  function renderVerdict(r: SimResult): void {
    verdictHost.innerHTML = '';
    const c = r.verdict;
    const meta = CONDITION_META[c.primary];
    const flagChips = [
      c.flags.yellow ? ['黄焰', '#fbbf24'] : null,
      c.flags.lift ? ['离焰', '#fb923c'] : null,
      c.flags.flashback ? ['回火', '#f87171'] : null,
      c.flags.drift ? ['风偏', '#7dd3fc'] : null,
    ].filter(Boolean) as Array<[string, string]>;

    const headRow = el('div.row', { style: { marginBottom: '10px' } },
      conditionBadge(c.primary, 'lg'),
      el('span', { class: 'muted tiny' }, meta.desc),
    );
    const chips = el('div.row', { style: { marginBottom: '12px' } },
      ...(flagChips.length
        ? flagChips.map(([t, col]) => el('span.tag', { style: { color: col, borderColor: col + '66' } }, t))
        : [el('span.tag', { style: { color: 'var(--ok)', borderColor: 'rgba(52,211,153,.4)' } }, '无异常现象')]),
    );

    const reasons = el('div.reason-list',
      ...c.reasons.map((rs) => {
        const cls = !rs.triggered
          ? 'trig-ok'
          : rs.key === 'wind'
            ? 'trig-info'
            : rs.severity >= 0.55
              ? 'trig-danger'
              : 'trig-warn';
        return el('div.reason-item', { class: `reason-item ${cls}` },
          el('div.reason-head',
            el('span', rs.triggered ? '⚠' : '✓'),
            el('span', reasonTitle(rs.key)),
            el('span.reason-metric', `${rs.metric}: ${fmt(rs.value, rs.key === 'load' ? 2 : 2)} / 阈值 ${fmt(rs.threshold, 2)}`),
          ),
          el('div.reason-text', rs.text),
          el('div.sev-bar', el('i', { style: { width: `${Math.round(rs.severity * 100)}%` } })),
        );
      }),
    );
    verdictHost.append(headRow, chips, reasons);
  }

  function reasonTitle(key: string): string {
    return ({
      'primary-air': '一次空气与黄焰判据',
      'velocity-ratio-lift': '出口速度比与离焰判据',
      'velocity-ratio-flashback': '速度比与回火判据',
      wind: '环境风影响',
      load: '热负荷裕量',
    } as Record<string, string>)[key] ?? key;
  }

  function renderMetrics(r: SimResult): void {
    metricsHost.innerHTML = '';
    const q = r.heat;
    const grid = el('div.stat-grid',
      statCard('实际热负荷', `${fmt(r.heatPower, 2)}`, `额定 ${r.burner ? store.getBurner(r.input.burnerId)?.ratedPower ?? '—' : '—'} kW`, '#7dd3fc'),
      statCard('估计热效率', `${(q.efficiency * 100).toFixed(1)}%`, q.efficiencyGrade, q.efficiency >= 0.59 ? '#34d399' : q.efficiency >= 0.55 ? '#fbbf24' : '#f87171'),
      statCard('外焰高度', `${fmt(r.visual.outerHeight, 0)} mm`, `内焰 ${fmt(r.visual.innerHeight, 0)} mm`, '#93c5fd'),
      statCard('焰尖风偏', `${fmt(r.visual.tipDriftMm, 1)} mm`, `风速 ${r.input.windSpeed.toFixed(1)} m/s`, '#a78bfa'),
      statCard('火孔面热流', `${fmt(r.portHeatFlux, 0)}`, 'kW/m²（总孔面积）', '#fbbf24'),
      statCard('燃烧品质', `${Math.round(r.visual.combustionQuality * 100)}`, '0–100 综合评分', r.visual.combustionQuality > 0.85 ? '#34d399' : '#fb923c'),
    );

    const rows = r.rings.map((rr) =>
      el('tr', null,
        el('td', rr.ringName),
        el('td', { class: 'num mono' }, `${rr.radius}`),
        el('td', { class: 'num mono' }, `${rr.flameHeight.toFixed(0)}`),
        el('td', { class: 'num mono' }, rr.exitVelocity.toFixed(2)),
        el('td', { class: 'num mono' }, rr.flameSpeed.toFixed(1)),
        el('td', { class: 'num mono', style: { color: rr.velocityRatio > 24 ? '#fb923c' : rr.velocityRatio < 7.5 ? '#f87171' : '#34d399' } }, rr.velocityRatio.toFixed(1)),
        el('td', { class: 'num mono' }, rr.coneHeight.toFixed(1)),
      ),
    );
    const table = el('div.table-wrap', { style: { marginTop: '12px' } },
      el('table.data', null,
        el('thead', null, el('tr', null,
          el('th', '环'), el('th', { class: 'num' }, '半径 mm'), el('th', { class: 'num' }, '火焰高 mm'),
          el('th', { class: 'num' }, '出口速度 m/s'), el('th', { class: 'num' }, '燃烧速度 cm/s'),
          el('th', { class: 'num' }, 'VR'), el('th', { class: 'num' }, '内锥高 mm'),
        )),
        el('tbody', null, ...rows),
      ),
    );
    metricsHost.append(grid, table);
  }

  function renderReproIdle(): void {
    reproHost.innerHTML = '';
    reproHost.append(el('p.tiny.muted', { style: { margin: 0 } },
      '点击"两次一致性校验"：用当前参数独立执行两次纯函数仿真，对完整结果做稳定序列化深度比对。核心引擎不使用随机数，所有扰动均由参数哈希派生。'));
  }

  function runNow(manual = false): SimResult {
    const r = store.runCurrent();
    renderVerdict(r);
    renderMetrics(r);
    if (manual) toast(`仿真完成 · 工况：${r.verdict.label} · 指纹 ${r.fingerprint}`, 'ok');
    return r;
  }

  let runTimer: number | null = null;
  function scheduleRun(): void {
    if (runTimer) window.clearTimeout(runTimer);
    runTimer = window.setTimeout(() => runNow(false), 140);
  }

  async function runRepro(): Promise<void> {
    const input = store.buildInput();
    const b = store.getBurner();
    const g = store.getGas();
    const a = simulate(input, b, g);
    const c = simulate(input, b, g);
    const ok = stableEqual(a, c);
    reproHost.innerHTML = '';
    if (ok) {
      reproHost.append(el('div.report-conclusion', { style: { borderColor: 'rgba(52,211,153,.4)', background: 'rgba(52,211,153,.07)' } },
        el('div.row', { style: { fontWeight: 700, color: 'var(--ok)', marginBottom: '6px' } }, icon('check', 18), ' 复现通过：同一参数两次仿真结果完全一致'),
        el('div.tiny.muted.mono', `指纹 A=${a.fingerprint}　指纹 B=${c.fingerprint}`),
        el('div.tiny.muted', `热负荷 ${a.heatPower.toFixed(3)} kW · 外焰 ${a.visual.outerHeight.toFixed(2)} mm · 效率 ${(a.heat.efficiency * 100).toFixed(3)}% · 工况 ${a.verdict.primary}（逐项数值相同）`),
      ));
      toast('两次仿真结果逐位一致', 'ok');
    } else {
      reproHost.append(el('div.report-conclusion', { style: { borderColor: 'rgba(248,113,113,.5)', background: 'rgba(248,113,113,.08)' } },
        el('b', { style: { color: 'var(--danger)' } }, '复现失败：两次结果存在差异，请检查引擎确定性！')));
      toast('复现校验失败', 'err');
    }
  }

  async function saveRecord(): Promise<void> {
    try {
      const r = store.current ?? runNow();
      const input = store.buildInput();
      const id = `rec-user-${Date.now().toString(36)}-${Math.floor(performance.now() * 1000).toString(36)}`;
      const title = `${r.burner.name} + ${r.gas.name} λ${input.primaryAirRatio.toFixed(2)} · ${r.verdict.label}`;
      const rec = makeRecord(id, title, input, store.getBurner(), store.getGas(), {
        note: '火焰仿真页手动保存',
        tags: ['手动保存', r.verdict.primary],
        createdAt: Date.now(),
      });
      await store.saveRecord(rec);
      toast('试验记录已存入 IndexedDB（试验记录页可查看/对比）', 'ok');
    } catch (err) {
      console.error(err);
      toast('保存失败：' + (err as Error).message, 'err');
    }
  }

  // ---------- 首次计算 ----------
  renderReproIdle();
  runNow(false);

  // 目录在其他页被编辑后（本页存活期间）同步下拉选项
  const unsub = store.subscribe(() => {
    // 仅当目录 id 集合变化时重建选项值（简单处理：更新 select 的 options）
    const bv = store.session.burnerId;
    if (!store.burners.some((b) => b.id === bv)) {
      store.setBurnerId(store.burners[0]?.id ?? 'burner-r130');
    }
  });

  return () => {
    if (runTimer) window.clearTimeout(runTimer);
    unsub();
    viewport.destroy();
  };
}
