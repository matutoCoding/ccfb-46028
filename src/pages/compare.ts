/** 实测对比页面：仿真示意与实测照片叠加对齐 */
import { getState, saveExperiment } from '../store';
import { h, clear, labelRow, slider, toast } from '../dom';
import { getParams, getResult, initSessionFor, onSessionChange } from '../session';
import { fileToDataUrl } from './recordActions';
import type { ExperimentRecord } from '../types';
import { REGIME_STYLE } from './regimeStyle';

export function renderComparePage(root: HTMLElement): void {
  const s = getState();
  if (!getParams()) initSessionFor(s.selectedBurnerId, s.selectedGasId);
  clear(root);

  const recordPicker = h('select', { class: 'record-picker' }) as HTMLSelectElement;
  let activeRecord: ExperimentRecord | null = s.records[0] ?? null;

  const wrap = h('div', { class: 'compare-wrap' });

  const draw = (): void => {
    clear(wrap);
    const liveParams = getParams();
    const liveResult = getResult();

    // 记录选择器刷新
    const prev = recordPicker.value;
    recordPicker.replaceChildren();
    recordPicker.append(h('option', { value: '' }, '— 当前仿真（未保存）—'));
    for (const rec of getState().records) {
      recordPicker.append(h('option', { value: rec.id }, rec.name));
    }
    recordPicker.value = activeRecord?.id ?? prev ?? '';

    const sourceRecord = recordPicker.value
      ? getState().records.find((r) => r.id === recordPicker.value) ?? null
      : null;
    if (sourceRecord) activeRecord = sourceRecord;

    const result = sourceRecord?.result ?? liveResult;
    const params = sourceRecord?.params ?? liveParams;
    if (!result || !params) {
      wrap.append(h('div', { class: 'empty-tip' }, '暂无可对比的仿真数据，请先到仿真页运行一次。'));
      return;
    }

    // 叠加控制
    const opacityEl = h('strong', {}, '0.55');
    const scaleEl = h('strong', {}, '1.00');
    const xEl = h('strong', {}, '0');
    const yEl = h('strong', {}, '0');
    let opacity = 0.55;
    let photoScale = 1;
    let offX = 0;
    let offY = 0;

    const stage = h('div', { class: 'overlay-stage' });
    const simLayer = simFlameLayer(result.flameHeight, result.regime, result.color, params.windSpeed);
    const photoLayer = h('div', { class: 'photo-layer' });
    stage.append(simLayer, photoLayer);

    const applyTransform = (): void => {
      photoLayer.style.opacity = String(opacity);
      photoLayer.style.transform = `translate(${offX}px, ${offY}px) scale(${photoScale})`;
    };

    const fileInput = h('input', { type: 'file', accept: 'image/*', style: 'display:none' }) as HTMLInputElement;
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      const dataUrl = await fileToDataUrl(file);
      if (sourceRecord) {
        const updated: ExperimentRecord = {
          ...sourceRecord,
          photo: { dataUrl, note: sourceRecord.photo?.note ?? file.name },
        };
        await saveExperiment(updated);
        activeRecord = updated;
        toast('实测照片已存入该试验记录', 'ok');
      } else {
        photoLayer.replaceChildren(h('img', { src: dataUrl, alt: '实测照片' }));
        toast('当前仿真未保存，照片仅本次预览；保存记录后可永久附加', 'info');
      }
      draw();
    });

    if (sourceRecord?.photo?.dataUrl) {
      photoLayer.replaceChildren(h('img', { src: sourceRecord.photo.dataUrl, alt: '实测照片' }));
    }
    applyTransform();

    const compareNote = h('textarea', { rows: '3', placeholder: '记录仿真与实测的形态差异，例如：实测外焰偏长约 10%，根部蓝色区域一致…' }) as HTMLTextAreaElement;
    compareNote.value = sourceRecord?.compareNote ?? '';
    compareNote.addEventListener('change', async () => {
      if (!sourceRecord) return;
      await saveExperiment({ ...sourceRecord, compareNote: compareNote.value });
      toast('对比备注已保存', 'ok');
    });

    const controls = h('div', { class: 'card controls-card' },
      h('h2', {}, '叠加对比'),
      labelRow('选择试验', recordPicker),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn primary', onclick: () => fileInput.click() }, '📷 上传/替换实测照片'),
        fileInput,
        sourceRecord
          ? h('button', {
              class: 'btn ghost',
              onclick: () => {
                if (!confirm('移除该记录的实测照片？')) return;
                if (sourceRecord.photo) {
                  const { photo: _drop, ...rest } = sourceRecord;
                  void _drop;
                  saveExperiment(rest as ExperimentRecord).then(() => draw());
                }
              },
            }, '移除照片')
          : '',
      ),
      rangeRow('照片透明度', opacityEl, (v) => { opacity = v; opacityEl.textContent = v.toFixed(2); applyTransform(); }, 0.05, 1, 0.55, 0.01),
      rangeRow('照片缩放', scaleEl, (v) => { photoScale = v; scaleEl.textContent = v.toFixed(2); applyTransform(); }, 0.4, 2, 1, 0.01),
      rangeRow('水平偏移 px', xEl, (v) => { offX = v; xEl.textContent = String(v); applyTransform(); }, -120, 120, 0, 1),
      rangeRow('垂直偏移 px', yEl, (v) => { offY = v; yEl.textContent = String(v); applyTransform(); }, -120, 120, 0, 1),
      h('div', { class: 'info-box' },
        h('strong', {}, '当前仿真工况'),
        h('p', {}, `火焰高度 ${result.flameHeight.toFixed(1)} mm · 风偏 ${result.flameTilt.toFixed(1)} mm · α=${params.primaryAirRatio.toFixed(2)}`),
        h('p', { class: REGIME_STYLE[result.regime].cls }, REGIME_STYLE[result.regime].name),
      ),
      h('h3', {}, '对比结论备注'),
      compareNote,
      sourceRecord
        ? h('p', { class: 'muted' }, `照片与备注绑定在记录「${sourceRecord.name}」上，存于 IndexedDB`)
        : h('p', { class: 'muted' }, '提示：先在仿真页把当前工况存入试验记录，再从上方选择该记录，即可永久附加照片。'),
    );

    const viewer = h('div', { class: 'card visual-card' },
      h('h2', {}, '仿真/实测叠加视图'),
      stage,
      h('div', { class: 'overlay-legend' },
        h('span', { class: 'legend-sim' }, '蓝色轮廓 = 仿真火焰形态'),
        h('span', { class: 'legend-photo' }, '照片层 = 台架实测（可调透明度对齐）'),
      ),
    );

    wrap.append(viewer, controls);
  };

  recordPicker.addEventListener('change', draw);
  root.append(wrap);
  draw();
  onSessionChange(draw);
}

