/**
 * 浏览器侧播种: 首次打开时把 seed-data 中的演示数据连同仿真结果、
 * 合成照片写入 IndexedDB。
 */
import type { Experiment } from '../sim/types';
import { runSimulation } from '../sim/physics';
import { uid } from '../sim/rng';
import { bulkPut, get, put } from './indexeddb';
import { makeSyntheticPhoto } from './synthetic-photo';
import {
  SEED_BURNERS,
  SEED_CASES,
  SEED_GASES,
  SEED_LAYOUTS,
  seedCaseToInput,
} from './seed-data';

export { SEED_BURNERS, SEED_CASES, SEED_GASES, SEED_LAYOUTS, seedCaseToInput } from './seed-data';

export async function seedIfNeeded(): Promise<{ skipped: boolean; experiments: number }> {
  const existing = await get<{ value: boolean }>('meta', 'seeded');
  if (existing?.value) {
    return { skipped: true, experiments: 0 };
  }
  await bulkPut('gases', SEED_GASES);
  await bulkPut('burners', SEED_BURNERS);
  await bulkPut('layouts', SEED_LAYOUTS);

  const burnerMap = new Map(SEED_BURNERS.map((b) => [b.id, b]));
  const gasMap = new Map(SEED_GASES.map((g) => [g.id, g]));
  const layoutMap = new Map(SEED_LAYOUTS.map((l) => [l.id, l]));

  const baseTime = Date.now();
  const experiments: Experiment[] = SEED_CASES.map((c, idx) => {
    const input = seedCaseToInput(c);
    const result = runSimulation(
      input,
      burnerMap.get(c.burnerId)!,
      gasMap.get(c.gasId)!,
      layoutMap.get(c.layoutId)!,
    );
    const burnerRadius = c.burnerId.includes('mini') ? 46 : c.burnerId.includes('56') ? 69 : 60;
    const photoDataUrl = makeSyntheticPhoto(result, c.wind, burnerRadius);
    return {
      id: uid('exp'),
      name: c.name,
      input,
      result,
      photoDataUrl,
      overlay: { opacity: 0.5, scale: 1, offsetX: 0, offsetY: 0 },
      rating: c.rating,
      note: c.note,
      tags: ['出厂数据', idx % 2 === 0 ? '蓝焰组' : '边界组'],
      createdAt: baseTime - (SEED_CASES.length - idx) * 86400000,
    };
  });
  await bulkPut('experiments', experiments);
  await put('meta', { id: 'seeded', value: true, at: Date.now() });
  return { skipped: false, experiments: experiments.length };
}
