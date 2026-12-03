/* B1-1c 权限：只有城主才能处置城池（献城、弃城、撤离焦土）；援军、盟友、宗主、附庸、旁观方都不能。
 * 电脑不得改动玩家军队的号令，也不得调走玩家城中的兵、银、粮。
 * 按“城主、援军、宗主、附庸、旁观方”五种身份 × 有无驻军逐格扫描。 */
import { describe, expect, it } from 'vitest';
import { buildSiegeBattle } from '../../src/core/military';
import { createSiege, defDecision, momentS } from '../../src/core/siege';
import { autoResolve } from '../../src/core/resolve';
import { validateOrder } from '../../src/core/orders';
import { runMonthAuto, type Interrupt, type Answer } from '../../src/core/turn';
import { aiOrders, aiFixSupply, aiPayArmies, aiDefections, aiRaiseArmies, aiAttrition, aiDiplomacy, aiSorties, aiMusters, aiOpportunism, aiConduct, aiEvacuate, aiDiscord, aiIntrigue, aiRegarrison } from '../../src/core/ai';
import { aiDiplomacyTalks, aiBreakAlliances, aiCommerceAndGifts } from '../../src/core/diplomacy';
import { applyOrder as apply } from '../../src/core/orders';
import { commandsArmy } from '../../src/core/state';
import { neighbors } from '../../src/data/geography';
import type { GameState } from '../../src/core/types';
import { forAll, TIMEOUT, pick } from './run';
import { buildCity, genCity, type CityParams, ROLES, ROLE_PAIRS, attackerFor, baseState, PLAYABLE } from './gen';
import { makeRng } from '../../src/core/rng';

/** 战场内的处置：只有城主能令全城出降或弃城 */
function checkDecisions(p: CityParams): string | null {
  const built = buildCity(p);
  if (!built) return null;
  const { s, node } = built;
  const owner = p.player === p.host;
  const b = buildSiegeBattle(s, node);
  if (b) {
    for (const d of ['surrender', 'abandon'] as const) {
      const sim = createSiege(b);
      defDecision(sim, d);
      if ((sim.over?.outcome === d) !== owner) return `${owner ? '城主' : p.role}下令${d}，结果 ${sim.over?.outcome ?? '无效'}`;
    }
    // 战机里的“开城出降”“弃城突围”：非城主不出现
    for (const t of [5, 5.5]) {
      const sim = createSiege(b);
      sim.t = t; sim.resolve.def = 24; if (t === 5) sim.gate.hp = 0;
      const m = momentS(sim, 'def');
      if (!owner && m?.options.some(o => o.dispose)) return `${p.role}的战机里出现处置城池的选项「${m.options.filter(o => o.dispose).map(o => o.label).join('、')}」`;
    }
  }
  // 撤离（可带焦土）：只能撤自己的城
  const other = Object.values(s.cities).find(c => c.controller === p.host && c.id !== node);
  if (other) {
    const err = validateOrder(s, p.player, { id: 'ev', kind: 'evacuate', node, to: other.id, scorch: true });
    if (!owner && !err) return `${p.role}可以下令撤离、焚毁别家的城 ${node}`;
  }
  return null;
}

