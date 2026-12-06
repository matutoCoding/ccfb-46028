/** 火焰仿真页: 参数输入 → 确定性仿真 → WebGPU 体渲染 + 工况判定 + 复现性自检 */
import type { Experiment, FlameRegime, SimInput, SimResult } from '../sim/types';
import { REGIME_BADGE_CLASS, REGIME_LABEL } from '../sim/types';
import { runSimulation } from '../sim/physics';
import { generateVoxelField, type VoxelField } from '../sim/voxel-field';
import { FlameRenderer } from '../renderer/flame-renderer';
import { findBurner, findGas, findLayout, getBurners, getGases, getLayouts, setLastSimulation } from '../ui/store';
import { h, mount, numberField, selectField, toast, fmt } from '../ui/dom';
import { put } from '../db/indexeddb';
import { seedFromInput, stableStringify, uid } from '../sim/rng';
import { navigate } from '../ui/router';

const view = (): HTMLElement => document.querySelector<HTMLElement>('#view')!;

const REGIME_CARD: Record<FlameRegime, { cls: string; desc: string }> = {
  blue: { cls: 'blue', desc: '火焰传播速度与孔速匹配, 内焰锥清晰呈青蓝色, 燃烧充分' },
  yellow: { cls: 'yellow', desc: '一次空气不足, 碳氢化合物裂解析碳, 碳粒白炽发光, CO 排放升高' },
  lift: { cls: 'lift', desc: '火孔出口流速超过离焰临界, 火焰根部脱离火孔, 严重时完全脱火熄灭' },
  flashback: { cls: 'flashback', desc: '孔速低于层流火焰传播速度, 火焰逆流入火孔, 可能烧毁喷嘴与引射器' },
};

const REGIME_CODE: Record<FlameRegime, number> = { blue: 0, yellow: 1, lift: 2, flashback: 3 };

