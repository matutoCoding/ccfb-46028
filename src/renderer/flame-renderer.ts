/**
 * WebGPU 体渲染器。
 * - 体素场仅在参数变化时上传一次 3D 纹理
 * - 逐帧只更新两个 uniform(相机/时间), raymarch 固定 112 步
 * - FPS 连续低于 30 时自动降渲染分辨率(0.85 → 0.7 → 0.55)
 */
import raymarchShader from './raymarch.wgsl?raw';
import type { SimResult } from '../sim/types';
import type { VoxelField } from '../sim/voxel-field';
import { clamp, rad } from '../sim/rng';
import { invert4, lookAt, multiply4, perspective } from './mat4';

const CAM_SIZE = 80; // mat4(64) + vec3(12) + pad(4)
const PRM_SIZE = 80; // 见 WGSL Params 布局
const STEP_SCALES = [1, 0.85, 0.7, 0.55];

export interface RenderParams {
  time: number;
  windSpeed: number;
  windDirection: number;
  fieldSize: [number, number, number];
  burnerRadius: number;
  flameColor: [number, number, number];
  regime: number;
}

export class FlameRenderer {
  private device!: GPUDevice;
  private context!: GPUCanvasContext;
  private format!: GPUTextureFormat;
  private pipeline!: GPURenderPipeline;
  private bindGroup!: GPUBindGroup;
  private camBuffer!: GPUBuffer;
  private prmBuffer!: GPUBuffer;
  private volumeTex!: GPUTexture;
  private sampler!: GPUSampler;
  private canvas: HTMLCanvasElement;
  private raf = 0;
  private running = false;
  private startMs = 0;

  // 轨道相机
  private azimuth = Math.PI * 0.25;
  private elevation = 0.32;
  private distance = 260;
  private target: [number, number, number] = [0, 55, 0];
  private dragging = false;
  private lastPointer: [number, number] = [0, 0];

  // FPS 与自适应
  private frameTimes: number[] = [];
  private lastFrameMs = 0;
  private scaleIdx = 0;
  private lowFpsStreak = 0;
  fps = 0;
  onFps?: (fps: number, scale: number) => void;

  private currentParams: RenderParams | null = null;
  private disposed = false;

