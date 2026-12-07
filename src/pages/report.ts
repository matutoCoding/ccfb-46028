/** 生成对比报告（HTML 字符串，可打印/另存） */
import type { ExperimentRecord } from '../types';
import { fmtDate, pct } from '../dom';

const REGIME_NAME: Record<string, string> = {
  'normal-blue': '正常蓝焰',
  yellow: '黄焰',
  lift: '离焰',
  flashback: '回火',
};

export function buildReport(records: ExperimentRecord[]): string {
  const rows = records
    .map((r, i) => {
      const p = r.params;
      const res = r.result;
      return `<tr>
<td>${i + 1}</td>
<td>${escapeHtml(r.name)}</td>
<td>${fmtDate(r.createdAt)}</td>
<td>${p.primaryAirRatio.toFixed(2)}</td>
<td>${p.supplyPressure}</td>
<td>${p.windSpeed.toFixed(1)}</td>
<td>${res.actualLoad.toFixed(2)}</td>
<td>${res.flameHeight.toFixed(1)}</td>
<td><b>${REGIME_NAME[res.regime] ?? res.regime}</b></td>
<td>${res.metrics.liftIndex.toFixed(2)} / ${res.metrics.flashbackIndex.toFixed(2)} / ${res.metrics.yellowIndex.toFixed(2)}</td>
<td>${pct(res.thermalEfficiency)}</td>
</tr>`;
    })
    .join('');

  const detail = records
    .map((r) => {
      const p = r.params;
      const res = r.result;
      const ringRows = res.rings
        .map(
          (d) => `<tr><td>${escapeHtml(d.ringName)}</td><td>${d.portCount}</td><td>${d.exitVelocity.toFixed(3)}</td>
<td>${d.laminarSpeed.toFixed(3)}</td><td>${d.velocityRatio.toFixed(2)}</td><td>${d.innerConeHeight.toFixed(1)}</td>
<td>${REGIME_NAME[d.regime] ?? d.regime}</td></tr>`,
        )
        .join('');
      const photo = r.photo?.dataUrl
        ? `<img class="report-photo" src="${r.photo.dataUrl}" alt="实测照片"/>`
        : '<em class="muted">未附实测照片</em>';
      return `<section class="report-section">
<h3>${escapeHtml(r.name)}</h3>
<p class="muted">编号 ${r.id} · ${fmtDate(r.createdAt)} · 标签：${r.tags.join(', ')}</p>
<div class="report-grid">
  <div><h4>输入参数</h4>
    <ul>
      <li>一次空气比 α：${p.primaryAirRatio.toFixed(2)}</li>
      <li>供气压力：${p.supplyPressure} Pa</li>
      <li>风速：${p.windSpeed.toFixed(1)} m/s（风向 ${p.windDirection}°）</li>
      <li>锅底：高 ${p.potHeight} mm，直径 ${p.potDiameter} mm</li>
      <li>参数指纹：#${res.paramsHash.toString(16).padStart(8, '0')}</li>
    </ul>
  </div>
  <div><h4>仿真结果</h4>
    <ul>
      <li>工况判定：<b>${REGIME_NAME[res.regime] ?? res.regime}</b></li>
      <li>热负荷：${res.actualLoad.toFixed(2)} kW；燃气流量：${res.gasFlow.toFixed(3)} m³/h</li>
      <li>火焰高度：${res.flameHeight.toFixed(1)} mm；风偏：${res.flameTilt.toFixed(1)} mm</li>
      <li>热效率：${pct(res.thermalEfficiency)}；吸收功率：${res.absorbedPower.toFixed(2)} kW</li>
    </ul>
  </div>
</div>
<table class="report-table"><thead><tr><th>环</th><th>孔数</th><th>出口流速</th><th>燃烧速度</th><th>v/Sl</th><th>内锥高mm</th><th>工况</th></tr></thead>
<tbody>${ringRows}</tbody></table>
<h4>判定说明</h4><pre class="verdict-text">${escapeHtml(res.verdict)}</pre>
<h4>实测照片</h4>${photo}
${r.compareNote ? `<h4>对比备注</h4><p>${escapeHtml(r.compareNote)}</p>` : ''}
</section>`;
    })
    .join('');

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>燃气灶火焰仿真对比报告</title>
<style>
body{font-family:system-ui,"Microsoft YaHei",sans-serif;margin:32px;color:#1c2330;background:#fff}
h1{border-bottom:3px solid #2b6cb0;padding-bottom:8px}
table{border-collapse:collapse;width:100%;margin:12px 0;font-size:13px}
th,td{border:1px solid #c7d0de;padding:6px 8px;text-align:center}
th{background:#eef3fa}
.report-section{border:1px solid #d4dce8;border-radius:10px;padding:16px 20px;margin:18px 0;page-break-inside:avoid}
.report-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.report-photo{max-width:320px;border:1px solid #999;border-radius:6px}
.verdict-text{white-space:pre-wrap;background:#f6f8fb;padding:10px;border-radius:6px;font-family:inherit}
.muted{color:#68738a}.report-table{font-size:12px}
ul{margin:6px 0;padding-left:20px}
@media print{body{margin:10mm}.report-section{border-color:#999}}
</style></head><body>
<h1>燃气灶火焰形态仿真 · 对比报告</h1>
<p class="muted">生成时间 ${fmtDate(Date.now())} · 共 ${records.length} 组试验 · 指数列依次为 离焰/回火/黄焰（&gt;1 触发）</p>
<table><thead><tr><th>#</th><th>试验名称</th><th>时间</th><th>α</th><th>压力Pa</th><th>风速</th><th>负荷kW</th><th>焰高mm</th><th>工况</th><th>三项指数</th><th>热效率</th></tr></thead>
<tbody>${rows}</tbody></table>
${detail}
</body></html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}
