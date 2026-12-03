/* B1-1i 可复现：同一局势、同一组命令，重复结算的结果逐字节相同；存档读回（含压缩存档）再结算，结果也相同。 */
import { describe, it } from 'vitest';
import { runMonthAuto } from '../../src/core/turn';
import { serialize, deserialize, pack } from '../../src/core/save';
import type { GameState } from '../../src/core/types';
import { forAll, TIMEOUT, pick } from './run';
import { baseState, PLAYABLE, randomOrders, buildCity, genCity, type CityParams } from './gen';
import { makeRng } from '../../src/core/rng';

/** 压缩存档只留近几月的因果账：比较本月新产生的部分与全部局面数值 */
const essence = (s: GameState, t: number) => JSON.stringify([s.turn, s.cities, s.armies, s.factions, s.relations, s.sieges, s.missions, s.convoys, s.chars, s.flags, s.ended,
  s.reports.filter(r => r.turn >= t), s.battles.filter(b => b.turn >= t), s.ledger.filter(e => e.turn >= t)]);

interface IParams { [k: string]: unknown; player: string; months: number; orders: number; k: number; span: number }
function checkI(p: IParams): string | null {
  const s = structuredClone(baseState(p.player, p.months));
  const orders = randomOrders(s, makeRng(p.k), p.orders);
  const run = (x: GameState) => { let y = x; for (let i = 0; i < p.span; i++) y = runMonthAuto(y, i === 0 ? orders : []); return y; };
  const a = run(s), b = run(structuredClone(s));
  if (JSON.stringify(a) !== JSON.stringify(b)) return '同一局势同一命令，两次结算结果不同';
  const c = run(deserialize(serialize(s, 't')).state);
  if (JSON.stringify(a) !== JSON.stringify(c)) return '存档读回后结算结果不同';
  const d = run(deserialize(pack(s, 't')).state);
  if (essence(a, s.turn) !== essence(d, s.turn)) return '压缩存档读回后结算结果不同';
  return null;
}
function checkCity(p: CityParams): string | null {
  const b = buildCity(p);
  if (!b) return null;
  const x = runMonthAuto(b.s, []), y = runMonthAuto(deserialize(serialize(b.s, 't')).state, []);
  return JSON.stringify(x) === JSON.stringify(y) ? null : '围城局面存档读回后结算不同';
}

describe('B1-1i 可复现', () => {
  it('B1-1i-1 实际局面 + 随机命令：重复结算、存档读回结果逐字节相同', () => {
    forAll('B1-1i 可复现', (rng): IParams => ({ player: pick(rng, PLAYABLE), months: pick(rng, [0, 2, 5, 9]), orders: Math.floor(rng.next() * 6), k: Math.floor(rng.next() * 1e6), span: 1 + Math.floor(rng.next() * 2) }), checkI, { seed: 901, quick: 8, deep: 1000 });
  }, TIMEOUT);
  it('B1-1i-2 围城局面：存档读回结算相同', () => {
    forAll('B1-1i 围城', genCity, checkCity, { seed: 902, quick: 60, deep: 5000 });
  }, TIMEOUT);
});
