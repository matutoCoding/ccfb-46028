// 火焰视图：管理 canvas、WebGPU/Canvas2D 后端选择、轨道交互、动画循环与自适应画质
import { h } from '../ui/dom';
import { store } from '../state/store';
import { Canvas2DFlameBackend, DEFAULT_CAMERA, type CameraState, type RenderFrame } from './flame2d';
import { WebGPUFlameBackend } from './webgpu-flame';
import type { SimulationResult, SimParams } from '../core/types';

export interface FrameSource {
  getParams(): SimParams;
  getResult(): SimulationResult;
}

interface Backend {
  kind: 'webgpu' | '2d';
  render(f: RenderFrame): void;
  resize(): void;
  setQuality?(q: { scale: number; steps: number }): void;
  dispose(): void;
}

export class FlameView {
  readonly wrap: HTMLElement;
  private source: FrameSource;
  private canvas: HTMLCanvasElement | null = null;
  private backend: Backend | null = null;
  camera: CameraState = { ...DEFAULT_CAMERA };
  private raf = 0;
  private lastTs = 0;
  private time = 0;
  private running = true;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private ro: ResizeObserver | null = null;
  private fpsEma = 60;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private fpsTimer = 0;
  private adaptTimer = 0;
  private adaptScale = 0.85;
  private adaptSteps = 56;
  private qualityKey = '';
  private destroyed = false;
  private loadingEl: HTMLElement;
  private onFps?: (fps: number, scale: number, kind: string) => void;

  constructor(wrap: HTMLElement, source: FrameSource, onFps?: (fps: number, scale: number, kind: string) => void) {
    this.wrap = wrap;
    this.source = source;
    this.onFps = onFps;
    this.loadingEl = h('div', { class: 'vp-loading' }, h('div', { class: 'spinner' }), h('span', {}, '正在初始化 WebGPU 体渲染…'));
    wrap.appendChild(this.loadingEl);
    void this.init();
  }

  private qualityParams(): { scale: number; steps: number; auto: boolean } {
    const q = store.prefs.quality;
    if (q === 'high') return { scale: 1, steps: 66, auto: false };
    if (q === 'medium') return { scale: 0.82, steps: 52, auto: false };
    if (q === 'low') return { scale: 0.6, steps: 40, auto: false };
    return { scale: this.adaptScale, steps: this.adaptSteps, auto: true };
  }

  private async init(): Promise<void> {
    const prefer2d = store.prefs.rendererPref === '2d';
    let backend: Backend | null = null;

    if (!prefer2d) {
      const canvas = this.createCanvas();
      this.canvas = canvas;
      try {
        const q = this.qualityParams();
        const wg = await WebGPUFlameBackend.create(canvas, { scale: q.scale, steps: q.steps });
        if (wg) {
          backend = wg;
          store.runtime.gpuAvailable = true;
        } else {
          store.runtime.gpuAvailable = false;
          canvas.remove();
          this.canvas = null;
        }
      } catch (e) {
        console.warn('WebGPU 初始化异常，回退 Canvas2D', e);
        store.runtime.gpuAvailable = false;
        canvas.remove();
        this.canvas = null;
      }
    }

    if (!backend) {
      const canvas = this.createCanvas();
      this.canvas = canvas;
      backend = new Canvas2DFlameBackend(canvas);
      store.runtime.gpuAvailable = store.runtime.gpuAvailable ?? false;
    }

    if (this.destroyed) {
      backend.dispose();
      return;
    }
    this.backend = backend;
    store.runtime.renderer = backend.kind;
    this.loadingEl?.remove();

    this.ro = new ResizeObserver(() => this.backend?.resize());
    this.ro.observe(this.wrap);
    this.attachPointer();
    this.lastTs = performance.now();
    this.loop(this.lastTs);
  }

  private createCanvas(): HTMLCanvasElement {
    const c = h('canvas', { class: 'sim-canvas', attrs: { 'aria-label': '火焰仿真视图' } }) as HTMLCanvasElement;
    this.wrap.appendChild(c);
    return c;
  }

