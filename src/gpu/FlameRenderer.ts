/**
 * WebGPU 火焰体渲染器。
 * - 全屏三角形 + 单 fragment shader 光线步进，无传统网格。
 * - 逻辑时钟固定步进 1/30s：第 N 帧时间恒为 N/30，保证同参数两次运行逐帧一致。
 * - 自适应内部分辨率，帧率跌破 28fps 自动降采样以守住 30fps 目标。
 */
import { OrbitCamera, type CameraView } from './camera';
import { FLAME_WGSL } from './wgsl';
import type { FlameRenderState } from './renderState';
import type { RenderStats } from '../types';

const FIXED_DT = 1 / 30;
const UNIFORM_FLOATS = 16 * 4; // 16 个 vec4
const HEAT_SAMPLES = 64;
const SCALE_STEPS = [1, 0.85, 0.7, 0.55];

export class FlameRenderer {
  private device: GPUDevice;
  private context: GPUCanvasContext;
  private pipeline: GPURenderPipeline;
  private uniformBuffer: GPUBuffer;
  private heatBuffer: GPUBuffer;
  private bindGroup: GPUBindGroup;
  private uniformF32 = new Float32Array(UNIFORM_FLOATS);
  private uniformI32: Int32Array;
  private heatF32 = new Float32Array(HEAT_SAMPLES);

  readonly camera = new OrbitCamera();
  private rafId = 0;
  private simTime = 0;
  private frameNo = 0;
  private scaleIndex = 0;
  private fpsEma = 60;
  private lastWall = 0;
  private statAccumFrames = 0;
  private statAccumMs = 0;
  private running = false;
  private getState: (() => FlameRenderState | null) | null = null;
  private onStats: ((s: RenderStats) => void) | null = null;

