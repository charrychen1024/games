/* 本月得失：一月结算前后对照，本方得了什么、失了什么——钱粮兵民的总数增减与主要来由、城池得失、人物进出、战事胜负。
 * 供结算之后的“本月得失”动画卡用。钱粮来由按因果账归类；本方城池之间的起运、调拨不算得失。 */
import type { GameState, CauseSrc, ReportEntry, LedgerField, Order } from './types';
import { nodeName, topOf } from './state';

export interface Why { label: string; kind: string; v: number }
export interface Delta { before: number; after: number; up: Why[]; down: Why[] }
/** 人物进出：来投、殁、被执、离去，以及本方新俘获之人 */
export interface PersonMove { id: string; tag: '来投' | '殁' | '被执' | '离去' | '俘获'; good: boolean }
export interface MonthSummary {
  silver: Delta; grain: Delta; troops: Delta; pop: Delta;
  citiesGained: string[]; citiesLost: string[];
  peopleIn: string[]; peopleOut: string[]; prisoners: string[];
  people: PersonMove[]; cities: { id: string; gained: boolean }[];
  /** 直属之军（本家）的战绩；所属诸镇另记 */
  battlesWon: number; battlesLost: number; battlesDrawn: number;
  vassalWon: number; vassalLost: number; vassalDrawn: number;
  /** 你的一道命令带来了什么（2026-12-04 独立审查：首月总结直接指出一条命令的结果） */
  hit: OrderHit | null;
  /** 下个月最急的一件事 */
  next: NextUp | null;
}

/** 一道命令的结果：有成败的回报（ok），或账上一笔增减（field、delta）；node 供点按飞去 */
export interface OrderHit { node: string; text: string; ok?: boolean; field?: LedgerField; delta?: number; ref?: string }
/** 下月最急：siege 本方之城被围，starve 断粮缺粮，urgent 其余要我处理的急报 */
export interface NextUp { node: string; text: string; why: 'siege' | 'starve' | 'urgent' }

/** 各项增减折成可比的分量：钱粮五千、兵五百、城防五点、其余两点算“一份” */
const SCALE: Partial<Record<LedgerField, number>> = { silver: 5000, grain: 5000, garrison: 500, wall: 5, minxin: 2, order: 2, agri: 2, commerce: 2, edu: 2 };

/** 本月（turn = t）玩家命令带来的最显著一项：先看有成败的回报，再看账上本方命令所致的增减（增的优先） */
export function orderHit(after: GameState, t: number, f = after.player, issued: Order[] = []): OrderHit | null {
  const rep = after.reports.find(r => r.turn === t && r.src?.kind === 'order' && r.ok !== undefined && r.node && (!r.faction || r.faction === f));
  if (rep) return { node: rep.node!, text: rep.text, ok: rep.ok, ref: rep.src?.ref };
  // 只有本月新选的方针才算玩家的命令；旧方针的例行效果和主官自然治理不能混进来。
  const newPolicy = new Map<string, Set<string>>();
  for (const o of issued) if (o.kind === 'policy') {
    const kinds = newPolicy.get(o.node) ?? new Set<string>(); kinds.add(o.policy); newPolicy.set(o.node, kinds);
  }
  const g = new Map<string, { node: string; field: LedgerField; delta: number; text: string; big: number; ref?: string }>();
  for (const e of after.ledger) {
    const ownPolicy = e.src.kind === 'policy' && !!e.src.ref && newPolicy.get(e.node)?.has(e.src.ref);
    if (e.turn !== t || (e.src.kind !== 'order' && !ownPolicy) || !SCALE[e.field] || after.cities[e.node]?.controller !== f) continue;
    if (e.src.faction && e.src.faction !== f) continue;   // 电脑的赠银、调饷不算你的命令（B6）
    const k = `${e.node}|${e.field}|${e.src.ref ?? ''}`;
    const x = g.get(k) ?? { node: e.node, field: e.field, delta: 0, text: e.text, big: 0, ref: e.src.ref };
    x.delta += e.delta;
    if (Math.abs(e.delta) > x.big) { x.big = Math.abs(e.delta); x.text = e.text; }
    g.set(k, x);
  }
  const score = (x: { field: LedgerField; delta: number }) => Math.abs(x.delta) / SCALE[x.field]! * (x.delta > 0 ? 1 : 0.5);
  const best = [...g.values()].filter(x => Math.abs(x.delta) >= 0.5).sort((a, b) => score(b) - score(a))[0];
  return best ? { node: best.node, text: best.text, field: best.field, delta: Math.round(best.delta * 10) / 10, ref: best.ref } : null;
}

