/** 试验记录操作辅助 */
import { getState, saveExperiment } from '../store';
import { getParams, getResult } from '../session';
import { h, toast } from '../dom';
import type { ExperimentRecord } from '../types';

export async function saveCurrentExperiment(): Promise<void> {
  const params = getParams();
  const result = getResult();
  if (!params || !result) {
    toast('没有可保存的仿真结果', 'error');
    return;
  }
  const burner = getState().burners.find((b) => b.id === params.burnerId);
  const gas = getState().gases.find((g) => g.id === params.gasId);
  const rec: ExperimentRecord = {
    id: `exp-${Date.now()}-${Math.abs(result.paramsHash % 10000)}`,
    name: `${burner?.name ?? '炉头'} × ${gas?.name ?? '气源'} · α=${params.primaryAirRatio.toFixed(2)}`,
    createdAt: Date.now(),
    params: structuredClone(params),
    result: structuredClone(result),
    tags: [result.regime],
  };
  await saveExperiment(rec);
  toast(`已保存试验记录：${rec.name}`, 'ok');
}

/** 读取本地图片为压缩 dataURL（限制 960px，控制 IndexedDB 体积） */
export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 960 / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const hgt = Math.round(img.height * scale);
      const canvas = h('canvas') as HTMLCanvasElement;
      canvas.width = w;
      canvas.height = hgt;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, w, hgt);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = reject;
    img.src = url;
  });
}
