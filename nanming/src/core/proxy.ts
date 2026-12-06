/* 代玩与放任（B2-1a）：无界面推进玩家一方。
 * 两种方式用同一套“固定抉择”：战斗交给部将（快算），史事、交涉、继统、时事一律取第一个可选项——与电脑一方处置史事的规矩相同。
 * 代玩再由 planFor 按玩家的规矩排令；放任则不下令。 */
import type { GameState, Order } from './types';
import { resolveMonth, type Answer, type Interrupt } from './turn';
import { autoResolve } from './resolve';
import { planFor } from './ai';

/** 固定抉择：第一个未禁用的选项。
 *  keepIndependent（难度代玩用）：以「一统天下」为目标时，能自立就不称臣——
 *  旧写法一律取第一项，大顺「受明封号」、郑氏开局即附庸，规则上永远走不到 unified，
 *  测出来的「难」其实是代玩缺陷（2026-12-05 审查）。 */
export function fixedPick(it: Interrupt, keepIndependent = false): Answer {
  if (it.type === 'battle') return { type: 'battle', result: autoResolve(it.battle), manual: false };
  const ok = it.choice.options.map((o, i) => ({ o, i })).filter(x => !x.o.disabled);
  if (!ok.length) return { type: 'choice', index: 0 };
  if (keepIndependent) {
    // 先看有没有结构化标记：只要有一项标了 submit，就只认标记，不再按文字猜。
    // 旧写法把「受其献城」（别人献城给你，desc 里有「随之归附」）和忠贞营的「议和而不受封」也当成称臣，
    // 代玩白白放弃送上门的城、照旧受明封号，难度星级因此测歪（2026-12-06 代码审查 M1）。
    const marked = ok.some(x => x.o.submit !== undefined);
    const submits = (o: { label: string; desc?: string; submit?: boolean }) =>
      marked ? o.submit === true : /改奉|称臣|归附|受封|听.*号令/.test(o.label + (o.desc ?? ''));
    const free = ok.find(x => !submits(x.o));
    if (free && ok.some(x => submits(x.o))) return { type: 'choice', index: free.i };
  }
  return { type: 'choice', index: ok[0].i };
}

/** 推进一月。orders 不给时：proxy 为真则代玩排令，否则放任 */
export function runMonthWith(s: GameState, proxy: boolean, orders?: Order[]): { state: GameState; orders: Order[] } {
  const os = orders ?? (proxy && !s.ended ? planFor(s, s.player) : []);
  const gen = resolveMonth(s, os);
  let r = gen.next();
  while (!r.done) r = gen.next(fixedPick(r.value, proxy));
  return { state: r.value.state, orders: os };
}