/** 这条军情要不要玩家处理：本方仍据有之城的急报（可调兵、运粮、换将），或本方之军断粮的急报 */
export function needsAction(s: GameState, r: ReportEntry, f = s.player): boolean {
  if (!(r.urgent || r.cat === '急报')) return false;
  if (r.faction && r.faction !== f) return false;
  if (r.src?.ref && s.armies[r.src.ref]?.faction === f) return true;
  return !!r.node && s.cities[r.node]?.controller === f;
}

/** 下个月最急的一件事：要处理的急报里，被围之城最先，断粮缺粮次之；没有急报时，本方被围之城 */
export function nextUp(after: GameState, t: number, f = after.player): NextUp | null {
  const why = (r: ReportEntry): NextUp['why'] => r.node && after.sieges[r.node] ? 'siege' : /断粮|缺粮/.test(r.text) ? 'starve' : 'urgent';
  const W = { siege: 0, starve: 1, urgent: 2 };
  const list = after.reports.filter(r => r.turn === t && needsAction(after, r, f))
    .map(r => ({ r, w: why(r), node: r.node ?? after.armies[r.src?.ref ?? '']?.location })).filter(x => x.node && after.cities[x.node]);
  list.sort((a, b) => W[a.w] - W[b.w]);
  if (list[0]) return { node: list[0].node!, text: list[0].r.text, why: list[0].w };
  const sg = Object.keys(after.sieges).find(n => after.cities[n]?.controller === f);
  return sg ? { node: sg, text: `${nodeName(sg)}被围`, why: 'siege' } : null;
}

const KIND_LABEL: Record<CauseSrc['kind'], string> = { income: '赋税田粮', upkeep: '粮饷开支', order: '政令', policy: '方针', event: '事件', battle: '战事', siege: '围城', remit: '起运', disaster: '灾异', diplomacy: '交涉' };