function rangeRow(
  label: string,
  valueEl: HTMLElement,
  cb: (v: number) => void,
  min: number,
  max: number,
  value: number,
  step: number,
): HTMLElement {
  const range = slider(value, min, max, step, cb);
  return h('div', {},
    h('div', { class: 'range-head' }, h('span', {}, label), valueEl),
    range,
  );
}

/** 仿真火焰示意层（与体渲染同源参数，2D 轮廓用于叠加描边） */
function simFlameLayer(
  height: number,
  regime: string,
  color: { r: number; g: number; b: number },
  wind: number,
): HTMLElement {
  const layer = h('div', { class: 'sim-layer' });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 240 300');
  svg.setAttribute('class', 'sim-flame-svg');
  const baseY = 268;
  const hPx = Math.min(220, height * 1.6);
  const lean = wind * 14;
  const rgb = `${Math.round(color.r * 255)},${Math.round(color.g * 255)},${Math.round(color.b * 255)}`;

  const flamePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  const topX = 120 + lean;
  const d = `M ${70} ${baseY}
    C 58 ${baseY - hPx * 0.45}, ${95 + lean} ${baseY - hPx * 0.85}, ${topX} ${baseY - hPx}
    C ${145 + lean} ${baseY - hPx * 0.85}, ${182} ${baseY - hPx * 0.45}, ${170} ${baseY} Z`;
  flamePath.setAttribute('d', d);
  flamePath.setAttribute('fill', `rgba(${rgb},0.18)`);
  flamePath.setAttribute('stroke', `rgba(${rgb},0.95)`);
  flamePath.setAttribute('stroke-width', '2.4');
  flamePath.setAttribute('stroke-dasharray', regime === 'lift' ? '7 5' : 'none');
  svg.append(flamePath);

  // 内焰锥
  const cone = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  cone.setAttribute('d', `M ${92} ${baseY} L 120 ${baseY - hPx * 0.38} L 148 ${baseY} Z`);
  cone.setAttribute('fill', 'rgba(140,190,255,0.25)');
  cone.setAttribute('stroke', 'rgba(170,210,255,0.8)');
  cone.setAttribute('stroke-width', '1.4');
  svg.append(cone);

  // 火孔面基准线
  const base = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  base.setAttribute('x1', '48');
  base.setAttribute('x2', '192');
  base.setAttribute('y1', String(baseY));
  base.setAttribute('y2', String(baseY));
  base.setAttribute('stroke', 'rgba(220,228,245,0.7)');
  base.setAttribute('stroke-width', '2');
  svg.append(base);

  const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  label.setAttribute('x', '120');
  label.setAttribute('y', '24');
  label.setAttribute('fill', '#cdd7ea');
  label.setAttribute('font-size', '13');
  label.setAttribute('text-anchor', 'middle');
  label.textContent = `仿真轮廓 · 焰高 ${height.toFixed(1)}mm${regime === 'flashback' ? ' · 回火（焰面贴近火孔）' : ''}`;
  svg.append(label);

  layer.append(svg);
  return layer;
}
