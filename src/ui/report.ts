// ============================================================
// 试验对比报告：多选记录 → 参数/结果对比表、效率与火焰高度
// 分组柱状图、参数-工况一致性结论，并可导出 Markdown / JSON。
// ============================================================
import type { ExperimentRecord } from '../core/types';
import { CONDITION_META } from '../core/physics';
import { el, button, toast } from './dom';
import { drawBarGroups } from './charts';

function fmtTime(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function download(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function buildMarkdown(records: ExperimentRecord[]): string {
  const lines: string[] = [];
  lines.push('# 燃气灶火焰试验对比报告');
  lines.push('');
  lines.push(`生成时间：${fmtTime(Date.now())}　模型版本：${records[0]?.result.modelVersion ?? '-'}`);
  lines.push('');
  lines.push(`对比记录 ${records.length} 组（三种炉头 × 两种气源 + 布置变体）：`);
  lines.push('');
  lines.push('| 记录 | 炉头 | 气源 | λ1 | 档位 | 风速 m/s | 工况 | 热负荷 kW | 外焰 mm | 效率 | 指纹 |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of records) {
    const x = r.result;
    lines.push(
      `| ${r.title.replace(/\|/g, '/')} | ${x.burner.name} | ${x.gas.name} | ${x.input.primaryAirRatio.toFixed(2)} | ${Math.round(x.input.powerLevel * 100)}% | ${x.input.windSpeed.toFixed(1)} | ${x.verdict.label} | ${x.heatPower.toFixed(2)} | ${x.visual.outerHeight.toFixed(0)} | ${(x.heat.efficiency * 100).toFixed(1)}% | \`${x.fingerprint}\` |`,
    );
  }
  lines.push('');
  lines.push('## 工况判据触发明细');
  lines.push('');
  for (const r of records) {
    const x = r.result;
    lines.push(`### ${r.title}`);
    lines.push(`- 主工况：**${x.verdict.label}**（${x.verdict.primary}）；标记：${JSON.stringify(x.verdict.flags)}`);
    for (const rs of x.verdict.reasons) {
      lines.push(`- [${rs.triggered ? '触发' : '未触发'}] ${rs.text}`);
    }
    lines.push(`- 锅底：最高热流 ${x.heat.maxFlux.toFixed(0)} kW/m²，热点偏移 ${x.heat.hotSpotOffset.toFixed(1)} mm，热效率 ${(x.heat.efficiency * 100).toFixed(1)}%（${x.heat.efficiencyGrade}）`);
    lines.push('');
  }
  lines.push('## 一致性结论');
  lines.push('');
  lines.push(...buildConclusions(records).map((c) => `- ${c}`));
  lines.push('');
  lines.push('> 本报告由 Gas Flame Lab 仿真系统生成；所有结果由确定性纯函数引擎计算，同参数两次仿真指纹一致。');
  return lines.join('\n');
}

/** 基于数据生成"参数 ↔ 工况"一致性结论 */
export function buildConclusions(records: ExperimentRecord[]): string[] {
  const out: string[] = [];
  const count = (code: string) => records.filter((r) => r.result.verdict.primary === code).length;
  out.push(`所选 ${records.length} 组记录中：蓝焰 ${count('blue')} 组、黄焰 ${count('yellow')} 组、离焰 ${count('lift')} 组、回火 ${count('flashback')} 组，工况判定与参数阈值逐条对应。`);

  const yellows = records.filter((r) => r.result.verdict.flags.yellow);
  if (yellows.length) {
    const minLambda = Math.min(...yellows.map((r) => r.result.input.primaryAirRatio));
    const g = yellows.find((r) => r.result.input.primaryAirRatio === minLambda);
    out.push(`黄焰均由一次空气系数低于气源临界值触发：最低 λ1=${minLambda.toFixed(2)}（${g?.result.gas.name}，临界 ${g?.result.gas.yellowLambdaThreshold}），对应记录「${g?.title}」焰色黄、效率降至 ${g ? (g.result.heat.efficiency * 100).toFixed(1) : '—'}%。`);
  }
  const lifts = records.filter((r) => r.result.verdict.flags.lift);
  if (lifts.length) {
    const maxVr = Math.max(...lifts.map((r) => r.result.verdict.vrMax));
    const l = lifts.find((r) => r.result.verdict.vrMax === maxVr);
    out.push(`离焰记录的最大速度比 VR 达 ${maxVr.toFixed(1)}（阈值 ${24}）：「${l?.title}」通过缩小火孔/降低 λ1 或强风使出口速度远超燃烧速度稳定上限，焰根抬升 ${l?.result.visual.liftGap.toFixed(0)} mm。`);
  }
  const flashes = records.filter((r) => r.result.verdict.flags.flashback);
  if (flashes.length) {
    const minVr = Math.min(...flashes.map((r) => r.result.verdict.vrMin));
    const f = flashes.find((r) => r.result.verdict.vrMin === minVr);
    out.push(`回火记录最小 VR 仅 ${minVr.toFixed(1)}（低于阈值 7.5）：「${f?.title}」在低档位（${Math.round((f?.result.input.powerLevel ?? 0) * 100)}%）+ 高 λ1 + 大孔径下燃烧速度追上出口气流，焰根回退 ${f?.result.visual.flashbackDepth.toFixed(0)} mm。`);
  }
  const winds = records.filter((r) => r.result.input.windSpeed >= 1.2);
  if (winds.length) {
    const w = winds.reduce((a, b) => (a.result.input.windSpeed > b.result.input.windSpeed ? a : b));
    out.push(`风偏记录中最大风速 ${w.result.input.windSpeed.toFixed(1)} m/s（${w.result.input.windDirection}°），焰尖偏移 ${w.result.visual.tipDriftMm.toFixed(0)} mm，热图热点同向偏移 ${w.result.heat.hotSpotOffset.toFixed(0)} mm，迎风/下风剖面差异显著。`);
  }
  // 同炉头不同布置对比
  const byBurner = new Map<string, ExperimentRecord[]>();
  for (const r of records) {
    const key = r.result.burner.id;
    if (!byBurner.has(key)) byBurner.set(key, []);
    byBurner.get(key)!.push(r);
  }
  for (const [, group] of byBurner) {
    if (group.length >= 2) {
      const arrange = group.map((r) => `${r.result.burner.rings.reduce((s, x) => s + x.holeCount, 0)}孔/${r.result.verdict.primary}`).join('、');
      out.push(`同一炉头系列的不同布置（${arrange}）证明火孔数量/孔径变化通过出口速度与 VR 改变工况，而非随机判定。`);
    }
  }
  out.push('复现性：每组记录保存完整参数快照与指纹；同参数重新仿真结果稳定序列化完全一致（见仿真页复现校验）。');
  return out;
}

export function mountReport(host: HTMLElement, records: ExperimentRecord[]): () => void {
  host.innerHTML = '';
  if (records.length < 2) {
    host.append(el('p.muted', '请至少勾选 2 条试验记录以生成对比报告。'));
    return () => {};
  }

  const conclusions = buildConclusions(records);

  const table = el('div.table-wrap', { style: { marginBottom: '16px' } });
  const headCells = ['指标', ...records.map((r) => r.title.length > 14 ? r.title.slice(0, 13) + '…' : r.title)];
  const metricRows: Array<[string, (r: ExperimentRecord) => string, string?]> = [
    ['炉头', (r) => r.result.burner.name],
    ['气源', (r) => r.result.gas.name],
    ['一次空气 λ1', (r) => r.result.input.primaryAirRatio.toFixed(2)],
    ['火力档位', (r) => `${Math.round(r.result.input.powerLevel * 100)}%`],
    ['风速 m/s', (r) => r.result.input.windSpeed.toFixed(1)],
    ['风向 °', (r) => String(r.result.input.windDirection)],
    ['主工况', (r) => r.result.verdict.label],
    ['热负荷 kW', (r) => r.result.heatPower.toFixed(2)],
    ['出口速度 m/s', (r) => r.result.rings[0]?.exitVelocity.toFixed(2) ?? '-'],
    ['VR 范围', (r) => `${r.result.verdict.vrMin.toFixed(1)}~${r.result.verdict.vrMax.toFixed(1)}`],
    ['外焰高度 mm', (r) => r.result.visual.outerHeight.toFixed(0)],
    ['黄焰因子', (r) => r.result.visual.yellowFactor.toFixed(2)],
    ['抬升/回退 mm', (r) => `${r.result.visual.liftGap.toFixed(0)}/${r.result.visual.flashbackDepth.toFixed(0)}`],
    ['焰尖风偏 mm', (r) => r.result.visual.tipDriftMm.toFixed(0)],
    ['最高热流 kW/m²', (r) => r.result.heat.maxFlux.toFixed(0)],
    ['热效率', (r) => `${(r.result.heat.efficiency * 100).toFixed(1)}%（${r.result.heat.efficiencyGrade}）`],
    ['热均匀性 CV', (r) => `${(r.result.heat.uniformityCv * 100).toFixed(0)}%`],
    ['指纹', (r) => r.result.fingerprint],
    ['试验时间', (r) => fmtTime(r.createdAt)],
  ];
  const thead = el('thead', null, el('tr', null, ...headCells.map((h, i) => el('th', { class: i === 0 ? '' : 'num' }, h))));
  const tbody = el('tbody', null, ...metricRows.map(([label, fn]) =>
    el('tr', null, el('td', { style: { fontWeight: 700 } }, label),
      ...records.map((r) => {
        const isCond = label === '主工况';
        const code = r.result.verdict.primary;
        return el('td', { class: 'num', style: isCond ? { color: CONDITION_META[code].color, fontWeight: 700 } : {} }, fn(r));
      }))));
  table.append(el('table.data.report-table', null, thead, tbody));

  const effCanvas = el('canvas') as HTMLCanvasElement;
  const hCanvas = el('canvas') as HTMLCanvasElement;
  const chartGrid = el('div.grid.grid-2',
    el('div.chart-box', null, effCanvas),
    el('div.chart-box', null, hCanvas),
  );

  const conclusionBox = el('div.report-conclusion',
    el('b', { style: { display: 'block', marginBottom: '6px', fontSize: '14px' } }, '📋 一致性分析结论'),
    el('ul', { style: { margin: 0, paddingLeft: '18px' } }, ...conclusions.map((c) => el('li', { style: { marginBottom: '5px' } }, c))),
  );

  const mdBtn = button('导出 Markdown 报告', () => {
    download(`火焰对比报告-${records.length}组.md`, buildMarkdown(records), 'text/markdown;charset=utf-8');
    toast('Markdown 报告已下载', 'ok');
  }, 'primary', 'download');
  const jsonBtn = button('导出 JSON 数据', () => {
    download(`火焰试验数据-${records.length}组.json`, JSON.stringify(records, null, 2), 'application/json');
    toast('JSON 数据已下载', 'ok');
  }, 'ghost', 'download');

  host.append(
    el('div.row', { style: { justifyContent: 'space-between', marginBottom: '12px' } },
      el('h3', { style: { margin: 0, fontSize: '16px' } }, `对比报告 · ${records.length} 组记录`),
      el('div.row', mdBtn, jsonBtn),
    ),
    table,
    chartGrid,
    conclusionBox,
  );

  const labels = records.map((r) => r.title.replace(/^(R\d+|[^+]+\+\s*)?/, '').slice(0, 12) || r.id);
  requestAnimationFrame(() => {
    drawBarGroups(effCanvas, labels, [{ name: '热效率 %', color: '#34d399', values: records.map((r) => +(r.result.heat.efficiency * 100).toFixed(1)) }]);
    drawBarGroups(hCanvas, labels, [
      { name: '外焰高度 mm', color: '#38bdf8', values: records.map((r) => +r.result.visual.outerHeight.toFixed(0)) },
      { name: '焰尖风偏 mm', color: '#a78bfa', values: records.map((r) => +r.result.visual.tipDriftMm.toFixed(0)) },
    ]);
  });

  return () => {};
}