  private constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
  }

  static async create(canvas: HTMLCanvasElement): Promise<FlameRenderer> {
    if (!('gpu' in navigator)) {
      throw new Error('当前浏览器不支持 WebGPU, 请使用 Chrome/Edge 113+');
    }
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('未找到可用 GPU 适配器');
    const device = await adapter.requestDevice();
    const r = new FlameRenderer(canvas);
    r.device = device;
    const context = canvas.getContext('webgpu');
    if (!context) throw new Error('无法获取 WebGPU canvas context');
    r.context = context;
    r.format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format: r.format, alphaMode: 'opaque' });
    r.initPipeline();
    r.bindPointer();
    return r;
  }

  private initPipeline(): void {
    this.camBuffer = this.device.createBuffer({ size: CAM_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.prmBuffer = this.device.createBuffer({ size: PRM_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.sampler = this.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      mipmapFilter: 'nearest',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
      addressModeW: 'clamp-to-edge',
    });

    const module = this.device.createShaderModule({ code: raymarchShader });
    this.pipeline = this.device.createRenderPipeline({
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-list' },
    });
  }

  /** 上传新体素场并重建绑定组 */
  uploadField(field: VoxelField, result: SimResult): void {
    if (this.volumeTex) this.volumeTex.destroy();
    this.volumeTex = this.device.createTexture({
      size: { width: field.resX, height: field.resY, depthOrArrayLayers: field.resZ },
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      dimension: '3d',
    });
    this.device.queue.writeTexture(
      { texture: this.volumeTex },
      // 显式拷贝到独立 ArrayBuffer, 满足 WebGPU 类型约束
      new Uint8Array(field.data),
      { bytesPerRow: field.resX * 4, rowsPerImage: field.resY },
      { width: field.resX, height: field.resY, depthOrArrayLayers: field.resZ },
    );
    this.bindGroup = this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.camBuffer } },
        { binding: 1, resource: { buffer: this.prmBuffer } },
        { binding: 2, resource: this.volumeTex.createView() },
        { binding: 3, resource: this.sampler },
      ],
    });
    const maxDim = Math.max(result.field.sizeMM[0], result.field.sizeMM[1]);
    this.distance = maxDim * 1.55;
    this.target = [0, result.field.sizeMM[1] * 0.38, 0];
  }

  private bindPointer(): void {
    const el = this.canvas;
    el.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastPointer = [e.clientX, e.clientY];
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastPointer[0];
      const dy = e.clientY - this.lastPointer[1];
      this.lastPointer = [e.clientX, e.clientY];
      this.azimuth -= dx * 0.008;
      this.elevation = clamp(this.elevation + dy * 0.008, -0.15, 1.35);
    });
    const end = (e: PointerEvent): void => {
      this.dragging = false;
      try { el.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.distance = clamp(this.distance * (1 + e.deltaY * 0.001), 80, 900);
    }, { passive: false });
  }

  setParams(p: RenderParams): void {
    this.currentParams = p;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.startMs = performance.now();
    this.lastFrameMs = this.startMs;
    const loop = (now: number): void => {
      if (!this.running || this.disposed) return;
      this.raf = requestAnimationFrame(loop);
      this.frame(now);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const scale = STEP_SCALES[this.scaleIdx];
    const w = Math.max(2, Math.round(rect.width * scale * (window.devicePixelRatio || 1)));
    const h = Math.max(2, Math.round(rect.height * scale * (window.devicePixelRatio || 1)));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  private frame(now: number): void {
    this.resize();
    const dt = now - this.lastFrameMs;
    this.lastFrameMs = now;
    if (dt > 0 && dt < 250) {
      this.frameTimes.push(dt);
      if (this.frameTimes.length > 60) this.frameTimes.shift();
      if (this.frameTimes.length === 60) {
        const avg = this.frameTimes.reduce((a, b) => a + b, 0) / 60;
        this.fps = 1000 / avg;
        this.onFps?.(this.fps, STEP_SCALES[this.scaleIdx]);
        if (this.fps < 30 && this.scaleIdx < STEP_SCALES.length - 1) {
          this.lowFpsStreak++;
          if (this.lowFpsStreak >= 2) {
            this.scaleIdx++;
            this.lowFpsStreak = 0;
          }
        } else if (this.fps > 45 && this.scaleIdx > 0) {
          this.scaleIdx--; // 负载恢复后回升
        } else {
          this.lowFpsStreak = 0;
        }
      }
    }

    const p = this.currentParams;
    if (!p || !this.bindGroup) return;

    // ---- 相机矩阵 ----
    const ce = Math.cos(this.elevation);
    const camPos: [number, number, number] = [
      this.target[0] + this.distance * ce * Math.cos(this.azimuth),
      this.target[1] + this.distance * Math.sin(this.elevation),
      this.target[2] + this.distance * ce * Math.sin(this.azimuth),
    ];
    const view = lookAt(camPos, this.target, [0, 1, 0]);
    const aspect = this.canvas.width / this.canvas.height;
    const proj = perspective(rad(50), aspect, 1, 3000);
    const invViewProj = invert4(multiply4(proj, view));

    const camData = new Float32Array(CAM_SIZE / 4);
    camData.set(invViewProj, 0);
    camData.set(camPos, 16);
    this.device.queue.writeBuffer(this.camBuffer, 0, camData);

    // ---- 渲染参数 ----
    const prm = new Float32Array(PRM_SIZE / 4);
    let o = 0;
    prm[o++] = (now - this.startMs) / 1000;
    prm[o++] = p.windSpeed;
    prm[o++] = Math.cos(rad(p.windDirection));
    prm[o++] = Math.sin(rad(p.windDirection));
    prm[o++] = p.fieldSize[0];
    prm[o++] = p.fieldSize[1];
    prm[o++] = p.fieldSize[2];
    prm[o++] = p.burnerRadius;
    prm[o++] = p.flameColor[0];
    prm[o++] = p.flameColor[1];
    prm[o++] = p.flameColor[2];
    prm[o++] = 1.0; // alphaScale
    prm[o++] = p.regime;
    prm[o++] = aspect;
    o += 2; // pad
    this.device.queue.writeBuffer(this.prmBuffer, 0, prm);

    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: this.context.getCurrentTexture().createView(),
        clearValue: { r: 0.01, g: 0.012, b: 0.018, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.draw(3);
    pass.end();
    this.device.queue.submit([encoder.finish()]);
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
    this.volumeTex?.destroy();
    this.camBuffer?.destroy();
    this.prmBuffer?.destroy();
  }
}
