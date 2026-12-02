// 页面 4：火焰仿真 —— WebGPU/WGSL 体渲染主视图、工况诊断、确定性自检、实测照片叠加对比
import { h, icon, fmt } from '../ui/dom';
import { btn, card, segmented, sliderField, regimeBadge, riskBar, toast, promptModal, openModal, iconBtn } from '../ui/components';
import { store } from '../state/store';
import { evaluateParams, determinismCheck } from '../core/physics';
import { saveDraftRecord } from '../core/record-service';
import { FlameView } from '../render/flame-view';
import {
  detectFlame, loadImageFromBlob, loadImageFromFile, drawPhotoCompare, buildMaskCanvas,
  renderSimOverlayCanvas, PHOTO_PX_PER_MM, type OverlayView,
} from '../render/photo';
import { REGIME_META, type PhotoDetection, type ExperimentRecord } from '../core/types';

const ALPHA_PRESETS = [
  { v: 0.34, label: '0.34 黄焰' },
  { v: 0.5, label: '0.50 临界' },
  { v: 0.62, label: '0.62 标准' },
  { v: 0.78, label: '0.78 快流' },
];

export function mountSimulatePage(root: HTMLElement): () => void {
  const page = h('div', { class: 'page' });
  root.appendChild(page);

  let currentResult = evaluateParams(store.draft);
  let mode: 'volume' | 'photo' = 'volume';
  let view: FlameView | null = null;

  // ---------------- 页头与模式切换 ----------------
  const modeSeg = segmented<'volume' | 'photo'>([
    { value: 'volume', label: '体渲染仿真', icon: 'flame' },
    { value: 'photo', label: '实测照片对比', icon: 'camera' },
  ], 'volume', (v) => {
    mode = v;
    volumePanel.hidden = v !== 'volume';
    photoPanel.hidden = v !== 'photo';
    modeSeg.querySelectorAll('.seg-btn').forEach((b, i) => b.classList.toggle('is-active', (['volume', 'photo'] as const)[i] === v));
    if (v === 'photo') {
      if (!photoState.img) void autoLoadFirstPhoto();
      redrawPhoto();
    }
  });

  page.appendChild(
    h('div', { class: 'page-head' },
      h('div', {},
        h('h2', { class: 'page-title' }, icon('flame', 24), '火焰仿真与工况检测'),
        h('p', { class: 'page-desc' }, '按一次空气比与火孔参数计算火焰高度、颜色与工况；WGSL 体积光线步进渲染内焰/外焰与风偏。工况判定为纯函数阈值模型，同参数结果完全一致。'),
      ),
      h('div', { class: 'page-actions' }, modeSeg),
    ),
  );

  // ---------------- 左列：参数与渲染设置 ----------------
  const alphaSlider = sliderField({
    label: '一次空气系数 α', value: store.draft.primaryAir, min: 0.2, max: 1.0, step: 0.01, digits: 2,
    hint: 'α<0.55 黄焰区；0.55~0.8 蓝焰窗口；过高+小孔易离焰',
    onChange: (v) => { store.draft.primaryAir = v; store.commit(); },
  });
  const alphaPresetRow = h('div', { class: 'flex gap-8 flex-wrap mb-12' },
    ...ALPHA_PRESETS.map((p) => btn(p.label, () => {
      store.draft.primaryAir = p.v;
      alphaSlider.setValue(p.v);
      store.commit();
    }, { size: 'sm', variant: 'subtle' })),
  );
  const windSlider = sliderField({
    label: '横风风速', value: store.draft.windSpeed, min: 0, max: 6, step: 0.1, unit: 'm/s', digits: 1,
    onChange: (v) => { store.draft.windSpeed = v; store.commit(); },
  });
  const windDirSlider = sliderField({
    label: '风向（火焰吹向角度）', value: store.draft.windDirDeg, min: 0, max: 360, step: 5, unit: '°',
    onChange: (v) => { store.draft.windDirDeg = v; store.commit(); },
  });
  const potHSlider = sliderField({
    label: '锅底距火孔高度', value: store.draft.potHeightMm, min: 15, max: 60, step: 1, unit: 'mm',
    onChange: (v) => { store.draft.potHeightMm = v; store.commit(); },
  });
  const potRSlider = sliderField({
    label: '锅底半径', value: store.draft.potRadiusMm, min: 70, max: 150, step: 5, unit: 'mm',
    onChange: (v) => { store.draft.potRadiusMm = v; store.commit(); },
  });

  const rendererSeg = segmented<'auto' | 'webgpu' | '2d'>([
    { value: 'auto', label: '自动', icon: 'scale' },
    { value: 'webgpu', label: 'WebGPU', icon: 'flame' },
    { value: '2d', label: 'Canvas2D', icon: 'eye' },
  ], store.prefs.rendererPref, (v) => {
    store.setPref('rendererPref', v);
    recreateView();
  });
  const qualitySeg = segmented<'auto' | 'high' | 'medium' | 'low'>([
    { value: 'auto', label: '自动' },
    { value: 'high', label: '高' },
    { value: 'medium', label: '中' },
    { value: 'low', label: '低' },
  ], store.prefs.quality, (v) => store.setPref('quality', v));

  function switchRow(label: string, key: 'paused' | 'autoRotate' | 'showPot', iconName: string): HTMLElement {
    const cb = h('input', { type: 'checkbox', checked: store.prefs[key] }) as HTMLInputElement;
    cb.addEventListener('change', () => store.setPref(key, cb.checked));
    return h('label', { class: 'switch-row' },
      h('span', { class: 'flex items-center gap-8' }, icon(iconName, 16), h('span', {}, label)),
      h('span', { class: 'switch' }, cb, h('span', { class: 'switch-track' })),
    );
  }

  const detBox = h('div', { class: 'field-hint mono', style: { fontSize: '11.5px' } }, '参数哈希：—');

  const leftCol = h('div', { class: 'sim-col' },
    card('工况参数',
      alphaSlider.root, alphaPresetRow,
      windSlider.root, windDirSlider.root,
      h('div', { class: 'divider' }),
      potHSlider.root, potRSlider.root,
    ),
    card('渲染设置（目标 ≥30 FPS）',
      h('div', { class: 'field' }, h('label', { class: 'field-label' }, '渲染后端'), rendererSeg),
      h('div', { class: 'field' }, h('label', { class: 'field-label' }, '画质 / 分辨率'), qualitySeg),
      switchRow('暂停动画（冻结时间）', 'paused', 'pause'),
      switchRow('自动旋转视角', 'autoRotate', 'rotate'),
      switchRow('显示锅底', 'showPot', 'heat'),
      h('div', { class: 'flex gap-8 mt-8' },
        btn('重置视角', () => view?.resetCamera(), { icon: 'rotate', size: 'sm' }),
        btn('确定性自检', () => runDeterminism(), { icon: 'check', size: 'sm', variant: 'primary' }),
      ),
      detBox,
    ),
    card('试验记录',
      h('p', { class: 'field-hint mb-12' }, '保存当前全部参数与计算结果到 IndexedDB，可在「试验记录」页对比出报告。'),
      btn('保存当前工况为试验记录', async () => {
        const def = `${store.draft.burner.model}-${store.draft.gas.name}-${REGIME_META[currentResult.regime].label}`;
        const name = await promptModal('保存试验记录', '试验名称', def);
        if (!name) return;
        try {
          await saveDraftRecord({ name, note: `α=${store.draft.primaryAir}，风=${store.draft.windSpeed}m/s` });
          toast(`已保存「${name}」到 IndexedDB`, 'success');
        } catch (e) {
          console.error(e);
          toast('保存失败：IndexedDB 不可用', 'error');
        }
      }, { variant: 'primary', icon: 'save', block: true }),
    ),
  );

  // ---------------- 中列：视口 ----------------
  const fpsText = h('span', {}, '--');
  const scaleText = h('span', {}, '--');
  const backendText = h('span', {}, '初始化…');
  const fpsChip = h('span', { class: 'hud-chip' }, icon('gauge', 13), fpsText);
  const resChip = h('span', { class: 'hud-chip' }, icon('scale', 13), scaleText);
  const backendChip = h('span', { class: 'hud-chip' }, icon('flame', 13), backendText);

  const regimeFloat = h('div', { class: 'vp-regime' });
  const fallbackNote = h('div', { class: 'vp-fallback-note hidden' }, '当前环境未启用 WebGPU，已自动切换 Canvas2D 兼容渲染（工况计算与数据不受影响）。');

  const pauseBtn = iconBtn('pause', () => { store.setPref('paused', !store.prefs.paused); syncToolbar(); }, { title: '暂停/播放' });
  const rotateBtn = iconBtn('rotate', () => { store.setPref('autoRotate', !store.prefs.autoRotate); syncToolbar(); }, { title: '自动旋转' });
  const potBtn = iconBtn('heat', () => { store.setPref('showPot', !store.prefs.showPot); syncToolbar(); }, { title: '显示锅底' });
  const resetBtn = iconBtn('refresh', () => view?.resetCamera(), { title: '重置视角' });
  const toolbar = h('div', { class: 'vp-toolbar' }, pauseBtn, rotateBtn, potBtn, resetBtn);

  const viewportWrap = h('div', { class: 'viewport-wrap' },
    h('div', { class: 'vp-hud vp-hud-tl' }, fpsChip, resChip),
    h('div', { class: 'vp-hud vp-hud-tr' }, backendChip),
    regimeFloat, fallbackNote, toolbar,
    h('div', { class: 'vp-hud vp-hud-bl' },
      h('span', { class: 'hud-chip' }, h('span', { style: { width: '8px', height: '8px', borderRadius: '99px', background: '#7dd3fc', display: 'inline-block' } }), '内焰'),
      h('span', { class: 'hud-chip' }, h('span', { style: { width: '8px', height: '8px', borderRadius: '99px', background: '#2f6bff', display: 'inline-block' } }), '外焰'),
      h('span', { class: 'hud-chip' }, h('span', { style: { width: '8px', height: '8px', borderRadius: '99px', background: '#facc15', display: 'inline-block' } }), '黄焰'),
    ),
  );

  const volumePanel = h('div', {},
    h('div', { class: 'card viewport-card' },
      h('div', { class: 'card-head' },
        h('h3', {}, icon('eye', 17), '火焰体渲染视图'),
        h('span', { class: 'sub' }, '拖拽旋转 · 滚轮缩放 · 自适应分辨率保帧'),
      ),
      viewportWrap,
      h('div', { class: 'view-legend' },
        h('span', { class: 'legend-item' }, '渲染：WGSL 光线步进体积积分（88 步上限 + FBM 湍流）'),
        h('span', { class: 'legend-item' }, '数据：' + '工况判定与参数严格对应'),
      ),
    ),
  );

  // ---------------- 照片对比面板 ----------------
  const photoCanvas = h('canvas', { class: 'photo-canvas' }) as HTMLCanvasElement;
  const photoMetricsHost = h('div');
  const photoSourceSel = h('select', { class: 'select', style: { flex: '1', minWidth: '180px' } }) as HTMLSelectElement;
  const fileInput = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } }) as HTMLInputElement;

  const photoState: {
    img: HTMLImageElement | null;
    blob: Blob | null;
    kind: 'synthetic' | 'upload' | null;
    name: string;
    det: PhotoDetection | null;
    mask: HTMLCanvasElement | null;
    sim: HTMLCanvasElement | null;
    view: OverlayView;
    urls: string[];
  } = {
    img: null, blob: null, kind: null, name: '', det: null, mask: null, sim: null,
    view: { showMask: true, showBox: true, showSim: true, simOpacity: 0.72, simScale: 1, offsetX: 0, offsetY: 0 },
    urls: [],
  };

  const mkPhotoSlider = (label: string, key: keyof OverlayView, min: number, max: number, step: number, digits = 2) =>
    sliderField({
      label, value: photoState.view[key] as number, min, max, step, digits,
      onChange: (v) => { (photoState.view[key] as number) = v; redrawPhoto(); },
    });

  const maskSwitch = h('label', { class: 'switch-row' }, h('span', {}, '火焰检测掩膜'), h('span', { class: 'switch' },
    h('input', { type: 'checkbox', checked: true, onChange: (e: Event) => { photoState.view.showMask = (e.target as HTMLInputElement).checked; redrawPhoto(); } }), h('span', { class: 'switch-track' })));
  const boxSwitch = h('label', { class: 'switch-row' }, h('span', {}, '检测框与焰高'), h('span', { class: 'switch' },
    h('input', { type: 'checkbox', checked: true, onChange: (e: Event) => { photoState.view.showBox = (e.target as HTMLInputElement).checked; redrawPhoto(); } }), h('span', { class: 'switch-track' })));
  const simSwitch = h('label', { class: 'switch-row' }, h('span', {}, '仿真轮廓叠层'), h('span', { class: 'switch' },
    h('input', { type: 'checkbox', checked: true, onChange: (e: Event) => { photoState.view.showSim = (e.target as HTMLInputElement).checked; redrawPhoto(); } }), h('span', { class: 'switch-track' })));

  const photoPanel = h('div', { hidden: true },
    h('div', { class: 'card' },
      h('div', { class: 'card-head' },
        h('h3', {}, icon('camera', 17), '实测照片叠加对比与火焰检测'),
        h('span', { class: 'sub' }, '可选用种子标定照片或上传实拍'),
      ),
      h('div', { class: 'card-body' },
        h('div', { class: 'records-toolbar' },
          photoSourceSel,
          btn('上传实测照片', () => fileInput.click(), { icon: 'upload', size: 'sm', variant: 'primary' }),
          fileInput,
          btn('载入照片参数', () => loadSelectedPhotoParams(), { icon: 'copy', size: 'sm' }),
          btn('存入试验记录', async () => {
            if (!photoState.blob) { toast('请先选择或上传照片', 'error'); return; }
            const name = await promptModal('保存带照片的试验记录', '试验名称', `${store.draft.burner.model}+实测对比`);
            if (!name) return;
            await saveDraftRecord({ name, photoBlob: photoState.blob, photoName: photoState.name, photoKind: photoState.kind ?? 'upload' });
            toast('记录（含照片）已保存', 'success');
          }, { icon: 'save', size: 'sm' }),
        ),
        h('div', { class: 'photo-stage mb-12' }, photoCanvas),
        h('div', { class: 'grid grid-2' },
          h('div', {},
            maskSwitch, boxSwitch, simSwitch,
            mkPhotoSlider('叠层不透明度', 'simOpacity', 0.1, 1, 0.05).root,
            mkPhotoSlider('仿真轮廓缩放', 'simScale', 0.5, 2.2, 0.01).root,
          ),
          h('div', {},
            mkPhotoSlider('水平偏移 X', 'offsetX', -260, 260, 1, 0).root,
            mkPhotoSlider('垂直偏移 Y', 'offsetY', -260, 260, 1, 0).root,
            card('检测 vs 仿真', photoMetricsHost),
          ),
        ),
      ),
    ),
  );

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const img = await loadImageFromFile(file);
      photoState.img = img;
      photoState.blob = file;
      photoState.kind = 'upload';
      photoState.name = file.name;
      analyzeAndRedraw();
      toast('照片已载入并完成火焰分割检测', 'success');
    } catch (e) {
      console.error(e);
      toast('照片读取失败', 'error');
    }
    fileInput.value = '';
  });

  photoSourceSel.addEventListener('change', async () => {
    const id = photoSourceSel.value;
    if (!id) return;
    const rec = store.records.find((r) => r.id === id);
    if (!rec?.photoBlob) return;
    try {
      const img = await loadImageFromBlob(rec.photoBlob);
      photoState.urls.push(img.src);
      photoState.img = img;
      photoState.blob = rec.photoBlob;
      photoState.kind = rec.photoKind === 'upload' ? 'upload' : 'synthetic';
      photoState.name = rec.photoName ?? `${rec.id}.jpg`;
      analyzeAndRedraw();
    } catch (e) {
      console.error(e);
      toast('照片加载失败', 'error');
    }
  });

  function fillPhotoSelect(): void {
    const prev = photoSourceSel.value;
    photoSourceSel.innerHTML = '';
    photoSourceSel.appendChild(h('option', { value: '' }, '— 选择种子标定照片 —'));
    for (const r of store.records) {
      if (!r.photoBlob) continue;
      photoSourceSel.appendChild(h('option', { value: r.id }, `${r.name}（${r.photoKind === 'upload' ? '上传' : '标定'}）`));
    }
    if (prev && store.records.some((r) => r.id === prev)) photoSourceSel.value = prev;
  }

  function selectedPhotoRecord(): ExperimentRecord | undefined {
    const id = photoSourceSel.value;
    return store.records.find((r) => r.id === id);
  }

  function loadSelectedPhotoParams(): void {
    const rec = selectedPhotoRecord();
    if (!rec) {
      toast('请先在下拉框选择一张种子标定照片', 'error');
      return;
    }
    store.loadRecordIntoDraft(rec);
    toast(`已载入「${rec.name}」的参数，仿真叠层与照片同参对齐`, 'success', 3200);
  }

  async function autoLoadFirstPhoto(): Promise<void> {
    fillPhotoSelect();
    const currentRegime = evaluateParams(store.draft).regime;
    const withPhoto = store.records.filter((r) => r.photoBlob);
    // 优先：同炉头+同气源+同工况（与当前画面最接近，叠层对齐参考意义最强）
    const match =
      withPhoto.find(
        (r) =>
          r.params.burner.id === store.draft.burner.id &&
          r.params.gas.id === store.draft.gas.id &&
          r.result.regime === currentRegime,
      ) ??
      withPhoto.find(
        (r) => r.params.burner.id === store.draft.burner.id && r.params.gas.id === store.draft.gas.id,
      ) ??
      withPhoto[0];
    if (!match) {
      photoMetricsHost.innerHTML = '<p class="field-hint">演示数据正在生成，稍候可选择种子照片；也可以直接上传实拍照片。</p>';
      return;
    }
    // 载入该照片对应参数，使仿真叠层与合成照片同参、同相机，可直接叠加比对
    store.loadRecordIntoDraft(match);
    photoSourceSel.value = match.id;
    photoSourceSel.dispatchEvent(new Event('change'));
  }

  function analyzeAndRedraw(): void {
    if (!photoState.img) return;
    photoState.det = detectFlame(photoState.img);
    photoState.mask = buildMaskCanvas(photoState.det);
    redrawPhoto();
    renderPhotoMetrics();
  }

  function redrawPhoto(): void {
    if (!photoState.img) return;
    photoState.sim = renderSimOverlayCanvas(store.draft, currentResult);
    drawPhotoCompare(photoCanvas, photoState.img, photoState.det, photoState.sim, photoState.view, photoState.mask);
    renderPhotoMetrics();
  }

  function renderPhotoMetrics(): void {
    const det = photoState.det;
    photoMetricsHost.innerHTML = '';
    if (!det || !det.bbox) {
      photoMetricsHost.appendChild(h('p', { class: 'field-hint' }, '未检测到明显火焰像素，请调整照片或检查分割结果。'));
      return;
    }
    const W = photoCanvas.width || 760;
    const H = photoCanvas.height || 420;
    const my = H / det.height;
    const realHPx = det.bbox.h * my;
    const simHPx = currentResult.flame.outerHeightMm * PHOTO_PX_PER_MM * photoState.view.simScale;
    const err = Math.abs(realHPx - simHPx) / simHPx;
    const photoYellow = det.yellowRatio;
    const simYellow = currentResult.flame.yellowMix;
    const colorDiff = Math.abs(photoYellow - simYellow);
    const familyMatch =
      currentResult.regime === 'yellow' ? det.inferredRegime === 'yellow'
      : currentResult.regime === 'blue' || currentResult.regime === 'lift' || currentResult.regime === 'flashback'
        ? det.inferredRegime === 'blue' || det.inferredRegime === null
        : false;
    const row = (label: string, real: string, sim: string) =>
      h('div', { class: 'photo-metric-row' }, h('span', { class: 'pm-label' }, label), h('span', { class: 'pm-real' }, real), h('span', { class: 'pm-sim' }, sim));
    photoMetricsHost.appendChild(row('焰高（像素）', `${Math.round(realHPx)} px`, `${Math.round(simHPx)} px`));
    photoMetricsHost.appendChild(row('焰高相对偏差', `${(err * 100).toFixed(1)}%`, '—'));
    photoMetricsHost.appendChild(row('黄焰像素占比', `${(photoYellow * 100).toFixed(1)}%`, `${(simYellow * 100).toFixed(0)}%`));
    photoMetricsHost.appendChild(row('蓝焰像素占比', `${(det.blueRatio * 100).toFixed(1)}%`, `—`));
    photoMetricsHost.appendChild(
      h('div', { class: 'mt-8 flex items-center gap-8 flex-wrap' },
        h('span', { class: `tag ${familyMatch ? 'tag-good' : 'tag-warn'}` }, familyMatch ? '工况颜色一致' : '工况颜色存疑'),
        h('span', { class: 'tag' }, `颜色差 ${colorDiff.toFixed(2)}`),
        regimeBadge(currentResult.regime, 'sm'),
      ),
    );
    photoMetricsHost.appendChild(h('p', { class: 'field-hint mt-8' }, '说明：像素→毫米按仿真叠层投影尺度换算；上传照片需用缩放/偏移对齐后比较，偏差为工程参考。'));
  }

  const centerCol = h('div', { class: 'sim-col' }, volumePanel, photoPanel);

  // ---------------- 右列：诊断 ----------------
  const verdictBadgeHost = h('div', { class: 'flex justify-center mb-12' });
  const verdictText = h('div', { class: 'verdict-box' });
  const ringDiagHost = h('div');

  const rightCol = h('div', { class: 'sim-col sim-col-right' },
    card('工况判定（参数 → 指数 → 结论）', verdictBadgeHost, verdictText),
    card('分环诊断', ringDiagHost),
  );

  const layout = h('div', { class: 'sim-layout' }, leftCol, centerCol, rightCol);
  page.appendChild(layout);

  // ---------------- 自检 ----------------
  function runDeterminism(): void {
    const check = determinismCheck(store.draft);
    openModal('确定性自检',
      h('div', {},
        h('p', { class: 'mb-12' }, '对同一组参数连续执行两次完整仿真（含热流场），比较参数哈希与结果指纹：'),
        h('div', { class: `verdict-box ${check.ok ? '' : 'is-anomaly'}` },
          check.ok ? `✅ 两次仿真结果完全一致（哈希 ${check.hashA}）。仿真引擎为纯函数，不读取时钟或随机数。`
                   : `❌ 两次结果不一致：${check.hashA} vs ${check.hashB}`),
        h('p', { class: 'field-hint mt-12' }, '动画渲染使用时间驱动的视觉噪声，不影响工况、高度、颜色、热流与记录结果。'),
      ),
      [{ label: '知道了', variant: 'primary' }],
    );
    toast(check.ok ? '确定性校验通过：同参同果' : '确定性校验失败', check.ok ? 'success' : 'error');
  }

  // ---------------- 视图与刷新 ----------------
  function syncToolbar(): void {
    pauseBtn.classList.toggle('is-active', store.prefs.paused);
    rotateBtn.classList.toggle('is-active', store.prefs.autoRotate);
    potBtn.classList.toggle('is-active', store.prefs.showPot);
    pauseBtn.querySelector('.icon')?.replaceWith(icon(store.prefs.paused ? 'play' : 'pause', 18));
  }

  function recreateView(): void {
    view?.destroy();
    view = new FlameView(viewportWrap, {
      getParams: () => store.draft,
      getResult: () => currentResult,
    }, (fps, scale, kind) => {
      fpsText.textContent = `${fps} FPS`;
      scaleText.textContent = `渲染 scale ${scale.toFixed(2)}`;
      backendText.textContent = kind === 'webgpu' ? 'WebGPU · WGSL 体渲染' : 'Canvas2D 兼容渲染';
      fpsChip.style.color = fps >= 30 ? '' : '#fbbf24';
      fallbackNote.classList.toggle('hidden', kind === 'webgpu' || store.runtime.gpuAvailable !== false);
    });
    // 移除旧 loading 残留由 FlameView 自行管理；新视图会再加 loading
    syncToolbar();
  }

  function updateDiagnostics(): void {
    currentResult = evaluateParams(store.draft);
    regimeFloat.innerHTML = '';
    regimeFloat.appendChild(regimeBadge(currentResult.regime, 'md'));
    verdictBadgeHost.innerHTML = '';
    verdictBadgeHost.appendChild(regimeBadge(currentResult.regime, 'md'));
    verdictText.textContent = currentResult.verdict;
    verdictText.classList.toggle('is-anomaly', currentResult.regime !== 'blue');
    detBox.textContent = `参数哈希 ${currentResult.hash} · 模型 ${currentResult.modelVersion} · 总功率 ${currentResult.totalPowerKw} kW`;

    ringDiagHost.innerHTML = '';
    for (const r of currentResult.rings) {
      const pairs: [string, string][] = [
        ['出口混合气速度', `${r.mixVelocityMs} m/s`],
        ['回火临界速度', `${r.backVelocityMs} m/s`],
        ['离焰临界速度', `${r.liftVelocityMs} m/s`],
        ['当量比 φ', r.equivalenceRatio.toFixed(2)],
        ['外焰高度', `${r.outerHeightMm} mm`],
        ['内焰高度', `${r.innerHeightMm} mm`],
        ['黄焰混合系数', r.yellowMix.toFixed(2)],
        ['估计焰温', `${r.flameTempC} ℃`],
        ['环热功率', `${r.powerKw} kW`],
        ['总开孔面积', `${r.holeAreaMm2} mm²`],
      ];
      const gridKids: HTMLElement[] = [];
      for (const [k, v] of pairs) {
        gridKids.push(h('span', { class: 'k' }, k), h('span', { class: 'v' }, v));
      }
      const grid = h('div', { class: 'ring-grid' }, ...gridKids);
      const diag = h('div', { class: 'ring-diag' },
        h('div', { class: 'ring-diag-head' },
          h('div', { class: 'ring-diag-title' }, icon(r.id === 'outer' ? 'burner' : 'holes', 16), r.label),
          regimeBadge(r.regime, 'sm'),
        ),
        riskBar('黄焰风险', r.yellowRisk, 'yellow', `α=${store.draft.primaryAir.toFixed(2)}`),
        riskBar('回火风险', r.flashRisk, 'flash', `裕度比 ${(r.backVelocityMs / Math.max(r.mixVelocityMs, 0.01)).toFixed(2)}`),
        riskBar('离焰风险', r.liftRisk, 'lift', `风扰 ${store.draft.windSpeed.toFixed(1)}m/s`),
        h('div', { class: 'mt-12' }, grid),
      );
      ringDiagHost.appendChild(diag);
    }
    syncToolbar();
    if (mode === 'photo') redrawPhoto();
  }

  // （kv/kvRow 辅助已内联为 pairs 渲染）

  const unsub = store.subscribe(() => {
    // 同步滑块位置（外部载入记录 / 预设时），拖拽中不抢
    if (document.activeElement !== alphaSlider.input) alphaSlider.setValue(store.draft.primaryAir);
    if (document.activeElement !== windSlider.input) windSlider.setValue(store.draft.windSpeed);
    if (document.activeElement !== windDirSlider.input) windDirSlider.setValue(store.draft.windDirDeg);
    if (document.activeElement !== potHSlider.input) potHSlider.setValue(store.draft.potHeightMm);
    if (document.activeElement !== potRSlider.input) potRSlider.setValue(store.draft.potRadiusMm);
    fillPhotoSelect();
    updateDiagnostics();
  });

  // 初次构建诊断与视图
  updateDiagnostics();
  recreateView();
  fillPhotoSelect();
  // 记录异步种子完成后，若停留在照片模式且未加载，尝试自动加载
  const seedCheck = setInterval(() => {
    if (store.records.length > 0) {
      fillPhotoSelect();
      clearInterval(seedCheck);
      if (mode === 'photo' && !photoState.img) void autoLoadFirstPhoto();
    }
  }, 800);
  setTimeout(() => clearInterval(seedCheck), 30000);

  return () => {
    clearInterval(seedCheck);
    unsub();
    view?.destroy();
    photoState.urls.forEach((u) => URL.revokeObjectURL(u));
  };
}
