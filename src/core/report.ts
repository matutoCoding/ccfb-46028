// 试验对比报告：生成自包含 HTML（内嵌缩略图与指标表）并下载
import { REGIME_META, type ExperimentRecord } from './types';
import { fmt } from '../ui/dom';

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

function bar(v: number, max: number, color: string): string {
  const pct = Math.round(Math.min(1, v / max) * 100);
  return `<div style="background:#1c2740;border-radius:6px;height:10px;overflow:hidden"><div style="width:${pct}%;height:100%;background:${color};border-radius:6px"></div></div>`;
}

export function buildCompareReport(records: ExperimentRecord[]): string {
  const now = new Date();
  const maxH = Math.max(...records.map((r) => r.result.flame.outerHeightMm), 1);
  const maxEta = Math.max(...records.map((r) => r.result.efficiency.eta), 0.7);
  const maxP = Math.max(...records.map((r) => r.result.totalPowerKw), 1);
  const rows = records
    .map((r) => {
      const m = REGIME_META[r.result.regime];
      const p = r.params;
      return `<tr>
        <td class="name">${esc(r.name)}</td>
        <td>${esc(p.burner.model)}</td>
        <td>${esc(p.gas.name)}</td>
        <td class="mono">${p.primaryAir.toFixed(2)}</td>
        <td class="mono">${p.windSpeed.toFixed(1)}</td>
        <td><span class="badge" style="color:${m.color};border-color:${m.color}55;background:${m.color}18">${m.label}</span></td>
        <td class="mono">${fmt(r.result.totalPowerKw, 2)}</td>
        <td class="mono">${fmt(r.result.flame.outerHeightMm, 1)}</td>
        <td class="mono">${Math.round(r.result.flame.flameTempC)}</td>
        <td class="mono">${(r.result.efficiency.eta * 100).toFixed(1)}%</td>
        <td class="mono">${fmt(r.result.heat.maxKwM2, 0)}</td>
        <td class="mono">${r.result.hash}</td>
      </tr>`;
    })
    .join('');

  const cards = records
    .map((r) => {
      const m = REGIME_META[r.result.regime];
      const p = r.params;
      const img = r.thumbDataUrl ? `<img src="${r.thumbDataUrl}" alt="缩略图"/>` : '';
      return `<section class="card">
        <div class="thumb">${img}<span class="badge" style="color:${m.color};border-color:${m.color}55;background:${m.color}18">${m.label}</span></div>
        <h3>${esc(r.name)}</h3>
        <div class="kv">
          <span>炉头 / 气源</span><b>${esc(p.burner.model)} · ${esc(p.gas.name)}（${p.gas.calorificValue} MJ/m³，${p.gas.pressureKpa} kPa）</b>
          <span>火孔布置</span><b>外 ${p.burner.outer.holeCount}×Φ${p.burner.outer.holeDiameterMm} / 内 ${p.burner.inner.holeCount}×Φ${p.burner.inner.holeDiameterMm}</b>
          <span>一次空气 α</span><b>${p.primaryAir.toFixed(2)}</b>
          <span>横风 / 锅高 / 锅径</span><b>${p.windSpeed.toFixed(1)} m/s @${p.windDirDeg}° · ${p.potHeightMm}mm · Φ${p.potRadiusMm}mm</b>
          <span>热功率 / 燃气流量</span><b>${fmt(r.result.totalPowerKw, 2)} kW · ${fmt(r.result.totalGasFlowM3h, 3)} m³/h</b>
          <span>外焰 / 内焰高度</span><b>${fmt(r.result.flame.outerHeightMm, 1)} / ${fmt(r.result.flame.innerHeightMm, 1)} mm</b>
          <span>黄焰系数 / 焰温</span><b>${r.result.flame.yellowMix.toFixed(2)} · ${r.result.flame.flameTempC} ℃</b>
          <span>热效率估计</span><b>${(r.result.efficiency.eta * 100).toFixed(1)}%</b>
          <span>峰值热流 / 不均匀度</span><b>${fmt(r.result.heat.maxKwM2, 0)} kW/m² · CV ${r.result.heat.uniformityCv.toFixed(2)}</b>
        </div>
        <div class="bars">
          <div><label>外焰高度 ${fmt(r.result.flame.outerHeightMm, 0)}mm</label>${bar(r.result.flame.outerHeightMm, maxH, '#38bdf8')}</div>
          <div><label>热效率 ${(r.result.efficiency.eta * 100).toFixed(1)}%</label>${bar(r.result.efficiency.eta, maxEta, '#34d399')}</div>
          <div><label>热功率 ${fmt(r.result.totalPowerKw, 1)}kW</label>${bar(r.result.totalPowerKw, maxP, '#fb923c')}</div>
        </div>
        <p class="verdict">${esc(r.result.verdict)}</p>
        ${r.note ? `<p class="note">试验备注：${esc(r.note)}</p>` : ''}
      </section>`;
    })
    .join('');

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"/>
<title>燃气灶火焰试验对比报告 · ${now.toLocaleDateString('zh-CN')}</title>
<style>
  *{box-sizing:border-box} body{margin:0;font-family:"Segoe UI","Microsoft YaHei",sans-serif;background:#0a0f1c;color:#e8eefc;padding:32px}
  h1{font-size:24px;margin:0 0 4px} .sub{color:#8b97b3;font-size:13px;margin-bottom:24px}
  h2{font-size:17px;margin:28px 0 12px;border-left:4px solid #38bdf8;padding-left:10px}
  table{width:100%;border-collapse:collapse;font-size:12.5px;background:#121a2c;border-radius:12px;overflow:hidden}
  th,td{padding:9px 10px;border-bottom:1px solid #24304d;text-align:center;white-space:nowrap}
  th{background:#172138;color:#aab6d4;font-weight:600} td.name{text-align:left;white-space:normal;min-width:160px;font-weight:600}
  .mono{font-family:Consolas,monospace} .badge{display:inline-block;padding:2px 10px;border-radius:999px;border:1px solid;font-size:12px;font-weight:700}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(380px,1fr));gap:16px}
  .card{background:#121a2c;border:1px solid #24304d;border-radius:14px;padding:16px}
  .thumb{position:relative;border-radius:10px;overflow:hidden;margin-bottom:12px;aspect-ratio:16/10;background:#070b15}
  .thumb img{width:100%;height:100%;object-fit:cover;display:block} .thumb .badge{position:absolute;top:8px;left:8px}
  .card h3{font-size:15px;margin:0 0 10px}
  .kv{display:grid;grid-template-columns:110px 1fr;gap:5px 10px;font-size:12.5px;margin-bottom:12px}
  .kv span{color:#7482a6} .kv b{font-weight:600;text-align:right}
  .bars div{margin-bottom:8px} .bars label{font-size:11.5px;color:#aab6d4;display:block;margin-bottom:3px}
  .verdict{font-size:12px;color:#c7d2ee;background:rgba(56,189,248,.07);border:1px solid rgba(56,189,248,.25);border-radius:9px;padding:9px 11px;line-height:1.6}
  .note{font-size:12px;color:#8b97b3;margin-top:8px}
  footer{margin-top:30px;color:#7482a6;font-size:12px;text-align:center}
  @media print{body{background:#fff;color:#000}.card,table{border-color:#999;background:#fff}}
</style></head><body>
<h1>燃气灶火焰形态仿真与检测 · 试验对比报告</h1>
<div class="sub">焰检实验室 Gas-Flame Lab · 生成时间 ${now.toLocaleString('zh-CN')} · 对比样本 ${records.length} 组 · 模型版本 ${records[0]?.result.modelVersion ?? ''} · 所有结果由确定性仿真引擎计算，参数指纹可复核</div>
<h2>指标总表</h2>
<table><thead><tr><th>试验</th><th>炉头</th><th>气源</th><th>α</th><th>风m/s</th><th>工况</th><th>功率kW</th><th>外焰mm</th><th>焰温℃</th><th>热效率</th><th>峰热流</th><th>参数哈希</th></tr></thead>
<tbody>${rows}</tbody></table>
<h2>逐组详情</h2>
<div class="grid">${cards}</div>
<footer>本报告由浏览器端 TypeScript + WebGPU(WGSL) 火焰仿真系统生成 · 仿真为工程近似模型，实测照片叠加检测用于试验标定参考</footer>
</body></html>`;
}

export function downloadReport(records: ExperimentRecord[]): void {
  const html = buildCompareReport(records);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `火焰试验对比报告_${new Date().toISOString().slice(0, 10)}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
