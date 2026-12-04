// ============================================================
// 仿真视口组件：
//  底层 Canvas2D 炉头场景（相机投影）+ 顶层 WebGPU/WGSL 体积火焰
//  （不可用时 Canvas2D 降级）；rAF 循环、FPS 统计与自适应分辨率
//  （目标 ≥30fps）、拖拽轨道/滚轮缩放/自动旋转/暂停/锅底轮廓开关。
// ============================================================
import type { SimResult } from '../core/types';
import { store } from '../state';
import { DEFAULT_CAMERA, orbitCamera, zoomCamera, type CameraState } from '../render/camera';
import { paintBurnerScene } from '../render/scene2d';
import { WebGPUFlameRenderer, type FlameRenderer } from '../render/webgpu-flame';
import { Canvas2DFlameRenderer } from '../render/canvas-flame';
import { el, icon } from './dom';

export interface SimViewportHandle {
  destroy(): void;
  setResultProvider(fn: () => SimResult | null): void;
  getMode(): 'webgpu' | 'canvas2d' | 'pending';
}

export function createSimViewport(host: HTMLElement): SimViewportHandle {
  host.classList.add('viewport');
  host.innerHTML = '';

  const sceneCanvas = el('canvas.layer.layer-scene') as HTMLCanvasElement;
  const flameCanvas = el('canvas.layer.layer-flame') as HTMLCanvasElement;
  host.append(sceneCanvas, flameCanvas);

  // HUD
  const modeTag = el('span.renderer-tag.renderer-pending', '渲染初始化…');
  const fpsHud = el('span.vp-hud', el('span', 'FPS '), el('b.fps-value', '—'));
  const resHud = el('span.vp-hud', '分辨率 ', el('b.res-value', '100%'));
  const topLeft = el('div.vp-overlay.vp-top-left', modeTag, fpsHud, resHud);

  const conditionHud = el('div.vp-overlay.vp-top-right');
  const bottomHint = el('div.vp-hint', '拖拽旋转 · 滚轮缩放 · 火焰为 WGSL 体积光线步进');

  // 控制按钮
  let paused = false;
  let autoRotate = false;
  let showPot = false;
  const pauseBtn = el('button.btn.btn-sm', { type: 'button', title: '暂停/继续动画', onClick: () => {
    paused = !paused;
    pauseBtn.innerHTML = `${icon(paused ? 'play' : 'pause', 15)} ${paused ? '继续' : '暂停'}`;
  } }) as HTMLButtonElement;
  pauseBtn.innerHTML = `${icon('pause', 15)} 暂停`;
  const rotateBtn = el('button.btn.btn-sm', { type: 'button', title: '自动旋转', onClick: () => {
    autoRotate = !autoRotate;
    rotateBtn.classList.toggle('btn-primary', autoRotate);
  } }, icon('reset', 15), ' 自转') as HTMLButtonElement;
  const potBtn = el('button.btn.btn-sm', { type: 'button', title: '显示/隐藏锅底轮廓', onClick: () => {
    showPot = !showPot;
    potBtn.classList.toggle('btn-primary', showPot);
    sceneDirty = true;
  } }, icon('heat', 15), ' 锅底') as HTMLButtonElement;
  const resetBtn = el('button.btn.btn-sm', { type: 'button', title: '重置视角', onClick: () => {
    store.camera = { ...DEFAULT_CAMERA };
    sceneDirty = true;
  } }, icon('reset', 15), ' 视角') as HTMLButtonElement;
  const controls = el('div.vp-controls', pauseBtn, rotateBtn, potBtn, resetBtn);

  const loading = el('div.loading-mask', el('div.boot-box', el('div.spinner'), el('p', '正在初始化 WebGPU 体渲染…')));
  host.append(topLeft, conditionHud, bottomHint, controls, loading);

  const sceneCtx = sceneCanvas.getContext('2d');
  let renderer: FlameRenderer | null = null;
  let mode: 'webgpu' | 'canvas2d' | 'pending' = 'pending';

  let resultProvider: () => SimResult | null = () => store.current;
  let camera: CameraState = { ...store.camera };
  let quality = 0.85;
  let dpr = Math.min(window.devicePixelRatio || 1, 1.75);
  let cssW = 100;
  let cssH = 100;
  let sceneDirty = true;
  let destroyed = false;
  let raf = 0;
  let lastTs = performance.now();
  let animTime = 0;
  let fpsEma = 60;
  let fpsCheckAt = 0;
  let lowFpsSince = 0;
  let highFpsSince = 0;
  let lastResultFp = '';

  // ---- 尺寸 ----
  const ro = new ResizeObserver(() => resize());
  ro.observe(host);

  function resize(): void {
    const rect = host.getBoundingClientRect();
    cssW = Math.max(120, rect.width);
    cssH = Math.max(120, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    sceneCanvas.width = Math.round(cssW * dpr);
    sceneCanvas.height = Math.round(cssH * dpr);
    renderer?.resize(cssW, cssH, dpr, quality);
    sceneDirty = true;
  }

  // ---- 交互 ----
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  const onPointerDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('.vp-controls')) return;
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    host.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    camera = orbitCamera(camera, dx, dy, cssH);
    store.camera = camera;
    sceneDirty = true;
  };
  const onPointerUp = (e: PointerEvent) => {
    dragging = false;
    host.releasePointerCapture?.(e.pointerId);
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    camera = zoomCamera(camera, e.deltaY);
    store.camera = camera;
    sceneDirty = true;
  };
  host.addEventListener('pointerdown', onPointerDown);
  host.addEventListener('pointermove', onPointerMove);
  host.addEventListener('pointerup', onPointerUp);
  host.addEventListener('pointercancel', onPointerUp);
  host.addEventListener('wheel', onWheel, { passive: false });

  // ---- 初始化渲染器（优先 WebGPU）----
  async function initRenderer(): Promise<void> {
    let r: FlameRenderer | null = null;
    try {
      r = await WebGPUFlameRenderer.create(flameCanvas);
    } catch (err) {
      console.warn('[viewport] WebGPU 初始化异常，使用 Canvas2D 降级', err);
      r = null;
    }
    if (destroyed) return;
    if (r) {
      renderer = r;
      mode = 'webgpu';
      modeTag.textContent = 'WebGPU · WGSL 体渲染';
      modeTag.className = 'renderer-tag renderer-webgpu';
      bottomHint.textContent = '拖拽旋转 · 滚轮缩放 · WGSL 光线步进体积火焰';
    } else {
      // 移除可能被 WebGPU 占用的 canvas 上下文：getContext('2d') 与 webgpu 可共存于同一 canvas?
      // 一个 canvas 只能有一个上下文类型；WebGPU create 失败前若 getContext('webgpu') 成功但管线失败，
      // 该 canvas 已绑定 webgpu 上下文，不能再取 2d。因此降级时换用新 canvas。
      const fallbackCanvas = document.createElement('canvas');
      fallbackCanvas.className = 'layer layer-flame';
      flameCanvas.replaceWith(fallbackCanvas);
      const c2d = new Canvas2DFlameRenderer(fallbackCanvas);
      renderer = c2d;
      mode = 'canvas2d';
      modeTag.textContent = 'Canvas2D 兼容渲染';
      modeTag.className = 'renderer-tag renderer-2d';
      bottomHint.textContent = '当前环境未启用 WebGPU，使用 Canvas2D 兼容模式（同一仿真结果）';
      renderer.resize(cssW, cssH, dpr, quality);
    }
    loading.remove();
    resize();
  }
  void initRenderer();

  // ---- 主循环 ----
  function frame(now: number): void {
    if (destroyed) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    if (!paused) animTime += dt;
    if (autoRotate && !dragging) {
      camera.yaw += dt * 0.18;
      store.camera = camera;
      sceneDirty = true;
    }

    const result = resultProvider();
    if (result && result.fingerprint !== lastResultFp) {
      lastResultFp = result.fingerprint;
      sceneDirty = true;
      updateConditionHud(result);
    }

    // 场景层（仅脏时重绘）
    if (sceneCtx && sceneDirty && result) {
      sceneCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintBurnerScene(sceneCtx, cssW, cssH, result.burner, camera, {
        showPot,
        potDiameter: result.input.potDiameter,
        potGap: result.input.potGap,
      });
      sceneDirty = false;
    } else if (sceneCtx && sceneDirty && !result) {
      sceneCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sceneCtx.clearRect(0, 0, cssW, cssH);
      sceneDirty = false;
    }

    // 火焰层
    if (renderer && result) {
      try {
        renderer.render(result, camera, animTime);
      } catch (err) {
        console.error('[viewport] 渲染帧错误', err);
      }
    }

    // FPS / 自适应质量
    const instFps = 1 / Math.max(dt, 1e-4);
    fpsEma = fpsEma * 0.92 + instFps * 0.08;
    if (now - fpsCheckAt > 500) {
      fpsCheckAt = now;
      const fpsEl = fpsHud.querySelector('.fps-value') as HTMLElement;
      fpsEl.textContent = fpsEma.toFixed(0);
      fpsEl.className = `fps-value ${fpsEma >= 50 ? 'fps-good' : fpsEma >= 30 ? 'fps-mid' : 'fps-bad'}`;
      (resHud.querySelector('.res-value') as HTMLElement).textContent = `${Math.round(quality * 100)}%`;

      if (fpsEma < 28) {
        lowFpsSince = lowFpsSince || now;
        highFpsSince = 0;
        if (now - lowFpsSince > 900 && quality > 0.55) {
          quality = Math.max(0.55, quality - 0.12);
          renderer?.resize(cssW, cssH, dpr, quality);
        }
      } else if (fpsEma > 55) {
        highFpsSince = highFpsSince || now;
        lowFpsSince = 0;
        if (now - highFpsSince > 2500 && quality < 1) {
          quality = Math.min(1, quality + 0.06);
          renderer?.resize(cssW, cssH, dpr, quality);
        }
      } else {
        lowFpsSince = 0;
        highFpsSince = 0;
      }
    }
  }
  raf = requestAnimationFrame(frame);
  resize();

  function updateConditionHud(result: SimResult): void {
    const c = result.verdict;
    conditionHud.innerHTML = '';
    const colors: Record<string, string> = { blue: '#38bdf8', yellow: '#fbbf24', lift: '#fb923c', flashback: '#f87171' };
    const tag = el('span.badge', {
      style: { color: colors[c.primary], background: colors[c.primary] + '1f', borderColor: colors[c.primary] + '66', fontSize: '13px', padding: '6px 14px' },
    }, el('span.badge-dot', { style: { background: colors[c.primary] } }), c.label);
    const fp = el('span.vp-hud', '指纹 ', el('b.mono', result.fingerprint));
    conditionHud.append(tag, fp);
  }

  return {
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      host.removeEventListener('pointerdown', onPointerDown);
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerup', onPointerUp);
      host.removeEventListener('pointercancel', onPointerUp);
      host.removeEventListener('wheel', onWheel);
      renderer?.dispose();
      host.innerHTML = '';
    },
    setResultProvider(fn) {
      resultProvider = fn;
      sceneDirty = true;
    },
    getMode() {
      return mode;
    },
  };
}
