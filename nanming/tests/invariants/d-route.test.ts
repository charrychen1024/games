/* B1-1d 通路：军队、钱粮、俘获的每一次转移，起运时道路必须可通；途中被切断时按统一规则处理（折返、转投散失或损失），并发出急报。
 * 借道许可只对获准的一方单向有效。 */
import { describe, expect, it } from 'vitest';
import { createGame } from '../../src/data/scenario1644';
import { applyOrder } from '../../src/core/orders';
import { arriveConvoys } from '../../src/core/economy';
import { capture, retreatLeg } from '../../src/core/military';
import { evacPlan } from '../../src/core/evacuate';
import { supplyRoute, armyRoute, grantPassage, closedTo } from '../../src/core/route';
import { friendly, hostile, setStance } from '../../src/core/state';
import { runMonthAuto } from '../../src/core/turn';
import type { Convoy, GameState } from '../../src/core/types';
import { neighbors } from '../../src/data/geography';
import { forAll, TIMEOUT, pick } from './run';
import { buildCity, genCity, type CityParams, PLAYABLE, baseState } from './gen';
import { makeRng } from '../../src/core/rng';

/** 节点对 f 而言过不去：敌城、被敌围、敌军驻扎、停战闭关 */
function blocked(s: GameState, f: string, node: string): boolean {
  const c = s.cities[node];
  if (!c) return false;
  if (!friendly(s, f, c.controller) && (hostile(s, f, c.controller) || closedTo(s, f, node))) return true;
  if (s.sieges[node] && !friendly(s, f, s.sieges[node].attacker)) return true;
  return Object.values(s.armies).some(a => a.progress === 0 && a.location === node && hostile(s, f, a.faction));
}

const stats = { convoys: 0, diverted: 0 };
interface ConvoyParams { [k: string]: unknown; player: string; from: number; to: number; silver: number; grain: number; cutMonth: number; cut: number; cutAt: number; seed: number }
const genConvoy = (rng: ReturnType<typeof makeRng>): ConvoyParams => ({
  player: pick(rng, PLAYABLE), from: Math.floor(rng.next() * 40), to: Math.floor(rng.next() * 40),
  silver: Math.floor(rng.next() * 50000), grain: Math.floor(rng.next() * 50000), cutMonth: Math.floor(rng.next() * 3), cut: Math.floor(rng.next() * 5), cutAt: Math.floor(rng.next() * 10), seed: 1 + Math.floor(rng.next() * 1e6),
});

