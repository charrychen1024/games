/* B1-1g 易主有因：城池控制权只因陷城、献城、弃城、正式归附（及史事、分裂、覆亡）改变，且月报写明是哪一种。
 * 守方仍有能战的部队、攻方未破城时，不得判“陷城”。 */
import { describe, expect, it } from 'vitest';
import { cityDefenders } from '../../src/core/military';
import { autoResolve } from '../../src/core/resolve';
import { runMonthAuto, type Interrupt, type Answer } from '../../src/core/turn';
import { applyEvacuate } from '../../src/core/evacuate';
import type { GameState } from '../../src/core/types';
import { forAll, TIMEOUT, pick } from './run';
import { buildCity, genCity, type CityParams, baseState, PLAYABLE } from './gen';
import { makeRng } from '../../src/core/rng';

const HOWS = ['陷城', '献城', '归附', '弃城', '反正'];

/** 一个月前后对照：每座易主之城都要有缘由与月报；“陷城”须有破城之战，或城中确已无兵 */
export function captureWhy(before: GameState, after: GameState): string | null {
  const t = before.turn;
  for (const c of Object.values(after.cities)) {
    const c0 = before.cities[c.id];
    if (!c0 || c0.controller === c.controller) continue;
    const id = c.id;
    const rep = after.reports.filter(r => r.turn === t && (r.node === id || (r.text.includes(nameOf(after, id)) && (r.cat === '易主' || r.cat === '急报' || r.cat === '史事' || r.cat === '线索'))));
    // 整家之变（覆亡星散、投靠、分裂）：月报讲的是整家，不逐城列
    const whole = after.reports.some(r => r.turn === t && (r.text.includes(after.factions[c0.controller]?.name ?? '#') || r.text.includes(after.factions[c.controller]?.name ?? '#')) && /星散|投靠|并入|分|自立|继承|归附/.test(r.text));
    if (!rep.length && !whole) return `${id} 由 ${c0.controller} 改归 ${c.controller}，月报没有说明`;
    const how = String(after.flags['lost_how_' + id] ?? '');
    if (after.flags['lost_' + id] !== t) continue;   // 非 capture 之变（史事、分裂）：只要求有月报
    if (!HOWS.includes(how)) return `${id} 易主方式“${how}”不在陷城、献城、归附、弃城之列`;
    if (how !== '陷城') continue;
    const breach = after.battles.some(b => b.turn === t && b.node === id && b.kind === 'siege' && b.winner === 'attacker');
    if (breach) continue;
    const g0 = c0.garrison, d0 = cityDefenders(before, id).reduce((n, a) => n + a.troops, 0);
    if (g0 + d0 <= 0) continue;
    // 野战中城中之军败走，城里又无驻军：敌至即入，合乎“城中无兵”
    const side = new Set([c0.controller, ...cityDefenders(before, id).map(a => a.faction)]);
    const lost = (fs: string[]) => fs.some(f => side.has(f));
    const routed = after.battles.some(b => b.turn === t && b.node === id && b.kind !== 'siege' && !b.draw
      && ((b.winner === 'attacker' && lost(b.defendingFactions ?? [b.defender])) || (b.winner === 'defender' && lost(b.attackingFactions ?? [b.attacker]))));
    // 月末城中已无原守方之军（打光遣散或退走）
    const left = Object.values(after.armies).some(a => a.location === id && a.progress === 0 && a.troops > 0 && side.has(a.faction));
    if (g0 <= 0 && (routed || !left)) continue;
    return `${id} 未经破城而判陷城：月初驻军 ${g0}、城中之军 ${d0}，本月此地战事：${after.battles.filter(b => b.turn === t && b.node === id).map(b => `${b.kind}/${b.winner}${b.draw ? '/平' : ''}`).join('、') || '无'}`;
  }
  return null;
}
const nameOf = (s: GameState, id: string) => { void s; return NODE_NAME(id); };
import { NODE } from '../../src/data/geography';
const NODE_NAME = (id: string) => NODE[id]?.name ?? id;

/** 玩家在城中亲自指挥时，野战可以打成守住阵地或日暮相持 */
const playerHolds = (node: string) => (it: Interrupt): Answer | undefined => {
  if (it.type !== 'battle' || it.battle.kind === 'siege' || it.battle.node !== node) return undefined;
  const r = autoResolve(it.battle);
  return { type: 'battle', manual: true, result: { ...r, over: true, winner: 'def', outcome: 'held', verdict: pick(makeRng(it.battle.seed), ['小胜', '相持'] as const) } };
};

