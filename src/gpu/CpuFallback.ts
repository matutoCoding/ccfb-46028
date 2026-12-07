/**
 * CPU 2D Canvas 回退渲染器：浏览器不支持 WebGPU 时使用。
 * 同样使用固定 1/30s 逻辑时钟，火焰形态由参数确定性生成。
 */
import { OrbitCamera } from './camera';
import type { FlameRenderState } from './renderState';
import type { RenderStats } from '../types';

const FIXED_DT = 1 / 30;
const REGIME_LABEL = ['正常蓝焰', '黄焰', '离焰', '回火'];

export class CpuFallbackRenderer {
  readonly camera = new OrbitCamera();
  private rafId = 0;
  private simTime = 0;
  private running = false;
  private getState: (() => FlameRenderState | null) | null = null;
  private onStats: ((s: RenderStats) => void) | null = null;
  private frames = 0;
  private accumMs = 0;
  private lastWall = 0;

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
    };
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      this.camera.orbit(e.clientX - lastX, e.clientY - lastY);
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const up = () => { dragging = false; };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      this.camera.zoom(e.deltaY);
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    canvas.addEventListener('wheel', wheel, { passive: false });
    return () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      canvas.removeEventListener('wheel', wheel);
    };
  }

  resetCamera(): void {
    this.camera.reset();
  }

  start(canvas: HTMLCanvasElement, getState: () => FlameRenderState | null): void {
    this.getState = getState;
    this.running = true;
    this.lastWall = performance.now();
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const loop = (now: number) => {
      if (!this.running) return;
      const dt = now - this.lastWall;
      this.lastWall = now;
      this.simTime += FIXED_DT;
      this.frames++;
      this.accumMs += dt;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.floor(canvas.clientWidth * dpr)) {
        canvas.width = Math.floor(canvas.clientWidth * dpr);
        canvas.height = Math.floor(canvas.clientHeight * dpr);
      }
      const state = this.getState ? this.getState() : null;
      if (state) this.draw(ctx, canvas, state);
      if (this.frames >= 60) {
        const avgMs = this.accumMs / this.frames;
        this.onStats?.({
          fps: Math.round(1000 / avgMs),
          frameMs: Math.round(avgMs * 10) / 10,
          resolutionScale: 1,
          gpuAvailable: false,
        });
        this.frames = 0;
        this.accumMs = 0;
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  private draw(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, s: FlameRenderState): void {
    const W = canvas.width;
    const H = canvas.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#12161f');
    grad.addColorStop(1, '#04060c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    const cx = W / 2;
    const groundY = H * 0.78;
    const mmPx = H / 340;
    const yaw = this.camera.yaw;

    // 炉头底盘（椭圆）
    ctx.fillStyle = '#2b2e33';
    ctx.beginPath();
    ctx.ellipse(cx, groundY, s.burnerOuterDiameter * 0.5 * mmPx, 14 * mmPx, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#454a52';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 锅
    if (s.potHeight > 0) {
      const py = groundY - s.potHeight * mmPx;
      const pr = (s.potDiameter / 2) * mmPx;
      ctx.fillStyle = '#3a3e45';
      ctx.fillRect(cx - pr, py - 4, pr * 2, 8);
      ctx.strokeStyle = '#565c66';
      ctx.strokeRect(cx - pr, py - 4, pr * 2, 8);
    }

    const baseColor = `rgb(${Math.round(s.color.r * 255)},${Math.round(s.color.g * 255)},${Math.round(
      s.color.b * 255,
    )})`;
    const windRad = (s.windDirection * Math.PI) / 180;
    const screenTilt = s.flameTiltX * Math.cos(windRad - yaw) * mmPx;

    // 逐环逐孔画火焰（2D 回退，孔数取视觉上限 40）
    for (const ring of s.rings) {
      if (!ring.enabled) continue;
      const n = Math.min(40, Math.max(6, Math.round(ring.portCount)));
      const ringX = ring.radius * mmPx;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + yaw;
        const px = cx + Math.cos(a) * ringX;
        const depth = Math.sin(a);
        const h = s.flameHeight * mmPx * (0.85 + 0.3 * ((ring.radius / 60) % 1));
        const w = ring.portRadius * mmPx * 2.4;
        const tx = px + screenTilt * (0.4 + 0.6 * (ring.radius / 60));
        const flick = Math.sin(this.simTime * 6 + i * 1.7 + s.seed) * h * 0.04;
        const alpha = 0.34 + 0.22 * (depth + 1) * 0.5;

        if (s.regimeCode === 3) {
          // 回火：孔口小红焰
          ctx.fillStyle = `rgba(242,80,40,0.8)`;
          ctx.beginPath();
          ctx.ellipse(px, groundY - 2, w, w * 0.8, 0, 0, Math.PI * 2);
          ctx.fill();
          continue;
        }

        const fg = ctx.createLinearGradient(0, groundY, 0, groundY - h);
        if (s.regimeCode === 1) {
          fg.addColorStop(0, `rgba(90,140,255,${alpha})`);
          fg.addColorStop(0.45, `rgba(255,170,60,${alpha})`);
          fg.addColorStop(1, 'rgba(255,120,30,0)');
        } else if (s.regimeCode === 2) {
          // 离焰：根部空隙
          fg.addColorStop(0, 'rgba(150,170,255,0)');
          fg.addColorStop(0.28, `rgba(150,170,255,${alpha})`);
          fg.addColorStop(1, 'rgba(120,140,255,0)');
        } else {
          fg.addColorStop(0, `rgba(120,180,255,${alpha})`);
          fg.addColorStop(0.55, `rgba(60,110,255,${alpha * 0.7})`);
          fg.addColorStop(1, 'rgba(40,80,255,0)');
        }
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(px - w, groundY);
        ctx.quadraticCurveTo(px - w * 0.6, groundY - h * 0.5, tx - w * 0.25, groundY - h + flick);
        ctx.quadraticCurveTo(tx, groundY - h - 4 + flick, tx + w * 0.25, groundY - h + flick);
        ctx.quadraticCurveTo(px + w * 0.6, groundY - h * 0.5, px + w, groundY);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 内锥提示线
    ctx.strokeStyle = 'rgba(180,220,255,0.55)';
    ctx.lineWidth = 1;
    for (const ring of s.rings) {
      if (!ring.enabled || ring.innerConeHeight <= 0) continue;
      const ry = groundY - ring.innerConeHeight * mmPx;
      const rw = ring.radius * mmPx;
      ctx.beginPath();
      ctx.ellipse(cx + screenTilt * 0.2, ry, rw, rw * 0.28, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(220,230,255,0.85)';
    ctx.font = `${13 * dpr}px system-ui, sans-serif`;
    ctx.fillText(`CPU 回退渲染 · ${REGIME_LABEL[s.regimeCode]} · 火焰高 ${s.flameHeight.toFixed(1)} mm`, 12 * dpr, 22 * dpr);
    ctx.fillStyle = baseColor;
    ctx.fillRect(12 * dpr, 30 * dpr, 16 * dpr, 16 * dpr);
  }
}
