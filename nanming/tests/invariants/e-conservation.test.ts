/* B1-1e 守恒：每月结算后，各城的银、粮、驻军变化等于因果账所记之和；两家之间的银两往来收付相抵，不得凭空产生或消失。
 * 手动与自动粜籴共用一份市面额度。 */
import { describe, expect, it } from 'vitest';
import { runMonthAuto } from '../../src/core/turn';
import { marketCap } from '../../src/core/economy';
import type { GameState, LedgerField } from '../../src/core/types';
import { forAll, TIMEOUT, pick } from './run';
import { baseState, PLAYABLE, randomOrders, buildCity, genCity, type CityParams } from './gen';
import { makeRng } from '../../src/core/rng';

const FIELDS: LedgerField[] = ['silver', 'grain', 'garrison'];

export function conservationWhy(before: GameState, after: GameState): string | null {
  const t = before.turn;
  const sum = new Map<string, number>();
  for (const e of after.ledger) if (e.turn === t && FIELDS.includes(e.field)) sum.set(e.node + '|' + e.field, (sum.get(e.node + '|' + e.field) ?? 0) + e.delta);
  for (const c of Object.values(after.cities)) {
    const c0 = before.cities[c.id];
    if (!c0) continue;
    for (const f of FIELDS) {
      const d = (c[f] as number) - (c0[f] as number), led = sum.get(c.id + '|' + f) ?? 0;
      if (Math.abs(d - led) > 1) return `${c.id} 的${f === 'silver' ? '银' : f === 'grain' ? '粮' : '驻军'}变了 ${Math.round(d)}，因果账只记 ${Math.round(led)}`;
    }
    // 手动与自动粜籴共用额度
    if (c.tradeTurn === t && (c.tradeN ?? 0) > marketCap(before, c0) + 1 && (c.tradeN ?? 0) > marketCap(after, c) + 1) return `${c.id} 本月粜籴 ${c.tradeN} 石，超出市面额度 ${marketCap(before, c0)}`;
  }
  // 外交往来（赠礼、索银、献礼、互市银）：付出与收到相抵
  let dip = 0;
  const lines: string[] = [];
  for (const e of after.ledger) if (e.turn === t && e.field === 'silver' && e.src.kind === 'diplomacy') { dip += e.delta; lines.push(`${e.node}${e.delta > 0 ? '+' : ''}${e.delta}「${e.text}」`); }
  if (Math.abs(dip) > 1) return `外交银两收付不相抵（差 ${dip}）：${lines.join('；')}`;
  // 赠礼（玩家命令）：付出的银须有人收到
  const gifts = after.ledger.filter(e => e.turn === t && e.field === 'silver' && e.src.kind === 'order' && /^赠/.test(e.text));
  for (const g of gifts) {
    const got = after.ledger.filter(e => e.turn === t && e.field === 'silver' && e.src.ref === g.src.ref && e.delta > 0).reduce((n, e) => n + e.delta, 0);
    if (Math.abs(got + g.delta) > 1) return `赠礼付出 ${-g.delta} 两，对方只收到 ${got} 两`;
  }
  return null;
}

interface WorldParams { [k: string]: unknown; player: string; months: number; orders: number; k: number }
function checkWorld(p: WorldParams): string | null {
  const s = baseState(p.player, p.months);
  const orders = randomOrders(s, makeRng(p.k), p.orders);
  return conservationWhy(s, runMonthAuto(s, orders));
}
function checkCity(p: CityParams): string | null {
  const b = buildCity(p);
  return b ? conservationWhy(b.s, runMonthAuto(b.s, [])) : null;
}

describe('B1-1e 守恒', () => {
  it('B1-1e-1 五家实际局面 + 随机命令：城中钱粮兵与因果账相符，外交收付相抵', () => {
    forAll('B1-1e 整月守恒', (rng): WorldParams => ({ player: pick(rng, PLAYABLE), months: pick(rng, [0, 1, 2, 4, 6, 9, 12]), orders: Math.floor(rng.next() * 8), k: Math.floor(rng.next() * 1e6) }), checkWorld, { seed: 501, quick: 28, deep: 2000 });
  }, TIMEOUT);

  it('B1-1e-2 围城局面：守恒', () => {
    forAll('B1-1e 围城守恒', genCity, checkCity, { seed: 502, quick: 100 });
  }, TIMEOUT);

  it('B1-1e-3 原例：给无府库的势力赠礼，银两不凭空消失', () => {
    const s = structuredClone(baseState('hongguang', 0));
    for (const c of Object.values(s.cities)) if (c.controller === 'xi') c.controller = 'local';
    const out = runMonthAuto(s, [{ id: 'g', kind: 'gift', target: 'xi', silver: 20000 }]);
    expect(conservationWhy(s, out)).toBeNull();
  });
});