export function renderSimPage(): void {
  const layouts = getLayouts();
  const gases = getGases();
  const burners = getBurners();
  if (!layouts.length || !gases.length || !burners.length) {
    mount(view(), h('div', { class: 'empty' }, '缺少炉头/气源/布置基础数据, 请先在对应页面创建或等待演示数据写入'));
    return;
  }

  // 默认选基准炉布置(首次进入即落在正常蓝焰工况), 找不到再回退第一个
  const defaultLayout = getLayouts().find((l) => l.id === 'layout_std_baseline') ?? layouts[0];
  const input: SimInput = {
    layoutId: defaultLayout.id,
    burnerId: defaultLayout.burnerId,
    gasId: gases[0].id,
    primaryAlpha: 0.72,
    heatInput: 3.8,
    windSpeed: 0,
    windDirection: 0,
    potHeight: 26,
    potDiameter: 220,
  };

  let result: SimResult | null = null;
  let field: VoxelField | null = null;
  let renderer: FlameRenderer | null = null;
  let gpuError = '';

  const head = h('div', { class: 'page-head' },
    h('h2', {}, '火焰仿真'),
    h('p', {}, '同一组参数两次仿真结果逐字节一致(种子 = 参数 FNV-1a 哈希); 体素场仅参数变化时重建, 动画摇曳不进入结果'),
  );

  /* ---------------- 左: 参数面板 ---------------- */
  const paramCard = h('div', { class: 'card' });
  const verdictCard = h('div', { class: 'card' });
  const reproCard = h('div', { class: 'card' }, h('h3', {}, '复现性自检'));

  const renderParams = (): void => {
    const layoutOptions = getLayouts().map((l) => {
      const b = getBurners().find((x) => x.id === l.burnerId);
      return { value: l.id, text: `${l.name} (${b?.name ?? '?'})` };
    });
    const num = (key: keyof SimInput, label: string, min: number, max: number, step: number, unit: string): HTMLElement =>
      numberField(label, input[key] as number, min, max, step, unit, (v) => {
        (input as unknown as Record<string, number>)[key] = v;
      });
    mount(paramCard,
      h('h3', {}, '工况参数'),
      selectField('火孔布置', input.layoutId, layoutOptions, (v) => {
        input.layoutId = v;
        input.burnerId = findLayout(v).burnerId;
        renderParams();
      }),
      selectField('气源', input.gasId, getGases().map((g) => ({ value: g.id, text: `${g.name} (${g.kind})` })), (v) => {
        input.gasId = v;
      }),
      h('div', { class: 'field-row' },
        num('primaryAlpha', '一次空气系数 α', 0.3, 1.1, 0.01, ''),
        num('heatInput', '热负荷', 0.3, 6, 0.1, 'kW'),
      ),
      h('div', { class: 'field-row' },
        num('windSpeed', '环境风速', 0, 4, 0.1, 'm/s'),
        num('windDirection', '风向角', 0, 350, 10, '°'),
      ),
      h('div', { class: 'field-row' },
        num('potHeight', '锅底高度', 12, 60, 1, 'mm'),
        num('potDiameter', '锅底直径', 140, 320, 5, 'mm'),
      ),
      h('div', { class: 'btn-row' },
        h('button', { id: 'btn-run' }, '▶ 运行仿真'),
        h('button', { class: 'ghost', id: 'btn-save' }, '存入试验记录'),
      ),
    );

    paramCard.querySelector<HTMLElement>('#btn-run')!.addEventListener('click', () => runAndRender(true));
    paramCard.querySelector<HTMLElement>('#btn-save')!.addEventListener('click', saveExperiment);
  };

  /* ---------------- 右: 渲染舞台 ---------------- */
  const stageWrap = h('div', { class: 'stage-wrap', style: 'height:520px' });
  const hud = h('div', { class: 'stage-hud' },
    h('span', { class: 'hud-pill' }, 'FPS: ', h('b', { id: 'hud-fps' }, '—')),
    h('span', { class: 'hud-pill' }, '分辨率: ', h('b', { id: 'hud-scale' }, '100%')),
    h('span', { class: 'hud-pill' }, '种子: ', h('b', { id: 'hud-seed', class: 'mono' }, '—')),
  );
  const note = h('div', { class: 'stage-note' }, '拖拽旋转 · 滚轮缩放');
  stageWrap.append(hud, note);

  const runAndRender = (rebuildField: boolean): void => {
    const burner = findBurner(input.burnerId);
    const gas = findGas(input.gasId);
    const layout = findLayout(input.layoutId);
    const r = runSimulation(input, burner, gas, layout);
    result = r;
    setLastSimulation(input, r);
    if (rebuildField) field = generateVoxelField(r, layout, burner);

    stageWrap.querySelector<HTMLElement>('#hud-seed')!.textContent = String(r.field.seed);
    renderVerdict(r, input);
    renderRepro(input);

    if (renderer && field) {
      if (rebuildField) renderer.uploadField(field, r);
      renderer.setParams({
        time: 0,
        windSpeed: input.windSpeed,
        windDirection: input.windDirection,
        fieldSize: r.field.sizeMM,
        burnerRadius: burner.outerDiameter / 2,
        flameColor: r.flameColor,
        regime: REGIME_CODE[r.regime],
      });
    }
  };

  const renderVerdict = (r: SimResult, inp: SimInput): void => {
    const gas = findGas(inp.gasId);
    const vc = REGIME_CARD[r.regime];
    mount(verdictCard,
      h('h3', {}, '工况判定'),
      h('div', { class: `verdict ${vc.cls}` },
        h('div', { class: 'v-title' },
          h('span', { class: `badge ${REGIME_BADGE_CLASS[r.regime]}` }, REGIME_LABEL[r.regime]),
        ),
        h('div', { class: 'v-desc' }, vc.desc),
      ),
      h('dl', { class: 'kv' },
        h('dt', {}, '总焰高 / 内焰锥高'), h('dd', {}, `${fmt(r.flameHeight, 1)} / ${fmt(r.innerConeHeight, 1)} mm`),
        h('dt', {}, '加权孔速 / 火焰速度'), h('dd', {}, `${fmt(r.mixtureVelocity)} / ${fmt(r.rings[0]?.flameSpeed ?? 0)} m/s`),
        h('dt', {}, '燃气流量'), h('dd', {}, `${fmt(r.gasFlow * 1000, 3)} Nm³×10⁻³/s`),
        h('dt', {}, '一次空气流量'), h('dd', {}, `${fmt(r.primaryAirFlow * 1000, 2)} Nm³×10⁻³/s`),
        h('dt', {}, '黄焰/离焰/回火指数'), h('dd', {}, `${fmt(r.sootIndex)} / ${fmt(r.liftIndex)} / ${fmt(r.flashbackIndex)}`),
        h('dt', {}, '黄焰极限 α'), h('dd', {}, `${gas.yellowTipAlpha} (当前 ${fmt(inp.primaryAlpha)})`),
      ),
      h('div', { class: 'section-title' }, '分环带结果'),
      h('div', { class: 'scroll-x' }, h('table', {},
        h('thead', {}, h('tr', {},
          h('th', {}, '环带'), h('th', { class: 'num' }, '孔数'), h('th', { class: 'num' }, '孔速 m/s'),
          h('th', { class: 'num' }, '焰高 mm'), h('th', {}, '工况'), h('th', { class: 'num' }, '裕度'),
        )),
        h('tbody', {}, ...r.rings.map((rr) => h('tr', {},
          h('td', {}, rr.zone === 'inner' ? '内环' : '外环'),
          h('td', { class: 'num' }, String(rr.portCount)),
          h('td', { class: 'num' }, fmt(rr.jetVelocity)),
          h('td', { class: 'num' }, fmt(rr.flameHeight, 1)),
          h('td', {}, h('span', { class: `badge ${REGIME_BADGE_CLASS[rr.regime]}` }, REGIME_LABEL[rr.regime])),
          h('td', { class: 'num' }, fmt(rr.margin)),
        ))),
      )),
      h('div', { class: 'section-title' }, '判定依据'),
      h('ul', { style: 'margin:0;padding-left:18px;font-size:12.5px;color:var(--fg-dim)' },
        ...r.reasons.map((x) => h('li', {}, x)),
      ),
      h('div', { class: 'btn-row' },
        h('button', { class: 'ghost', onClick: () => navigate('heat') }, '查看锅底热流 →'),
      ),
    );
  };

  /** 复现性自检: 同输入连跑两次, 比对结果与种子 */
  const renderRepro = (inp: SimInput): void => {
    const seed = seedFromInput(inp);
    const r1 = runSimulation(inp, findBurner(inp.burnerId), findGas(inp.gasId), findLayout(inp.layoutId));
    const r2 = runSimulation(structuredClone(inp), findBurner(inp.burnerId), findGas(inp.gasId), findLayout(inp.layoutId));
    const sameResult = stableStringify(r1) === stableStringify(r2);
    const f1 = generateVoxelField(r1, findLayout(inp.layoutId), findBurner(inp.burnerId));
    const f2 = generateVoxelField(r2, findLayout(inp.layoutId), findBurner(inp.burnerId));
    let sameVoxel = f1.data.length === f2.data.length;
    if (sameVoxel) {
      for (let i = 0; i < f1.data.length; i++) {
        if (f1.data[i] !== f2.data[i]) { sameVoxel = false; break; }
      }
    }
    const line = (ok: boolean, text: string): HTMLElement =>
      h('div', { class: 'check-line' },
        h('span', { class: 'ico' }, ok ? '✅' : '❌'),
        h('span', {}, text),
      );
    mount(reproCard,
      h('h3', {}, '复现性自检'),
      line(seed === r1.field.seed, `参数种子一致: ${seed}`),
      line(sameResult, '连续两次仿真结果(JSON)完全一致'),
      line(sameVoxel, `体素场逐字节一致 (${f1.data.length.toLocaleString()} 字节)`),
      h('p', { class: 'muted', style: 'margin-bottom:0' }, '仿真链路不调用 Math.random/Date.now; 火焰摇曳仅由渲染器时间驱动, 不写入结果'),
    );
  };

  const saveExperiment = async (): Promise<void> => {
    if (!result) { toast('请先运行仿真', 'err'); return; }
    const name = prompt('试验记录名称:', `EXP-${new Date().toISOString().slice(0, 10)}-${result.regime}`);
    if (!name) return;
    const exp: Experiment = {
      id: uid('exp'),
      name,
      input: structuredClone(input),
      result: structuredClone(result),
      overlay: { opacity: 0.5, scale: 1, offsetX: 0, offsetY: 0 },
      rating: '',
      note: '',
      tags: ['手动保存'],
      createdAt: Date.now(),
    };
    await put('experiments', exp);
    toast('试验记录已保存, 可在试验记录页查看', 'ok');
  };

  /* ---------------- 装配 + WebGPU 初始化 ---------------- */
  renderParams();
  mount(view(), head,
    h('div', { class: 'grid grid-side' },
      h('div', { class: 'grid' }, paramCard, reproCard),
      h('div', { class: 'grid' },
        stageWrap,
        verdictCard,
      ),
    ),
  );

  void (async (): Promise<void> => {
    try {
      const canvas = document.createElement('canvas');
      stageWrap.prepend(canvas);
      renderer = await FlameRenderer.create(canvas);
      renderer.onFps = (fps, scale) => {
        stageWrap.querySelector<HTMLElement>('#hud-fps')!.textContent = fps.toFixed(1);
        stageWrap.querySelector<HTMLElement>('#hud-scale')!.textContent = `${Math.round(scale * 100)}%`;
        const pill = stageWrap.querySelector<HTMLElement>('#hud-fps')!.parentElement!;
        pill.style.color = fps >= 30 ? '' : 'var(--warn)';
      };
      renderer.start();
      runAndRender(true);
    } catch (err) {
      gpuError = (err as Error).message;
      stageWrap.querySelector('canvas')?.remove();
      stageWrap.append(h('div', { class: 'fallback-note' },
        `WebGPU 初始化失败: ${gpuError}. 仿真计算与判定仍可使用, 请安装 Chrome/Edge 113+ 并开启硬件加速。`,
      ));
      runAndRender(true);
    }
  })();
}