  private constructor(
    device: GPUDevice,
    context: GPUCanvasContext,
    format: GPUTextureFormat,
  ) {
    this.device = device;
    this.context = context;
    this.uniformBuffer = device.createBuffer({
      size: UNIFORM_FLOATS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.heatBuffer = device.createBuffer({
      size: HEAT_SAMPLES * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.uniformI32 = new Int32Array(this.uniformF32.buffer);

    const module = device.createShaderModule({ code: FLAME_WGSL });
    this.pipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module, entryPoint: 'vsFull' },
      fragment: {
        module,
        entryPoint: 'fsMain',
        targets: [{ format }],
      },
      primitive: { topology: 'triangle-list' },
    });
    this.bindGroup = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: { buffer: this.heatBuffer } },
      ],
    });
  }

  static async create(canvas: HTMLCanvasElement): Promise<FlameRenderer> {
    if (!navigator.gpu) throw new Error('当前浏览器不支持 WebGPU');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('未找到可用 GPU 适配器');
    const device = await adapter.requestDevice();
    const context = canvas.getContext('webgpu');
    if (!context) throw new Error('无法获取 WebGPU 画布上下文');
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format, alphaMode: 'opaque' });
    return new FlameRenderer(device, context, format);
  }

  setStatsCallback(cb: (s: RenderStats) => void): void {
    this.onStats = cb;
  }

  attachControls(canvas: HTMLCanvasElement): () => void {
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    const down = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      this.camera.orbit(e.clientX - lastX, e.clientY - lastY);
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const up = (e: PointerEvent) => {
      dragging = false;
      try { canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      this.camera.zoom(e.deltaY);
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', wheel, { passive: false });
    return () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('wheel', wheel);
    };
  }

  resize(canvas: HTMLCanvasElement): void {
    const scale = SCALE_STEPS[this.scaleIndex];
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.floor(canvas.clientWidth * dpr * scale));
    const h = Math.max(2, Math.floor(canvas.clientHeight * dpr * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  start(canvas: HTMLCanvasElement, getState: () => FlameRenderState | null): void {
    this.getState = getState;
    this.running = true;
    this.lastWall = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      const wallDt = now - this.lastWall;
      this.lastWall = now;
      this.fpsEma = this.fpsEma * 0.92 + (1000 / Math.max(1, wallDt)) * 0.08;
      this.statAccumFrames++;
      this.statAccumMs += wallDt;

      this.resize(canvas);
      this.simTime += FIXED_DT;
      this.frameNo++;
      const state = this.getState ? this.getState() : null;
      if (state) {
        this.writeUniforms(state, this.camera.view());
        this.renderFrame();
      }

      // 每 60 帧评估一次自适应分辨率
      if (this.statAccumFrames >= 60) {
        const avgMs = this.statAccumMs / this.statAccumFrames;
        const avgFps = 1000 / avgMs;
        if (avgFps < 28 && this.scaleIndex < SCALE_STEPS.length - 1) {
          this.scaleIndex++;
        } else if (avgFps > 48 && this.scaleIndex > 0) {
          this.scaleIndex--;
        }
        this.onStats?.({
          fps: Math.round(this.fpsEma),
          frameMs: Math.round(avgMs * 10) / 10,
          resolutionScale: SCALE_STEPS[this.scaleIndex],
          gpuAvailable: true,
        });
        this.statAccumFrames = 0;
        this.statAccumMs = 0;
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  resetCamera(): void {
    this.camera.reset();
  }

  private writeUniforms(state: FlameRenderState, cam: CameraView): void {
    const u = this.uniformF32;
    const canvas = this.context.canvas as HTMLCanvasElement;
    u.set([canvas.width, canvas.height, 1 / canvas.width, 1 / canvas.height], 0);
    u.set([this.simTime, FIXED_DT, state.seed, this.frameNo], 4);
    u.set([...cam.pos, 0], 8);
    u.set([...cam.right, 0], 12);
    u.set([...cam.up, 0], 16);
    u.set([...cam.fwd, cam.tanHalf], 20);

    const tiltRad = (state.windDirection * Math.PI) / 180;
    u.set(
      [
        state.flameHeight,
        state.flameTiltX * Math.cos(tiltRad),
        state.flameTiltX * Math.sin(tiltRad),
        state.windSpeed,
      ],
      24,
    );
    u.set([state.color.r, state.color.g, state.color.b, state.regimeCode], 28);
    u.set(
      [state.primaryAirRatio, state.densityScale, state.potHeight, state.potDiameter / 2],
      32,
    );
    u.set([state.burnerOuterDiameter, state.rings.length, 0, 0], 36);

    const rRad = [0, 0, 0, 0];
    const rPort = [0, 0, 0, 0];
    const rTilt = [0, 0, 0, 0];
    const rEn = [0, 0, 0, 0];
    const rCone = [0, 0, 0, 0];
    const rCount = [0, 0, 0, 0];
    state.rings.slice(0, 4).forEach((r, i) => {
      rRad[i] = r.radius;
      rPort[i] = r.portRadius;
      rTilt[i] = r.tiltRad;
      rEn[i] = r.enabled ? 1 : 0;
      rCone[i] = r.innerConeHeight;
      rCount[i] = Math.max(1, Math.round(r.portCount));
    });
    u.set(rRad, 40);
    u.set(rPort, 44);
    u.set(rTilt, 48);
    u.set(rEn, 52);
    // ringPorts: vec4<i32>，第 15 个 vec4 → 浮点偏移 56
    this.uniformI32.set(rCount, 56);
    // innerConeH: vec4<f32>，第 16 个 vec4 → 浮点偏移 60
    u.set(rCone, 60);

    // 热流剖面（按峰值归一化供着色器取色）
    const profile = state.result.heatProfile;
    let peak = 1;
    for (const v of profile) peak = Math.max(peak, v);
    for (let i = 0; i < HEAT_SAMPLES; i++) this.heatF32[i] = profile[i] / peak;
    this.device.queue.writeBuffer(this.heatBuffer, 0, this.heatF32);
    this.device.queue.writeBuffer(this.uniformBuffer, 0, this.uniformF32);
  }

  private renderFrame(): void {
    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.context.getCurrentTexture().createView(),
          clearValue: { r: 0.02, g: 0.025, b: 0.04, a: 1 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.draw(3);
    pass.end();
    this.device.queue.submit([encoder.finish()]);
  }
}