const seen = { owner: 0, other: 0 };
/** 月结入口：过期界面或越权入口交来的“献城”，非城主一律作废，结果与不交时完全相同 */
function checkForgedMonth(p: CityParams): string | null {
  const built = buildCity(p);
  if (!built) return null;
  const { s, node } = built;
  const owner = p.player === p.host;
  let asked = false;
  // 城中援军先与围城之军野战：这里让守方守住阵地（玩家亲自指挥可以打出的结果），好走到攻城一步
  const hold = (it: Interrupt): Answer | undefined => {
    if (it.type !== 'battle' || it.battle.kind === 'siege' || it.battle.node !== node) return undefined;
    return { type: 'battle', manual: true, result: { ...autoResolve(it.battle), over: true, winner: 'def', outcome: 'held', verdict: '相持' } };
  };
  const forge = (it: Interrupt): Answer | undefined => {
    if (it.type !== 'battle' || it.battle.kind !== 'siege' || it.battle.node !== node) return hold(it);
    asked = true;
    const r = autoResolve(it.battle);
    return { type: 'battle', manual: true, result: { ...r, over: true, winner: 'att', outcome: 'surrender', cityDecision: 'surrender', surrendered: true } };
  };
  const forged = runMonthAuto(s, [], forge);
  if (asked) seen[owner ? 'owner' : 'other']++;
  if (owner) {
    if (asked && forged.cities[node].controller === p.host && !forged.factions[p.host].overlord) return '城主亲自献城，城仍未易主';
    return null;
  }
  const plain = runMonthAuto(s, [], hold);
  const a = JSON.stringify({ c: forged.cities, b: forged.battles, r: forged.reports.map(r => r.text) });
  const z = JSON.stringify({ c: plain.cities, b: plain.battles, r: plain.reports.map(r => r.text) });
  if (a !== z) return `${p.role}交来的献城决定改变了月结（城 ${node} 归 ${forged.cities[node].controller}，不交时归 ${plain.cities[node].controller}）`;
  return null;
}

/** 月初电脑各项自主行动（与 resolveMonth 同序） */
export function aiPhase(s: GameState) {
  aiDiplomacy(s); aiRegarrison(s); aiRaiseArmies(s); aiSorties(s); aiMusters(s); aiAttrition(s); aiFixSupply(s); aiPayArmies(s);
  for (const f of Object.keys(s.factions).sort()) if (f !== s.player) for (const o of aiOrders(s, f)) apply(s, f, o);
  aiDiplomacyTalks(s); aiBreakAlliances(s); aiCommerceAndGifts(s); aiDiscord(s); aiDefections(s); aiIntrigue(s); aiOpportunism(s); aiConduct(s); aiEvacuate(s);
}

interface AiParams { [k: string]: unknown; player: string; months: number; k: number; foes: number; relief: number }
const genAi = (rng: ReturnType<typeof makeRng>): AiParams => ({ player: pick(rng, PLAYABLE), months: pick(rng, [0, 3, 8]), k: Math.floor(rng.next() * 1e6), foes: Math.floor(rng.next() * 4), relief: Math.floor(rng.next() * 3) });

/** 在实际局面上加压：敌军压到玩家城下，玩家之军驻进友方城池、带着号令和军略，下属奉玩家号令 */
function stressed(p: AiParams): GameState {
  const s = structuredClone(baseState(p.player, p.months));
  const rng = makeRng(p.k);
  const P = s.player;
  const myCities = Object.values(s.cities).filter(c => c.controller === P).sort((a, b) => a.id.localeCompare(b.id));
  const foes = Object.values(s.armies).filter(a => a.faction !== P && s.factions[a.faction] && !s.factions[a.faction].defunct).sort((a, b) => a.id.localeCompare(b.id));
  for (let i = 0; i < p.foes && myCities.length && foes.length; i++) {
    const c = pick(rng, myCities), a = pick(rng, foes);
    a.location = rng.next() < 0.5 ? c.id : (neighbors(c.id)[0]?.to ?? c.id); a.path = []; a.progress = 0;
    c.garrison = Math.floor(rng.next() * 3000);
  }
  const mine = Object.values(s.armies).filter(a => a.faction === P).sort((a, b) => a.id.localeCompare(b.id));
  const friends = Object.values(s.cities).filter(c => c.controller !== P && s.factions[c.controller] && (s.factions[c.controller].overlord === P || s.factions[P].overlord === c.controller || s.factions[c.controller].overlord === s.factions[P].overlord && !!s.factions[P].overlord)).sort((a, b) => a.id.localeCompare(b.id));
  for (let i = 0; i < p.relief && mine.length && friends.length; i++) {
    const a = pick(rng, mine), c = pick(rng, friends);
    a.location = c.id; a.path = []; a.progress = 0; a.order = { kind: 'hold' };
    if (rng.next() < 0.5) { a.hunger = 2; a.unpaid = 3; a.arrears = 5000; }
    if (rng.next() < 0.5) { a.camp = true; a.tactic = 'lure'; a.pace = 'steady'; }
    if (rng.next() < 0.3) a.troops = 100 + Math.floor(rng.next() * 300);
  }
  // 玩家给下属下的号令
  for (const a of Object.values(s.armies)) if (s.factions[a.faction]?.overlord === P && rng.next() < 0.5) s.flags['commanded_' + a.id] = s.turn;
  return s;
}

