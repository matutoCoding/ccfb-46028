// 轻量 SVG/Canvas 柱状图（对比报告用，无依赖）
import { h } from './dom';

export interface BarItem {
  label: string;
  value: number;
  display?: string;
  color?: string;
}

/** 在 canvas 上画分组柱状图（单系列） */
export function drawBarChart(canvas: HTMLCanvasElement, items: BarItem[], opts: { unit?: string; height?: number } = {}): void {
  const ctx = canvas.getContext('2d')!;
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const padL = 46;
  const padR = 12;
  const padT = 26;
  const padB = 58;
  const pw = W - padL - padR;
  const ph = H - padT - padB;
  const max = Math.max(1e-6, ...items.map((i) => i.value));
  // 网格
  ctx.strokeStyle = 'rgba(140,170,210,0.16)';
  ctx.fillStyle = 'rgba(170,195,225,0.7)';
  ctx.font = '11px ui-monospace, Consolas, monospace';
  ctx.lineWidth = 1;
  for (let k = 0; k <= 4; k++) {
    const y = padT + ph - (k / 4) * ph;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(W - padR, y);
    ctx.stroke();
    const v = (max * k) / 4;
    ctx.fillText(v >= 100 ? v.toFixed(0) : v.toFixed(1), 6, y + 4);
  }
  const n = items.length;
  const slot = pw / Math.max(1, n);
  const bw = Math.min(54, slot * 0.56);
  items.forEach((it, idx) => {
    const x = padL + slot * idx + (slot - bw) / 2;
    const bh = (it.value / max) * ph;
    const y = padT + ph - bh;
    const color = it.color ?? '#5ec8ff';
    const grad = ctx.createLinearGradient(0, y, 0, padT + ph);
    grad.addColorStop(0, color);
    grad.addColorStop(1, color + '33');
    ctx.fillStyle = grad;
    const r = 4;
    ctx.beginPath();
    ctx.moveTo(x, padT + ph);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.lineTo(x + bw - r, y);
    ctx.quadraticCurveTo(x + bw, y, x + bw, y + r);
    ctx.lineTo(x + bw, padT + ph);
    ctx.closePath();
    ctx.fill();
    // 数值
    ctx.fillStyle = '#e6eefc';
    ctx.font = '600 11px ui-monospace, Consolas, monospace';
    const valTxt = it.display ?? (opts.unit ? `${it.value}${opts.unit}` : String(it.value));
    const tw = ctx.measureText(valTxt).width;
    ctx.fillText(valTxt, x + bw / 2 - tw / 2, y - 6);
    // 标签（旋转 -28°）
    ctx.save();
    ctx.translate(x + bw / 2, padT + ph + 12);
    ctx.rotate(-0.42);
    ctx.fillStyle = 'rgba(190,210,235,0.85)';
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText(it.label.length > 12 ? it.label.slice(0, 11) + '…' : it.label, 0, 0);
    ctx.restore();
  });
}

/** 报告里的图表卡片 */
export function chartCard(title: string, items: BarItem[], unit?: string): HTMLElement {
  const canvas = h('canvas', { class: 'bar-canvas', attrs: { width: '560', height: '260' } }) as HTMLCanvasElement;
  requestAnimationFrame(() => drawBarChart(canvas, items, { unit }));
  return h('div', { class: 'chart-card' }, h('div', { class: 'chart-title', text: title }), canvas);
}

/** 下载文本文件 */
export function downloadText(filename: string, content: string, mime = 'application/json'): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
