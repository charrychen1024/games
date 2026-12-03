/* B1-1h 时间边界：最后一个月、临近终了、停战期满、闰月等边界月份，命令照常执行或给出明确提示，不中断、不越过历法。 */
import { describe, expect, it } from 'vitest';
import { runMonthAuto } from '../../src/core/turn';
import { validateOrder, describeOrder } from '../../src/core/orders';
import { TOTAL_TURNS, LEAP_MONTHS, turnOf, dateLabel } from '../../src/core/calendar';
import { stance, setStance, relKey } from '../../src/core/state';
import type { GameState, Order, Stance } from '../../src/core/types';
import { forAll, TIMEOUT, pick } from './run';
import { baseState, PLAYABLE, randomOrders } from './gen';
import { makeRng } from '../../src/core/rng';

const LEAPS = Object.entries(LEAP_MONTHS).map(([y, m]) => turnOf(Number(y), m, true));

interface HParams { [k: string]: unknown; player: string; months: number; left: number; orders: number; k: number }
/** 把局面挪到剧本终了前 left 个月（left=1 即最后一月），排一批命令推进一月 */
function checkNearEnd(p: HParams): string | null {
  const s = structuredClone(baseState(p.player, p.months));
  s.turn = TOTAL_TURNS - p.left;
  const rng = makeRng(p.k);
  const orders = randomOrders(s, rng, p.orders);
  let out: GameState;
  try { out = runMonthAuto(s, orders); } catch (e) { return `终了前 ${p.left} 月结算中断：${(e as Error).message}`; }
  if (out.turn >= TOTAL_TURNS) return `回合越过历法：${out.turn}`;
  if (p.left === 1 && !out.ended) return '最后一月结算后没有结局';
  if (p.left > 1 && out.ended?.kind === 'undecided') return `还剩 ${p.left} 月就判了期满`;
  if (out.turn !== (out.ended ? s.turn : s.turn + 1)) return `回合推进不对：${s.turn} → ${out.turn}`;
  // 每道命令：照常执行，或在月报里说明为何未行
  const texts = out.reports.filter(r => r.turn === s.turn).map(r => r.text);
  for (const o of orders) {
    const d = describeOrder(s, o);
    if (texts.some(x => x.includes(`“${d}”未能施行`) || x.includes('政令已满'))) continue;
    if (o.kind === 'recruit' && !out.ledger.some(e => e.turn === s.turn && e.node === o.node && e.field === 'garrison' && e.src.ref === o.id && e.delta > 0)) return `终了前 ${p.left} 月募兵未入营：${d}`;
  }
  // 结果落在剧本终了之后的命令（远路使者、在途车队）：月报须写明来不及
  for (const m of out.missions) if (m.issuedTurn === s.turn && m.faction === s.player && m.arriveTurn >= TOTAL_TURNS && !texts.some(x => /终了/.test(x) && x.includes(describeOrder(s, m.order).slice(0, 6)))) return `使者 ${describeOrder(s, m.order)} 到 ${m.arriveTurn} 月才回，剧本已终了，月报未说明`;
  for (const v of out.convoys ?? []) if (v.sent === s.turn && v.faction === s.player && v.arrive >= TOTAL_TURNS && !texts.some(x => /终了/.test(x))) return `车队 ${v.id} 到 ${v.arrive} 月才到，剧本已终了，月报未说明`;
  return null;
}

