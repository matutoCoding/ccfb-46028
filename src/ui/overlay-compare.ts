// ============================================================
// 实测照片 × 仿真火焰叠加对比组件：
//  叠加模式：照片层（可平移/缩放/透明度/混合模式）与仿真正立面
//  画布层对齐；轮廓模式只画仿真焰形边线；并排模式左右对照。
//  对齐参数存全局 SessionState（IndexedDB 之外的 localStorage）。
// ============================================================
import type { ExperimentRecord } from '../core/types';
import { store } from '../state';
import { el, slider, button } from './dom';
import { paintFlameElevation } from '../render/flame2d';

export type OverlayMode = 'overlay' | 'side';

export interface OverlayHandle {
  destroy(): void;
}

export function mountOverlayCompare(host: HTMLElement, rec: ExperimentRecord, photoUrl: string | null): OverlayHandle {
  host.innerHTML = '';
  let mode: OverlayMode = 'overlay';
  const ros: ResizeObserver[] = [];

  const stageHost = el('div');
  const controlsHost = el('div', { style: { marginTop: '12px' } });

  const tabs = el('div.overlay-mode-tabs', { style: { marginBottom: '12px', maxWidth: '360px' } },
    el('button', {
      type: 'button', class: 'active',
      onClick: () => { mode = 'overlay'; syncTabs(); renderStage(); },
    }, '叠加对比'),
    el('button', {
      type: 'button',
      onClick: () => { mode = 'side'; syncTabs(); renderStage(); },
    }, '并排对照'),
  );
  function syncTabs(): void {
    Array.from(tabs.querySelectorAll('button')).forEach((b, i) => {
      b.classList.toggle('active', (i === 0 && mode === 'overlay') || (i === 1 && mode === 'side'));
    });
  }

  // ---- 对齐控件（直接写 store.session.overlay 并即时刷新）----
  const ov = store.session.overlay;
  const offsetX = slider({
    label: '水平对齐', min: -0.2, max: 0.2, step: 0.005, value: ov.offsetX,
    accent: '#38bdf8', format: (v) => `${(v * 100).toFixed(1)}%`,
    onChange: (v) => { store.patchOverlay({ offsetX: v }); applyOverlayStyle(); drawSimCanvas(); },
  });
  const offsetY = slider({
    label: '垂直对齐', min: -0.2, max: 0.2, step: 0.005, value: ov.offsetY,
    accent: '#38bdf8', format: (v) => `${(v * 100).toFixed(1)}%`,
    onChange: (v) => { store.patchOverlay({ offsetY: v }); applyOverlayStyle(); drawSimCanvas(); },
  });
  const scale = slider({
    label: '仿真/照片缩放', min: 0.6, max: 1.8, step: 0.01, value: ov.scale,
    accent: '#34d399', format: (v) => `${v.toFixed(2)}×`,
    onChange: (v) => { store.patchOverlay({ scale: v }); applyOverlayStyle(); drawSimCanvas(); },
  });
  const opacity = slider({
    label: '照片不透明度', min: 0.1, max: 1, step: 0.02, value: ov.opacity,
    accent: '#fbbf24', format: (v) => `${Math.round(v * 100)}%`,
    onChange: (v) => { store.patchOverlay({ opacity: v }); applyOverlayStyle(); },
  });

  const blendSel = el('select.ctrl-select', {
    style: { maxWidth: '220px' },
    onChange: (e: Event) => {
      store.patchOverlay({ blend: (e.target as HTMLSelectElement).value as GlobalCompositeOperation });
      applyOverlayStyle();
    },
  },
    ...(['screen', 'normal', 'multiply', 'overlay', 'difference', 'lighten'] as GlobalCompositeOperation[]).map((b) =>
      el('option', { value: b, selected: ov.blend === b }, blendLabel(b))),
  );
  const outlineChk = el('input', {
    type: 'checkbox', checked: ov.showOutline,
    onChange: (e: Event) => {
      store.patchOverlay({ showOutline: (e.target as HTMLInputElement).checked });
      drawSimCanvas();
    },
  });
  const resetAlign = button('重置对齐', () => {
    store.patchOverlay({ offsetX: 0, offsetY: 0, scale: 1, opacity: 0.82, showOutline: false });
    offsetX.setValue(0); offsetY.setValue(0); scale.setValue(1); opacity.setValue(0.82);
    (outlineChk as HTMLInputElement).checked = false;
    applyOverlayStyle();
    drawSimCanvas();
  }, 'ghost btn-sm', '');

  const blendRow = el('label.field-row', { style: { maxWidth: '260px', marginBottom: '10px' } },
    el('span.field-label', '混合模式（照片与仿真）'), blendSel);
  const outlineRow = el('label.check-row', null, outlineChk, '只显示仿真焰形轮廓（描边）');
  controlsHost.append(
    el('div.grid.grid-2', { style: { gap: '12px' } },
      offsetX, offsetY, scale, opacity,
    ),
    el('div.row', { style: { marginTop: '6px' } }, blendRow, el('span.spacer'), resetAlign),
    outlineRow,
  );

  host.append(tabs, stageHost, controlsHost);

  let photoImg: HTMLImageElement | null = null;
  let simCanvas: HTMLCanvasElement | null = null;
  let simCtx: CanvasRenderingContext2D | null = null;

  function drawSimCanvas(): void {
    if (!simCanvas || !simCtx) return;
    const W = simCanvas.clientWidth || 600;
    const H = simCanvas.clientHeight || 450;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (simCanvas.width !== Math.round(W * dpr) || simCanvas.height !== Math.round(H * dpr)) {
      simCanvas.width = Math.round(W * dpr);
      simCanvas.height = Math.round(H * dpr);
    }
    simCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const o = store.session.overlay;
    paintFlameElevation(simCtx, W, H, rec.result, {
      time: 1.73,
      outlineOnly: o.showOutline,
      outlineColor: `rgba(125,211,252,${o.outlineOpacity})`,
      align: { dx: o.offsetX, dy: o.offsetY, scaleMul: o.scale },
      drawBurner: !o.showOutline,
    });
  }

  function applyOverlayStyle(): void {
    if (!photoImg) return;
    const o = store.session.overlay;
    photoImg.style.opacity = String(o.opacity);
    photoImg.style.mixBlendMode = o.blend;
    photoImg.style.transform = `translate(${o.offsetX * 100}%, ${o.offsetY * 100}%) scale(${o.scale})`;
  }

  function renderStage(): void {
    stageHost.innerHTML = '';
    simCanvas = null;
    simCtx = null;
    photoImg = null;

    if (mode === 'overlay') {
      const stage = el('div.overlay-stage');
      if (photoUrl) {
        photoImg = el('img.photo-layer', { src: photoUrl, alt: '实测照片' }) as HTMLImageElement;
        stage.appendChild(photoImg);
      } else {
        stage.append(el('div', {
          style: { position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: 'var(--fg-3)', fontSize: '13px' },
        }, '该记录暂无实测照片，请在记录详情中上传'));
      }
      simCanvas = el('canvas.sim-layer') as HTMLCanvasElement;
      stage.appendChild(simCanvas);
      stageHost.appendChild(stage);
      applyOverlayStyle();
      requestAnimationFrame(() => { drawSimCanvas(); });
      const ro = new ResizeObserver(() => drawSimCanvas());
      ro.observe(stage);
      ros.push(ro);
    } else {
      // 并排
      const grid = el('div.grid.grid-2');
      const photoBox = el('div.canvas-box', { style: { aspectRatio: '4/3' } });
      if (photoUrl) {
        const img = el('img', { src: photoUrl, style: { width: '100%', height: '100%', objectFit: 'contain', display: 'block', background: '#05070d' } }) as HTMLImageElement;
        photoBox.appendChild(img);
      } else {
        photoBox.append(el('div', { style: { display: 'grid', placeItems: 'center', height: '100%', color: 'var(--fg-3)' } }, '无照片'));
      }
      const simBox = el('div.canvas-box', { style: { aspectRatio: '4/3' } });
      simCanvas = el('canvas', { style: { width: '100%', height: '100%', display: 'block' } }) as HTMLCanvasElement;
      simBox.appendChild(simCanvas);
      grid.append(
        el('div', null, el('div.tiny.muted', { style: { marginBottom: '6px', fontWeight: 700 } }, '实测照片'), photoBox),
        el('div', null, el('div.tiny.muted', { style: { marginBottom: '6px', fontWeight: 700 } }, '仿真火焰（同一参数）'), simBox),
      );
      stageHost.appendChild(grid);
      simCtx = simCanvas.getContext('2d');
      requestAnimationFrame(() => drawSimCanvas());
      const ro = new ResizeObserver(() => drawSimCanvas());
      ro.observe(simBox);
      ros.push(ro);
    }
  }

  renderStage();

  return {
    destroy() {
      ros.forEach((r) => r.disconnect());
      host.innerHTML = '';
    },
  };
}

function blendLabel(b: GlobalCompositeOperation): string {
  const map: Record<string, string> = {
    screen: '滤色 Screen（火焰叠加推荐）',
    normal: '正常 Normal',
    multiply: '正片叠底 Multiply',
    overlay: '叠加 Overlay',
    difference: '差值 Difference（找差异）',
    lighten: '变亮 Lighten',
  };
  return map[b] ?? b;
}