export function monthSummary(before: GameState, after: GameState, f = after.player, issued: Order[] = []): MonthSummary {
  const own = (s: GameState) => Object.values(s.cities).filter(c => c.controller === f);
  const sum = (s: GameState, k: 'silver' | 'grain' | 'pop') => own(s).reduce((n, c) => n + c[k], 0);
  const troops = (s: GameState) => own(s).reduce((n, c) => n + c.garrison, 0) + Object.values(s.armies).filter(a => a.faction === f).reduce((n, a) => n + a.troops, 0);
  // 本月因果账（本方之城），按来由归类；起运是本方内部挪移，不算得失
  const t = before.turn;
  const mine = new Set(own(after).map(c => c.id).concat(own(before).map(c => c.id)));
  const why = (field: 'silver' | 'grain'): Pick<Delta, 'up' | 'down'> => {
    const g = new Map<string, number>(), kinds = new Map<string, string>();
    for (const e of after.ledger) {
      if (e.turn !== t || e.field !== field || !mine.has(e.node) || e.src.kind === 'remit') continue;
      if (/调来|调粮往|调银往|运到|起运/.test(e.text)) continue;
      const label = e.src.kind === 'upkeep' && e.src.ref === 'market' ? '市面粜籴' : e.src.kind === 'upkeep' && /霉变/.test(e.text) ? '陈粮霉变' : KIND_LABEL[e.src.kind];
      g.set(label, (g.get(label) ?? 0) + e.delta);
      kinds.set(label, label === '市面粜籴' ? 'market' : label === '陈粮霉变' ? 'spoil' : e.src.kind);
    }
    const all = [...g.entries()].map(([label, v]) => ({ label, kind: kinds.get(label) ?? '', v: Math.round(v) })).filter(x => Math.abs(x.v) >= 1);
    return { up: all.filter(x => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 3), down: all.filter(x => x.v < 0).sort((a, b) => a.v - b.v).slice(0, 3) };
  };
  const d = (b: number, a: number, w?: Pick<Delta, 'up' | 'down'>): Delta => ({ before: Math.round(b), after: Math.round(a), up: w?.up ?? [], down: w?.down ?? [] });
  const was = new Set(own(before).map(c => c.id)), now = new Set(own(after).map(c => c.id));
  const citiesGained = [...now].filter(id => !was.has(id)).map(nodeName);
  const citiesLost = [...was].filter(id => !now.has(id)).map(nodeName);
  const peopleIn: string[] = [], peopleOut: string[] = [], prisoners: string[] = [], people: PersonMove[] = [];
  for (const c of Object.values(after.chars)) {
    const b = before.chars[c.id];
    const isMine = c.faction === f && c.status === 'active';
    const wasMine = !!b && b.faction === f && b.status === 'active';
    if (isMine && !wasMine) { peopleIn.push(c.name); people.push({ id: c.id, tag: '来投', good: true }); }
    if (wasMine && !isMine) { const tag = c.status === 'dead' ? '殁' : c.status === 'captured' ? '被执' : '离去'; peopleOut.push(`${c.name}（${tag}）`); people.push({ id: c.id, tag, good: false }); }
    if (c.status === 'captured' && c.captor === f && (!b || b.status !== 'captured')) { prisoners.push(c.name); people.push({ id: c.id, tag: '俘获', good: true }); }
  }
  let battlesWon = 0, battlesLost = 0, battlesDrawn = 0, vassalWon = 0, vassalLost = 0, vassalDrawn = 0;
  for (const r of after.battles) {
    if (r.turn !== t) continue;
    // 本部：本家出战；诸镇：奉本家号令者出战（本家奉他人号令时，宗主的仗不算本家的诸镇；2026-11-28 第三轮审查）
    const mineOrUnder = (x: string) => x === f || topOf(after, x) === f;
    const attackers = [r.attacker, ...(r.attackingFactions ?? [])];
    const defenders = [r.defender, ...(r.defendingFactions ?? [])];
    const direct = attackers.includes(f) || defenders.includes(f);
    const side = direct ? (attackers.includes(f) ? 'attacker' : 'defender') :
      attackers.some(mineOrUnder) ? 'attacker' : defenders.some(mineOrUnder) ? 'defender' : null;
    if (!side) continue;
    if (direct) { if (r.draw) battlesDrawn++; else if (r.winner === side) battlesWon++; else battlesLost++; }
    else { if (r.draw) vassalDrawn++; else if (r.winner === side) vassalWon++; else vassalLost++; }
  }
  return {
    silver: d(sum(before, 'silver'), sum(after, 'silver'), why('silver')),
    grain: d(sum(before, 'grain'), sum(after, 'grain'), why('grain')),
    troops: d(troops(before), troops(after)),
    pop: { before: sum(before, 'pop'), after: sum(after, 'pop'), up: [], down: [] },   // 万口不取整，界面按口计
    citiesGained, citiesLost, peopleIn, peopleOut, prisoners, battlesWon, battlesLost, battlesDrawn, vassalWon, vassalLost, vassalDrawn, people,
    hit: orderHit(after, t, f, issued), next: nextUp(after, t, f),
    cities: [...[...now].filter(id => !was.has(id)).map(id => ({ id, gained: true })), ...[...was].filter(id => !now.has(id)).map(id => ({ id, gained: false }))],
  };
}