/** 停战期满：回到约定的关系（after），缺省为交战；月报写明 */
interface TParams { [k: string]: unknown; player: string; months: number; pairs: number; k: number }
function checkTruce(p: TParams): string | null {
  const s = structuredClone(baseState(p.player, p.months));
  const rng = makeRng(p.k);
  const heads = Object.keys(s.factions).filter(f => !s.factions[f].defunct && s.factions[f].playable).sort();
  const set: [string, string, Stance | undefined][] = [];
  for (let i = 0; i < p.pairs; i++) {
    const a = pick(rng, heads), b = pick(rng, heads);
    if (a === b || set.some(([x, y]) => relKey(x, y) === relKey(a, b))) continue;
    const after = pick(rng, [undefined, 'neutral', 'alliance', 'war'] as const);
    setStance(s, a, b, 'truce', s.turn);
    if (after) s.relations[relKey(a, b)].after = after;
    // 未指定时 setStance 已按原有关系记下期满后的去处
    set.push([a, b, s.relations[relKey(a, b)].after]);
  }
  const out = runMonthAuto(s, []);
  for (const [a, b, after] of set) {
    // 同月一方改奉他人（正式归附）：旧约随之作废，不在此列
    if (out.factions[a].overlord !== s.factions[a].overlord || out.factions[b].overlord !== s.factions[b].overlord) continue;
    const want = after ?? 'war';
    // 名号可能同月改动（如张献忠部称大西）：前后两个名号都认
    const named = (r: { text: string }, f: string) => [out.factions[f].name, out.factions[f].short, s.factions[f].name].some(n => r.text.includes(n));
    const msg = out.reports.find(r => r.turn === s.turn && r.cat === '交涉' && named(r, a) && named(r, b) && /期满|期已满/.test(r.text));
    if (!msg) return `${a} 与 ${b} 停战期满，月报未提`;
    const now = stance(out, a, b);
    // 期满之后同月另有交涉（翻脸、议和、结盟）则以后者为准
    // 玩家一方的交涉月报常不写本方名号
    const later = out.reports.some(r => r.turn === s.turn && r !== msg && ['交涉', '军报', '急报'].includes(r.cat) && ((named(r, a) && named(r, b)) || (a === s.player && named(r, b)) || (b === s.player && named(r, a))))
      || out.reports.some(r => r.turn === s.turn && r.cat === '史事');
    if (now !== want && !later && !out.factions[a].defunct && !out.factions[b].defunct) return `${a} 与 ${b} 停战期满应回到 ${want}，实为 ${now}`;
  }
  return null;
}

describe('B1-1h 时间边界', () => {
  it('B1-1h-1 终了前一至十二月：照常结算、不越历法、远期命令有提示', () => {
    forAll('B1-1h 终了前', (rng): HParams => ({ player: pick(rng, PLAYABLE), months: pick(rng, [0, 2, 6]), left: pick(rng, [1, 1, 1, 2, 3, 4, 6, 12]), orders: Math.floor(rng.next() * 8), k: Math.floor(rng.next() * 1e6) }), checkNearEnd, { seed: 801, quick: 40, deep: 1500, floor: { left: 1 } });
  }, TIMEOUT);

  it('B1-1h-2 停战期满回到约定关系并有月报', () => {
    forAll('B1-1h 停战期满', (rng): TParams => ({ player: pick(rng, PLAYABLE), months: pick(rng, [0, 3, 8]), pairs: 1 + Math.floor(rng.next() * 4), k: Math.floor(rng.next() * 1e6) }), checkTruce, { seed: 802, quick: 60, deep: 1500 });
  }, TIMEOUT);

  it('B1-1h-3 闰月：逐个闰月推进一月，日期不重、不中断', () => {
    for (const t of LEAPS) for (const player of PLAYABLE) {
      const s = structuredClone(baseState(player, 0));
      s.turn = t;
      const out = runMonthAuto(s, randomOrders(s, makeRng(t), 4));
      expect(out.turn).toBe(t + 1);
      const pol = Object.values(out.factions)[0].polity;
      void pol;
      expect(dateLabel(undefined, t)).not.toBe(dateLabel(undefined, t + 1));
    }
  }, TIMEOUT);

  it('B1-1h-5 反例：最后一月发出的远路调拨，月报写明剧本终了前运不到', () => {
    expect(checkNearEnd({ player: 'shun', months: 0, left: 1, orders: 1, k: 573568 })).toBeNull();
  });

  it('B1-1h-4 原例：最后一月南京募兵照常入营', () => {
    const s = structuredClone(baseState('hongguang', 0));
    s.turn = TOTAL_TURNS - 1;
    const o: Order = { id: 'r', kind: 'recruit', node: 'nanjing', troops: 1000 };
    expect(validateOrder(s, 'hongguang', o)).toBeNull();
    const out = runMonthAuto(s, [o]);
    expect(out.ledger.some(e => e.src.ref === 'r' && e.field === 'garrison' && e.delta === 1000)).toBe(true);
    expect(out.ended?.kind).toBe('undecided');
  });
});