/** 在途车队：逐月推进，期间按参数切断前路；车队不得穿过断处，到账不多于起运，改道或散失必有急报 */
function checkConvoy(p: ConvoyParams): string | null {
  const s = createGame(p.player, p.seed);
  const P = s.player;
  const mine = Object.values(s.cities).filter(c => c.controller === P && !s.sieges[c.id]).sort((a, b) => a.id.localeCompare(b.id));
  // 目的地：本方或同阵营友方之城
  const dests = Object.values(s.cities).filter(c => friendly(s, P, c.controller) && !s.sieges[c.id]).sort((a, b) => a.id.localeCompare(b.id));
  if (!mine.length || dests.length < 2) return null;
  const A = mine[p.from % mine.length], B = dests[(p.to * 7) % dests.length];
  if (A.id === B.id || (!p.silver && !p.grain)) return null;
  const leg = supplyRoute(s, P, A.id, B.id);
  if (leg.reason || leg.days <= 30) return null;
  A.silver = Math.max(A.silver, p.silver); A.grain = Math.max(A.grain, p.grain);
  applyOrder(s, P, { id: 'tr', kind: 'transfer', from: A.id, to: B.id, silver: p.silver, grain: p.grain });
  const v0 = s.convoys?.find(v => v.id === 'tr');
  if (!v0) return '路远的调拨没有生成在途车队';
  stats.convoys++;
  const sent = { silver: v0.silver, grain: v0.grain };
  const foe = Object.keys(s.factions).find(f => f !== P && !friendly(s, f, P) && s.factions[f].playable) ?? 'local';
  let delivered = { silver: 0, grain: 0 };
  let last: Convoy | undefined = structuredClone(v0);
  for (let m = 0; m < 14; m++) {
    if (m === p.cutMonth && p.cut) {
      setStance(s, foe, P, 'war');
      const rest: string[] = last?.path ?? [];
      const at = rest[p.cutAt % Math.max(1, rest.length)] ?? B.id;
      if (p.cut === 1 && s.cities[at]) s.cities[at].controller = foe;
      if (p.cut === 2) s.cities[B.id].controller = foe;
      if (p.cut === 3) s.sieges[B.id] = { node: B.id, attacker: foe, armies: [], startTurn: s.turn, months: 1 };
      if (p.cut === 4) { const a = Object.values(s.armies).find(x => x.faction === foe); if (a) { a.location = at; a.path = []; a.progress = 0; } }
    }
    const reps0 = s.reports.length;
    const ledger0 = s.ledger.length;
    arriveConvoys(s);
    const now: Convoy | undefined = s.convoys?.find(v => v.id === 'tr');
    for (const e of s.ledger.slice(ledger0)) if (e.src.ref === 'tr' && e.delta > 0) {
      if (e.field === 'silver') delivered.silver += e.delta;
      if (e.field === 'grain') delivered.grain += e.delta;
      const c = s.cities[e.node];
      if (!friendly(s, P, c.controller)) return `车队把钱粮交到了非友方之城 ${e.node}`;
      if (s.sieges[e.node] && !friendly(s, P, s.sieges[e.node].attacker)) return `车队运进了被围的 ${e.node}`;
    }
    const news = s.reports.slice(reps0).filter(r => r.src?.ref === 'tr');
    if (news.some(r => r.cat === '急报')) stats.diverted++;
    // 尚未离城（停在起运之城）就遇阻：原数留在城中，不该散失
    const atHome = last?.cursor && last.cursor.node === last.from && last.cursor.progress === 0;
    if (atHome && !now) {
      const back = s.ledger.slice(ledger0).filter(e => e.src.ref === 'tr' && e.node === last!.from && e.delta > 0);
      const sv = back.filter(e => e.field === 'silver').reduce((n, e) => n + e.delta, 0), gr = back.filter(e => e.field === 'grain').reduce((n, e) => n + e.delta, 0);
      if (back.length && (sv < last!.silver - 1 || gr < last!.grain - 1)) return `车队尚未离开 ${last!.from} 便遇阻，折回入库时少了：银 ${last!.silver}→${sv}，粮 ${last!.grain}→${gr}`;
    }
    if (last && now && now.cursor && last.cursor && now.cursor.node !== last.cursor.node && blocked(s, P, now.cursor.node)) return `第 ${m} 月车队走进了不通之地 ${now.cursor.node}`;
    if (last && now && now.to !== last.to && !news.some(r => r.cat === '急报')) return `车队改投 ${now.to}，没有急报`;
    if (last && !now && !s.ledger.slice(ledger0).some(e => e.src.ref === 'tr' && e.delta > 0) && !news.some(r => r.cat === '急报')) return '车队在途散失，没有急报';
    last = now ? structuredClone(now) : undefined;
    s.turn++;
    if (!last) break;
  }
  if (delivered.silver > sent.silver + 1 || delivered.grain > sent.grain + 1) return `到账多于起运：起运 ${JSON.stringify(sent)}，到账 ${JSON.stringify(delivered)}`;
  return null;
}

/** 弃城、撤离：去处须沿当下可通之路走得到 */
function checkRetreat(p: CityParams & { cuts: number; cutSeed: number }): string | null {
  const built = buildCity(p);
  if (!built) return null;
  const { s, node } = built;
  const H = p.host;
  // 随机切断几处本方之城（改归攻方）
  const rng = makeRng(p.cutSeed);
  const own = Object.values(s.cities).filter(c => c.controller === H && c.id !== node).sort((a, b) => a.id.localeCompare(b.id));
  for (let i = 0; i < p.cuts && own.length; i++) pick(rng, own).controller = p.attacker;
  const view = { ...s, sieges: Object.fromEntries(Object.entries(s.sieges).filter(([k]) => k !== node)) } as GameState;
  const leg = retreatLeg(s, node);
  if (leg && supplyRoute(view, H, node, leg.to).reason) return `弃城去处 ${leg.to} 走不到`;
  // 弃城：兵银到了谁手里，都要走得到
  const t = structuredClone(s);
  const g0 = t.cities[node].garrison;
  capture(t, node, p.attacker, '弃城');
  const got = t.ledger.filter(e => e.field === 'garrison' && e.delta > 0 && e.node !== node && e.src.ref === `弃城:${node}`);
  for (const e of got) if (supplyRoute(view, H, node, e.node).reason) return `弃城守军越过封锁到了 ${e.node}`;
  for (const v of t.convoys ?? []) if (v.from === node && supplyRoute(view, H, node, v.to).reason) return `弃城车队的去处 ${v.to} 走不到`;
  if (!leg && g0 > 0 && (got.length || (t.convoys ?? []).some(v => v.from === node))) return '无路可退却仍运走了守军';
  // 撤离：只许撤往走得到的本方之城
  for (const d of own.filter(c => c.controller === H).slice(0, 6)) {
    const plan = evacPlan(s, H, node, d.id, {});
    if (!plan.error && supplyRoute(view, H, node, d.id).reason) return `撤离可去走不到的 ${d.id}`;
  }
  return null;
}