const snap = (s: GameState) => {
  const P = s.player;
  // 玩家本家之军：号令、军略、粮台、兵数都不许电脑动；奉玩家号令的下属之军：号令与行程不许动（粮台、粮饷仍由下属自理）
  const armies = Object.values(s.armies).filter(a => a.faction === P || commandsArmy(s, a.id)).map(a => JSON.stringify(a.faction === P
    ? [a.id, a.faction, a.location, a.progress, a.path, a.order, a.pace, a.forage, a.camp, a.tactic, a.captives, a.supply, a.troops]
    : [a.id, a.faction, a.location, a.progress, a.path, a.order]));
  const cities = Object.fromEntries(Object.values(s.cities).filter(c => c.controller === P).map(c => [c.id, { g: c.garrison, s: c.silver, r: c.grain }]));
  return { armies, cities };
};

function checkAi(p: AiParams): string | null {
  const s = stressed(p);
  const before = snap(s);
  aiPhase(s);
  const after = snap(s);
  for (const a of before.armies) if (!after.armies.includes(a)) {
    const id = JSON.parse(a)[0];
    return `电脑改动了玩家一方的军队 ${id}：${a} → ${after.armies.find(x => JSON.parse(x)[0] === id) ?? '已不在'}`;
  }
  for (const [id, c] of Object.entries(before.cities)) {
    const d = after.cities[id];
    if (!d) return `电脑行动中玩家的城 ${id} 易手`;
    if (d.g < c.g || d.s < c.s || d.r < c.r) return `电脑调走了玩家城 ${id} 的兵银粮：${JSON.stringify(c)} → ${JSON.stringify(d)}`;
  }
  return null;
}

describe('B1-1c 权限', () => {
  it('B1-1c-1 五种身份 × 有无驻军：只有城主能献城、弃城、撤离', () => {
    // 逐格先走一遍（每种身份、每个组合，驻军为零与有驻军）
    for (const role of ROLES) for (const [player, host] of ROLE_PAIRS[role]) for (const garrison of [0, 3000]) {
      const p: CityParams = { role, player, host, attacker: attackerFor(player, host), cityIdx: 0, garrison, relief: role === 'bystander' ? 0 : 5000, hostArmy: 0, attackers: 8000, blockers: 0, wall: 50, grain: 50000, mix: 0, assault: 1, seed: 7 };
      expect(checkDecisions(p)).toBeNull();
    }
    forAll('B1-1c 处置城池', genCity, checkDecisions, { seed: 301 });
  }, TIMEOUT);

  it('B1-1c-2 月结入口：非城主交来的献城决定不生效', () => {
    forAll('B1-1c 月结献城', genCity, checkForgedMonth, { seed: 302, quick: 100 });
    // 扫描确实走到了守城抉择：城主与非城主都有
    expect(seen.owner).toBeGreaterThan(0);
    expect(seen.other).toBeGreaterThan(5);
  }, TIMEOUT);

  it('B1-1c-3 电脑不改玩家军队的号令、不动玩家城中的兵银粮', () => {
    forAll('B1-1c 电脑越权', genAi, checkAi, { seed: 303 });
  }, TIMEOUT);
});
