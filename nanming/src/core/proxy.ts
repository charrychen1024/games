/* 代玩与放任（B2-1a）：无界面推进玩家一方。
 * 两种方式用同一套“固定抉择”：战斗交给部将（快算），史事、交涉、继统、时事一律取第一个可选项——与电脑一方处置史事的规矩相同。
 * 代玩再由 planFor 按玩家的规矩排令；放任则不下令。 */
import type { GameState, Order } from './types';
import { resolveMonth, type Answer, type Interrupt } from './turn';
import { autoResolve } from './resolve';
import { planFor } from './ai';

/** 固定抉择：第一个未禁用的选项 */
export function fixedPick(it: Interrupt): Answer {
  if (it.type === 'battle') return { type: 'battle', result: autoResolve(it.battle), manual: false };
  const i = it.choice.options.findIndex(o => !o.disabled);
  return { type: 'choice', index: Math.max(0, i) };
}

/** 推进一月。orders 不给时：proxy 为真则代玩排令，否则放任 */
export function runMonthWith(s: GameState, proxy: boolean, orders?: Order[]): { state: GameState; orders: Order[] } {
  const os = orders ?? (proxy && !s.ended ? planFor(s, s.player) : []);
  const gen = resolveMonth(s, os);
  let r = gen.next();
  while (!r.done) r = gen.next(fixedPick(r.value));
  return { state: r.value.state, orders: os };
}