/** 借道单向：主人许客人过境，主人并不因此得入客人之城 */
interface PassParams { [k: string]: unknown; host: string; guest: string; truce: number; seed: number }
function checkPassage(p: PassParams): string | null {
  if (p.host === p.guest) return null;
  const s = createGame(p.host, p.seed);
  setStance(s, p.host, p.guest, p.truce ? 'truce' : 'neutral', p.truce ? s.turn + 12 : undefined);
  if (friendly(s, p.host, p.guest)) return null;
  grantPassage(s, p.host, p.guest, s.turn + 12);
  for (const c of Object.values(s.cities)) {
    if (c.controller === p.host && closedTo(s, p.guest, c.id)) return `${p.host} 许 ${p.guest} 借道，${c.id} 仍对客人闭关`;
    if (c.controller === p.guest && p.truce && !closedTo(s, p.host, c.id)) return `${p.host} 许 ${p.guest} 借道，客人之城 ${c.id} 反向对主人开放`;
  }
  if (p.truce) {
    const from = Object.values(s.cities).find(c => c.controller === p.host)?.id;
    const to = Object.values(s.cities).find(c => c.controller === p.guest)?.id;
    if (from && to && armyRoute(s, p.host, from, to, false)) return `主人 ${p.host} 能把军队开进客人之城 ${to}`;
  }
  return null;
}

/** 整月：没有军队在月末落进对它闭关的城（本来就在那里的除外） */
interface MarchParams { [k: string]: unknown; player: string; months: number; truces: number; grants: number; k: number }
function checkMarch(p: MarchParams): string | null {
  const s = structuredClone(baseState(p.player, p.months));
  const rng = makeRng(p.k);
  const heads = Object.keys(s.factions).filter(f => !s.factions[f].defunct && s.factions[f].playable).sort();
  for (let i = 0; i < p.truces; i++) { const a = pick(rng, heads), b = pick(rng, heads); if (a !== b) setStance(s, a, b, 'truce', s.turn + 6); }
  for (let i = 0; i < p.grants; i++) { const a = pick(rng, heads), b = pick(rng, heads); if (a !== b) grantPassage(s, a, b, s.turn + 6); }
  const at0 = new Map(Object.values(s.armies).map(a => [a.id, a.location]));
  const out = runMonthAuto(s, []);
  for (const a of Object.values(out.armies)) {
    if (a.progress > 0 || at0.get(a.id) === a.location) continue;
    if (closedTo(out, a.faction, a.location) && closedTo(s, a.faction, a.location)) return `${a.id}（${a.faction}）月末落进了对它闭关的 ${a.location}`;
  }
  void neighbors;
  return null;
}

describe('B1-1d 通路', () => {
  it('B1-1d-1 在途车队：不穿过断处，不多到账，改投与散失必有急报', () => {
    forAll('B1-1d 在途车队', genConvoy, checkConvoy, { seed: 401 });
    // 扫描确有在途车队，且有改道、折返
    expect(stats.convoys).toBeGreaterThan(40);
    expect(stats.diverted).toBeGreaterThan(5);
  }, TIMEOUT);

  it('B1-1d-2 弃城与撤离：去处须走得到', () => {
    forAll('B1-1d 弃城撤离', (rng) => ({ ...genCity(rng), cuts: Math.floor(rng.next() * 8), cutSeed: Math.floor(rng.next() * 1e6) }), checkRetreat, { seed: 402 });
  }, TIMEOUT);

  it('B1-1d-3 借道单向有效', () => {
    forAll('B1-1d 借道单向', (rng): PassParams => ({ host: pick(rng, PLAYABLE), guest: pick(rng, ['hongguang', 'zheng', 'qing', 'shun', 'xi', 'gaojie', 'zuoliangyu', 'mingprov']), truce: rng.next() < 0.6 ? 1 : 0, seed: 1 + Math.floor(rng.next() * 1e6) }), checkPassage, { seed: 403 });
  }, TIMEOUT);

  it('B1-1d-4 整月行军：不落进闭关之城', () => {
    forAll('B1-1d 闭关', (rng): MarchParams => ({ player: pick(rng, PLAYABLE), months: pick(rng, [0, 3, 8]), truces: Math.floor(rng.next() * 6), grants: Math.floor(rng.next() * 3), k: Math.floor(rng.next() * 1e6) }), checkMarch, { seed: 404, quick: 40, deep: 1000 });
  }, TIMEOUT);

  it('B1-1d-6 反例：车队尚未离开起运之城便遇阻，原数入库、不散失', () => {
    expect(checkConvoy({ player: 'zheng', from: 0, to: 26, silver: 0, grain: 7, cutMonth: 0, cut: 4, cutAt: 0, seed: 0 })).toBeNull();
    expect(checkConvoy({ player: 'zheng', from: 2, to: 26, silver: 48036, grain: 33047, cutMonth: 0, cut: 4, cutAt: 1, seed: 682838 })).toBeNull();
  });

  it('B1-1d-5 原例：郑氏中左所运银至永昌，途中尽成敌境，不再全额到账', () => {
    expect(checkConvoy({ player: 'hongguang', from: 0, to: 1, silver: 10000, grain: 0, cutMonth: 1, cut: 1, cutAt: 2, seed: 1 })).toBeNull();
  });
});