function checkSiegeMonth(p: CityParams): string | null {
  const built = buildCity(p);
  if (!built) return null;
  const { s, node } = built;
  return captureWhy(s, runMonthAuto(s, [])) ?? captureWhy(s, runMonthAuto(s, [], playerHolds(node)));
}

interface WorldParams { [k: string]: unknown; player: string; months: number }
function checkWorldMonth(p: WorldParams): string | null {
  const s = baseState(p.player, p.months);
  return captureWhy(s, runMonthAuto(s, []));
}

describe('B1-1g 易主有因', () => {
  it('B1-1g-1 原例：野战小胜后零驻军的城不判陷落', () => {
    for (const garrison of [0, 1]) for (const verdict of ['小胜', '相持'] as const) {
      const p: CityParams = { role: 'owner', player: 'hongguang', host: 'hongguang', attacker: 'qing', cityIdx: 0, garrison, relief: 20000, hostArmy: 0, attackers: 30000, blockers: 0, wall: 60, grain: 80000, mix: 1, assault: 0, seed: 11 };
      const { s, node } = buildCity(p)!;
      const out = runMonthAuto(s, [], it => it.type === 'battle' && it.battle.kind !== 'siege' ? { type: 'battle', manual: true, result: { ...autoResolve(it.battle), over: true, winner: 'def', outcome: 'held', verdict } } : undefined);
      expect(out.cities[node].controller).toBe('hongguang');
      expect(captureWhy(s, out)).toBeNull();
    }
  });

  it('B1-1g-4 反例：电脑撤离（突围）后敌军入空城，记作弃城而非陷城', () => {
    const s = baseState('hongguang', 6);
    // 显式令守方撤离：原先靠电脑自行选择撤离，AI 远征半径与算力修正后它改为出击，
    // 该反例便不再走撤离这条路（2026-12-05）。此处直接布置撤离，仍验「空城易主记作弃城」。
    const holder = s.cities.kaifeng.controller;
    applyEvacuate(s, holder, { id: 'ev-kaifeng', node: 'kaifeng', to: 'luoyang' });
    const out = runMonthAuto(s, []);
    expect(out.cities.kaifeng.controller).toBe('qing');
    expect(out.flags.lost_how_kaifeng).toBe('弃城');
    expect(out.reports.some(r => r.cat === '易主' && r.text.includes('开封') && r.text.includes('守军覆没'))).toBe(false);
    expect(captureWhy(s, out)).toBeNull();
  });

  it('B1-1g-5 反例：城中之军野战打光，不留零人之军守城', () => {
    const p: CityParams = { role: 'overlord', player: 'hongguang', host: 'mingprov', attacker: 'qing', cityIdx: 0, garrison: 0, relief: 3, hostArmy: 0, attackers: 2280, blockers: 43695, wall: 3, grain: 4433, mix: 4, assault: 1, seed: 487632 };
    expect(checkSiegeMonth(p)).toBeNull();
    const { s, node } = buildCity(p)!;
    const out = runMonthAuto(s, [], playerHolds(node));
    expect(Object.values(out.armies).filter(a => a.troops <= 0).map(a => a.id)).toEqual([]);
  });

  it('B1-1g-6 反例（深度档）：史事中举城反正，易主缘由记为反正', () => {
    expect(checkWorldMonth({ player: 'hongguang', months: 57 })).toBeNull();
  }, TIMEOUT);

  it('B1-1g-2 围城局面：易主须有缘由，陷城须破城或城中无兵', () => {
    forAll('B1-1g 围城易主', genCity, checkSiegeMonth, { seed: 701, quick: 70 });
  }, TIMEOUT);

  it('B1-1g-3 五家实际开局推进一月：易主均有月报与缘由', () => {
    // 五家逐月：快速档到第 13 月，深度档到第 60 月
    forAll('B1-1g 开局易主', (_rng, i): WorldParams => ({ player: PLAYABLE[i % 5], months: Math.floor(i / 5) }), checkWorldMonth, { seed: 702, quick: 40, deep: 300, shrink: () => [] });
  }, TIMEOUT);
});
