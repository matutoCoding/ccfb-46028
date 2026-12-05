// 由仿真结果生成试验记录摘要（列表/报告/对比用）
import type { BurnerSpec, GasSpec, ProjectParams, RecordSummary, SimResult } from './types';

export function toRecordSummary(
  params: ProjectParams,
  burner: BurnerSpec,
  gas: GasSpec,
  result: SimResult,
): RecordSummary {
  return {
    regime: result.regime,
    flags: result.flags,
    totalPowerKW: result.totalPowerKW,
    outerHeight: result.rings.outer.flameHeight,
    innerHeight: result.rings.inner.flameHeight,
    efficiency: result.heat.efficiency,
    coMgPerMJ: result.coMgPerMJ,
    windSpeed: params.windSpeed,
    alpha: params.alpha,
    burnerName: burner.name,
    gasName: gas.name,
    gasId: gas.id,
    burnerId: burner.id,
    fingerprint: result.fingerprint,
  };
}
