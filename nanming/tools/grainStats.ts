/* 粮运指标（2026-12-04 独立审查：对照脚本只数守城局数，看不出补给组的粮去了哪里）。
 * 一个月结算前后对照，按因果账数出：玩家命令起运之粮、运到目的城之粮、目的城本月是否缺粮，以及月末驻军口粮够吃几个月。 */
import type { GameState } from '../src/core/types';
import { upkeepOf } from '../src/core/economy';
import { nodeName } from '../src/core/state';

export interface GrainMonth { shipped: number; arrived: number; short: boolean; months: number }

/** after 为 before 结算一个月后的局势；to 为看粮运的目的城 */
export function grainMonth(before: GameState, after: GameState, to: string): GrainMonth {
  const t = before.turn;
  let shipped = 0, arrived = 0, short = false;
  for (const e of after.ledger) {
    if (e.turn !== t || e.field !== 'grain') continue;
    // 起运：玩家命令调出之粮（“调粮往某城”，在途多月的也在起运当月记一次）
    if (e.src.kind === 'order' && e.delta < 0 && /^调粮往/.test(e.text) && e.text.includes(nodeName(to))) shipped -= e.delta;
    // 到货：目的城收到的调粮、在途粮队运到之粮
    if (e.node === to && e.delta > 0 && /调来粮|运到粮/.test(e.text)) arrived += e.delta;
  }
  // 缺粮：目的城本月守军断粮，或以此城为粮台的本方之军断粮
  short = after.ledger.some(e => e.turn === t && e.node === to && /断粮/.test(e.text))
    || after.reports.some(r => r.turn === t && /断粮|缺粮/.test(r.text) && (r.node === to || after.armies[r.src?.ref ?? '']?.supply === to));
  const c = after.cities[to];
  const need = c ? upkeepOf(after, c).grain : 0;
  return { shipped: Math.round(shipped), arrived: Math.round(arrived), short, months: c && need > 0 ? Math.round(c.grain / need * 10) / 10 : c ? Infinity : 0 };
}
