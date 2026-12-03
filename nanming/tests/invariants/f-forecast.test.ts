/* B1-1f 预告一致：月初的钱粮预估与月底实际一致（本城未受战事、史事、电脑行动、军队调动影响时须分毫不差）；
 * 断粮、欠饷损兵必有急报，急报所写的应发、实发、缺额与结算相符。 */
import { describe, expect, it } from 'vitest';
import { runMonthAuto } from '../../src/core/turn';
import { cityForecasts } from '../../src/core/economy';
import { projectOrders } from '../../src/core/orders';
import type { GameState } from '../../src/core/types';
import { hostile } from '../../src/core/state';
import { neighbors } from '../../src/data/geography';
import { forAll, TIMEOUT, pick } from './run';
import { baseState, PLAYABLE, randomOrders } from './gen';
import { makeRng } from '../../src/core/rng';

const stats = { compared: 0 };
const foeNear = (s: GameState, id: string) => Object.values(s.armies).some(a => hostile(s, a.faction, s.cities[id].controller) && (a.location === id || neighbors(id).some(n => n.to === a.location)));
const ECON = new Set(['income', 'upkeep', 'policy', 'remit']);

export function forecastWhy(s: GameState, orders: Parameters<typeof runMonthAuto>[1], after: GameState): string | null {
  const t = s.turn, P = projectOrders(s, orders);
  const fc = cityForecasts(P);
  const seen = new Map<string, number>();
  for (const e of P.ledger) if (e.turn === t) { const k = JSON.stringify(e); seen.set(k, (seen.get(k) ?? 0) + 1); }
  const later = new Map<string, typeof after.ledger>();
  for (const e of after.ledger) {
    if (e.turn !== t) continue;
    const k = JSON.stringify(e), n = seen.get(k) ?? 0;
    if (n > 0) { seen.set(k, n - 1); continue; }
    (later.get(e.node) ?? later.set(e.node, []).get(e.node)!).push(e);
  }
  const convoys = new Set((P.convoys ?? []).map(v => v.id));
  // 月中另有别事的城（战事、史事、外交、电脑行动、新起运、易手、围城、军队进出）：预估本就注明“另受影响”，不比
  const noisy = new Set<string>();
  const moved = (id?: string) => !!id && (P.armies[id]?.location !== after.armies[id]?.location || P.armies[id]?.troops !== after.armies[id]?.troops || P.armies[id]?.supply !== after.armies[id]?.supply);
  for (const c of Object.values(after.cities)) {
    const p = P.cities[c.id], es = later.get(c.id) ?? [];
    if (!p || p.controller !== c.controller || !!P.sieges[c.id] !== !!after.sieges[c.id]
      || es.some(e => !(ECON.has(e.src.kind) || e.src.ref === 'market' || (e.src.kind === 'order' && convoys.has(e.src.ref ?? ''))))
      || es.some(e => moved(e.src.ref))
      || [...Object.values(P.armies), ...Object.values(after.armies)].some(a => (a.supply === c.id || a.location === c.id) && moved(a.id) || (a.supply === c.id || a.location === c.id) && !P.armies[a.id])
      || p.garrison !== c.garrison - es.filter(e => e.field === 'garrison').reduce((n, e) => n + e.delta, 0)
      // 粮价随敌军压境上扬：近处敌军来去，急籴、市籴的价钱跟着变
      || foeNear(P, c.id) !== foeNear(after, c.id)) noisy.add(c.id);
  }
  // 军队的粮台与驻地一头有事，另一头也算有事（就地征粮多少看粮台发了多少）
  for (let changed = true; changed;) {
    changed = false;
    for (const a of Object.values(P.armies)) if (noisy.has(a.supply) !== noisy.has(a.location) && s.cities[a.location] && s.cities[a.supply]) { noisy.add(a.supply); noisy.add(a.location); changed = true; }
  }
  for (const c of Object.values(after.cities)) {
    const p = P.cities[c.id];
    if (!p || c.controller !== s.player || noisy.has(c.id)) continue;
    const es = later.get(c.id) ?? [];
    const f = fc.get(c.id)!;
    stats.compared++;
    // 各城起运来的银两取决于别城当月是否被围、易手：两边都扣去，只比本城自身的收支
    const remitIn = f.silver.items.filter(x => x.kind === 'remit' && x.v > 0).reduce((n, x) => n + x.v, 0);
    const remitGot = es.filter(e => e.field === 'silver' && e.src.kind === 'remit' && e.delta > 0).reduce((n, e) => n + e.delta, 0);
    for (const k of ['grain', 'silver'] as const) {
      const want = p[k] + f[k].total - (k === 'silver' ? remitIn : 0), got = c[k] - (k === 'silver' ? remitGot : 0);
      if (Math.abs(want - got) > 1) return `${c.id} 预估月底${k === 'grain' ? '粮' : '银'} ${Math.round(want)}，实际 ${Math.round(got)}（月中本城只有钱粮结算）`;
    }
  }
  // 断粮、欠饷损兵必有急报，急报数目自洽
  for (const e of after.ledger) {
    if (e.turn !== t || e.field !== 'garrison' || e.delta >= 0 || !/断粮|欠饷/.test(e.text)) continue;
    if (after.cities[e.node]?.controller !== s.player) continue;
    const reps = after.reports.filter(r => r.turn === t && r.node === e.node && r.cat === '急报');
    if (!reps.length) return `${e.node} ${e.text} ${-e.delta} 人，没有急报`;
    for (const r of reps) {
      const m = r.text.match(/应发 (\d+) 石，实发 (\d+) 石，缺 (\d+) 石/);
      if (m && (Number(m[1]) - Number(m[2]) !== Number(m[3]) || Number(m[3]) <= 0)) return `${e.node} 缺粮急报数目不合：${r.text}`;
    }
  }
  return null;
}

interface FParams { [k: string]: unknown; player: string; months: number; orders: number; k: number; starve: number }
function checkF(p: FParams): string | null {
  const s = structuredClone(baseState(p.player, p.months));
  const rng = makeRng(p.k);
  // 一部分城清空仓粮、府库，逼出急籴、断粮、欠饷
  const mine = Object.values(s.cities).filter(c => c.controller === s.player).sort((a, b) => a.id.localeCompare(b.id));
  for (let i = 0; i < p.starve && mine.length; i++) { const c = pick(rng, mine); c.grain = Math.floor(rng.next() * c.garrison * 0.5); if (rng.next() < 0.5) c.silver = Math.floor(rng.next() * 2000); }
  const orders = randomOrders(s, rng, p.orders);
  return forecastWhy(s, orders, runMonthAuto(s, orders));
}

describe('B1-1f 预告一致', () => {
  it('B1-1f-1 钱粮预估对月底实际；断粮欠饷必有急报', () => {
    forAll('B1-1f 预告', (rng): FParams => ({ player: pick(rng, PLAYABLE), months: pick(rng, [0, 1, 2, 4, 6, 9, 12]), orders: Math.floor(rng.next() * 6), k: Math.floor(rng.next() * 1e6), starve: Math.floor(rng.next() * 4) }), checkF, { seed: 601, quick: 30, deep: 2000 });
    expect(stats.compared).toBeGreaterThan(150);
  }, TIMEOUT);

  it('B1-1f-2 反例：驻军欠饷不足五成也逃散了人，须有急报', () => {
    expect(checkF({ player: 'shun', months: 0, orders: 0, k: 766650, starve: 2 })).toBeNull();
  });
});
