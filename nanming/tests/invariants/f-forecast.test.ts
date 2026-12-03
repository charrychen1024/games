/* B1-1f 预告一致：月初的钱粮预估与月底实际一致（本城未受战事、史事、电脑行动、军队调动影响时须分毫不差）；
 * 断粮、欠饷损兵必有急报，急报所写的应发、实发、缺额与结算相符。 */
import { describe, expect, it } from 'vitest';
import { runMonthAuto } from '../../src/core/turn';
import { cityForecasts, marketCap } from '../../src/core/economy';
import { projectOrders } from '../../src/core/orders';
import type { GameState } from '../../src/core/types';
import { hostile } from '../../src/core/state';
import { neighbors } from '../../src/data/geography';
import { forAll, TIMEOUT, pick } from './run';
import { baseState, PLAYABLE, randomOrders } from './gen';
import { makeRng } from '../../src/core/rng';
import { autoResolve, quickTrials } from '../../src/core/resolve';
import { lossesOf } from '../../src/core/battle';
import { genSmooth, smoothBattle, type SmoothParams } from './smooth';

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
    // 起运来往的银两取决于别城、沿途当月是否被围、易手、断路（月中撤离、行军都会改变粮道）：两边都扣去，只比本城自身的收支
    const remitIn = f.silver.items.filter(x => x.kind === 'remit').reduce((n, x) => n + x.v, 0);
    const remitGot = es.filter(e => e.field === 'silver' && e.src.kind === 'remit').reduce((n, e) => n + e.delta, 0);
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

const causeSeen = { quota: 0, silver: 0, siege: 0 };
/** 守军缺粮急报的原因与实情相符：按月中账目逐条复演到发口粮那一刻，看市面额度还剩多少。
 *  额度未尽而仍缺粮，只能是银子不够；额度已尽则是市面无粮可买（2026-11-28 审查遗项：额度用完写成买不起）。 */
export function causeWhy(s: GameState, after: GameState): string | null {
  const t = s.turn;
  for (const r of after.reports) {
    if (r.turn !== t || r.cat !== '急报' || !r.node || !/守军缺粮/.test(r.text)) continue;
    const c0 = s.cities[r.node];
    if (!c0) continue;
    const c = { ...c0 };
    let used = c0.tradeTurn === t ? c0.tradeN ?? 0 : 0, at: typeof c | null = null;
    for (const e of after.ledger) {
      if (e.turn !== t || e.node !== r.node) continue;
      if (e.field === 'grain' && /^驻军.*口粮/.test(e.text)) { at = { ...c }; break; }
      (c as Record<string, unknown>)[e.field] = (c[e.field] as number) + e.delta;
      if (e.field === 'grain' && /籴|粜/.test(e.text)) used += Math.abs(e.delta);
    }
    if (!at) return `${r.node} 有缺粮急报，账上却无发口粮一条：${r.text}`;
    const left = marketCap(after, at) - used;
    const sieged = !!after.sieges[r.node] || !!s.sieges[r.node];
    if (/被围/.test(r.text)) { causeSeen.siege++; if (!sieged) return `${r.node} 未被围，缺粮急报却写城被围：${r.text}`; }
    else if (/市面/.test(r.text)) { causeSeen.quota++; if (left > 200) return `${r.node} 发粮时市面额度尚余 ${left} 石，缺粮急报却写市面无粮：${r.text}`; }
    else if (/银/.test(r.text)) { causeSeen.silver++; if (left <= 0) return `${r.node} 发粮时市面额度已尽（余 ${left} 石），缺粮急报却写银子不足：${r.text}`; }
    else return `${r.node} 缺粮急报没写原因：${r.text}`;
  }
  return null;
}

interface FParams { [k: string]: unknown; player: string; months: number; orders: number; k: number; starve: number; quota?: number }
function checkF(p: FParams): string | null {
  const s = structuredClone(baseState(p.player, p.months));
  const rng = makeRng(p.k);
  // 一部分城清空仓粮、府库，逼出急籴、断粮、欠饷
  const mine = Object.values(s.cities).filter(c => c.controller === s.player).sort((a, b) => a.id.localeCompare(b.id));
  for (let i = 0; i < p.starve && mine.length; i++) { const c = pick(rng, mine); c.grain = Math.floor(rng.next() * c.garrison * 0.5); if (rng.next() < 0.5) c.silver = Math.floor(rng.next() * 2000); }
  // 一部分城本月市面额度已被占去（先前粜籴），逼出“额度已尽”的缺粮
  if (p.quota) for (const c of mine) if (rng.next() < p.quota * 0.25) { c.tradeTurn = s.turn; c.tradeN = Math.round(marketCap(s, c) * (0.5 + rng.next())); }
  const orders = randomOrders(s, rng, p.orders);
  const after = runMonthAuto(s, orders);
  return forecastWhy(s, orders, after) ?? causeWhy(s, after);
}

describe('B1-1f 预告一致', () => {
  it('B1-1f-1 钱粮预估对月底实际；断粮欠饷必有急报', () => {
    forAll('B1-1f 预告', (rng): FParams => ({ player: pick(rng, PLAYABLE), months: pick(rng, [0, 1, 2, 4, 6, 9, 12]), orders: Math.floor(rng.next() * 6), k: Math.floor(rng.next() * 1e6), starve: Math.floor(rng.next() * 4) }), checkF, { seed: 601, quick: 30, deep: 2000 });
    expect(stats.compared).toBeGreaterThan(150);
  }, TIMEOUT);

  it('B1-1f-3 守军缺粮急报的原因与实情相符（被围、市面额度已尽、银子不够）', () => {
    forAll('B1-1f 缺粮原因', (rng): FParams => ({ player: pick(rng, PLAYABLE), months: pick(rng, [0, 1, 2, 4, 6, 9, 12]), orders: Math.floor(rng.next() * 4), k: Math.floor(rng.next() * 1e6), starve: 1 + Math.floor(rng.next() * 4), quota: 1 + Math.floor(rng.next() * 3) }), checkF, { seed: 603, quick: 24, deep: 2000 });
    expect(causeSeen.quota + causeSeen.silver).toBeGreaterThan(3);
  }, TIMEOUT);

  it('B1-1f-4 攻城建议的快算五局与实际结算同一口径：实际胜负与折损落在五局之内', () => {
    // 交部将攻城、菜单快进都按本场种子结算（B1-1b）；快算五局须把这一局算在内，写“五局全负”时实际不得攻下，折损不出五局的范围
    const check = (sp: SmoothParams): string | null => {
      const b = smoothBattle({ ...sp, kind: 'siege' }, sp.a2, sp.seed);
      const q = quickTrials(b), r = autoResolve(b), loss = lossesOf(r, 'att');
      if (q.wins === 0 && r.winner === 'att') return `快算五局全负，实际却攻下（种子 ${b.seed}）`;
      if (q.wins === 5 && r.winner !== 'att') return `快算五局全胜，实际却未攻下（种子 ${b.seed}）`;
      if (loss < q.minLoss || loss > q.maxLoss) return `实际折损 ${loss}，不在快算五局 ${q.minLoss}～${q.maxLoss} 之内`;
      return null;
    };
    forAll('B1-1f 快算五局', (rng) => ({ ...genSmooth(rng), kind: 'siege' as const }), check, { seed: 604, quick: 16, deep: 1000, shrink: () => [] });
  }, TIMEOUT);

  it('B1-1f-2 反例：驻军欠饷不足五成也逃散了人，须有急报', () => {
    expect(checkF({ player: 'shun', months: 0, orders: 0, k: 766650, starve: 2 })).toBeNull();
  });
});