  private attachPointer(): void {
    const c = this.canvas;
    if (!c) return;
    c.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.camera.yaw += dx * 0.0085;
      this.camera.pitch = Math.min(1.05, Math.max(0.06, this.camera.pitch + dy * 0.005));
    });
    const end = (e: PointerEvent) => {
      this.dragging = false;
      try {
        c.releasePointerCapture(e.pointerId);
      } catch {
        /* noop */
      }
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.camera.zoom = Math.min(2.4, Math.max(0.55, this.camera.zoom * Math.exp(-e.deltaY * 0.0011)));
      },
      { passive: false },
    );
  }

  resetCamera(): void {
    this.camera = { ...DEFAULT_CAMERA };
  }

  /** 运行时 WebGPU 设备丢失：销毁 WebGPU 后端并在新 canvas 上启用 Canvas2D */
  private switchTo2D(): void {
    console.warn('WebGPU 运行时不可用，切换到 Canvas2D 渲染');
    const old = this.backend;
    this.backend = null;
    try {
      old?.dispose();
    } catch {
      /* noop */
    }
    this.canvas?.remove();
    this.canvas = this.createCanvas();
    this.backend = new Canvas2DFlameBackend(this.canvas);
    store.runtime.renderer = '2d';
    store.runtime.gpuAvailable = false;
    this.attachPointer();
  }

  private loop = (ts: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (ts - this.lastTs) / 1000 || 0.016);
    this.lastTs = ts;

    if (!store.prefs.paused) {
      this.time += dt;
      if (store.prefs.autoRotate && !this.dragging) this.camera.yaw += dt * 0.14;
    }

    // 画质参数变化（手动切换）时应用
    const q = this.qualityParams();
    const key = `${store.prefs.quality}-${q.scale.toFixed(2)}-${q.steps}`;
    if (key !== this.qualityKey) {
      this.qualityKey = key;
      this.backend?.setQuality?.({ scale: q.scale, steps: q.steps });
    }

    const params = this.source.getParams();
    const result = this.source.getResult();
    const frame: RenderFrame = {
      params,
      result,
      time: this.time,
      camera: this.camera,
      showPot: store.prefs.showPot,
    };
    this.backend?.render(frame);

    // WebGPU 运行时设备丢失/渲染失败 -> 热回退到 Canvas2D（不中断动画循环）
    if (this.backend?.kind === 'webgpu' && (this.backend as WebGPUFlameBackend).isLost) {
      this.switchTo2D();
    }

    // FPS 统计与自适应
    this.fpsFrames++;
    this.fpsTimer += dt;
    this.fpsAccum += dt;
    if (this.fpsTimer >= 0.5) {
      const fps = this.fpsFrames / this.fpsAccum;
      this.fpsEma = this.fpsEma * 0.6 + fps * 0.4;
      store.runtime.fps = Math.round(this.fpsEma);
      store.runtime.scale = q.scale;
      this.onFps?.(Math.round(this.fpsEma), q.scale, this.backend?.kind ?? 'unknown');
      this.fpsFrames = 0;
      this.fpsAccum = 0;
      this.fpsTimer = 0;
    }
    if (q.auto && this.backend?.kind === 'webgpu') {
      this.adaptTimer += dt;
      if (this.adaptTimer >= 1.6) {
        this.adaptTimer = 0;
        if (this.fpsEma < 27 && this.adaptScale > 0.55) {
          this.adaptScale = Math.max(0.55, this.adaptScale - 0.12);
          this.adaptSteps = Math.max(38, this.adaptSteps - 6);
        } else if (this.fpsEma > 56 && this.adaptScale < 1) {
          this.adaptScale = Math.min(1, this.adaptScale + 0.06);
          this.adaptSteps = Math.min(64, this.adaptSteps + 4);
        }
      }
    }
  };

  destroy(): void {
    this.destroyed = true;
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    this.backend?.dispose();
    this.canvas?.remove();
    this.loadingEl?.remove();
  }
}
