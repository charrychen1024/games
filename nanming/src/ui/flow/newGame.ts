/* 开新局之前查旧局（2026-12-04 独立审查问题 2）：正篇只有一个自动档，开新局会顶掉它。
 * 已有正篇自动档时先弹卡：保留（旧档原文挪进第一个空的手动栏）、覆盖、取消。没有旧档时一步直达。 */
import { loadFrom, type KV, type Slot } from '../../core/save';
import type { AppKV } from '../storage';
import { eraYear, monthName, lunarOf } from '../../core/calendar';
import { polityOf } from '../../core/regime';

export interface OldRun { faction: string; short: string; color: string; date: string; months: number; free: Slot | null }

const MANUAL: Slot[] = ['1', '2', '3'];

/** 正篇自动档的势力、日期、已玩月数，以及第一个空的手动栏（都满为 null）；没有自动档返回 null */
export function oldRun(kv: KV): OldRun | null {
  const f = loadFrom(kv, 'auto');
  if (!f || f.state.scenario !== 'full') return null;
  const s = f.state, me = s.factions[s.player];
  const pol = polityOf(s, me?.polity ?? '');
  return { faction: me?.name ?? s.player, short: me?.short ?? '', color: me?.color ?? '#8c6a35', date: `${eraYear(pol, s.turn)}${monthName(lunarOf(s.turn))}`, months: s.turn + 1,
    free: MANUAL.find(k => !kv.get('slot:' + k)) ?? null };
}

/** 保留旧局：自动档原文照抄进手动栏（不重新打包，读回与原档一字不差）；写不进返回 false，自动档不动 */
export function keepOldRun(kv: KV, slot: Slot): boolean {
  const raw = kv.get('slot:auto');
  return !!raw && kv.set('slot:' + slot, raw);
}

/** 保留旧局并等手动槽真正落定；任一处留住才可开新局，两处都失败则不得覆盖自动档 */
export async function keepOldRunSettled(kv: AppKV, slot: Slot): Promise<boolean> {
  if (!keepOldRun(kv, slot)) return false;
  return kv.settle ? kv.settle('slot:' + slot) : true;
}
