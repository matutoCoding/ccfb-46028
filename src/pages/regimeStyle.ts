/** 工况统一样式与名称（各页面共用） */
import type { FlameRegime } from '../types';

export const REGIME_STYLE: Record<FlameRegime, { name: string; cls: string }> = {
  'normal-blue': { name: '正常蓝焰', cls: 'text-blue' },
  yellow: { name: '黄焰', cls: 'text-yellow' },
  lift: { name: '离焰', cls: 'text-purple' },
  flashback: { name: '回火', cls: 'text-red' },
};
