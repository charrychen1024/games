/* 2026-11-28 半小时后独立复审所列问题的回归测试。 */
import { describe, it, expect } from 'vitest';
import { createGame } from '../src/data/scenario1644';
import { buildSiegeBattle, siegeAwe } from '../src/core/military';
import { createBattle, makeSide } from '../src/core/battle';
import { autoResolve } from '../src/core/resolve';
import { arriveConvoys } from '../src/core/economy';
import { applyOffer, proposalsFor } from '../src/core/diplomacy';
import { passOn } from '../src/core/orders';
import { armyRoute } from '../src/core/route';
import { setStance } from '../src/core/state';
import type { GameState } from '../src/core/types';

function nanjingWithZheng(): GameState {
  const s = createGame('zheng', 1);
  setStance(s, 'qing', 'hongguang', 'war'); setStance(s, 'qing', 'zheng', 'war');
  const z = Object.values(s.armies).find(a => a.faction === 'zheng')!; z.location = 'nanjing'; z.troops = 20000; z.path = []; z.progress = 0; z.order = { kind: 'hold' };
  for (const a of Object.values(s.armies)) if (a.faction === 'hongguang' && a.location === 'nanjing') a.location = 'taiping';
  const q = Object.values(s.armies).find(a => a.faction === 'qing')!; q.location = 'nanjing'; q.troops = 1000; q.path = []; q.progress = 0; q.order = { kind: 'siege', target: 'nanjing', assault: true };
  s.sieges.nanjing = { node: 'nanjing', attacker: 'qing', armies: [q.id], startTurn: s.turn, months: 1 };
  return s;
}

describe('援军不替城主作主', () => {
  it('郑氏援军守南京：守城之主为弘光一方（城主主官），援军不作主', () => {
    const s = nanjingWithZheng(); s.cities.nanjing.garrison = 0;
    const b = buildSiegeBattle(s, 'nanjing')!;
    expect(b.def.faction).toBe('hongguang');
    const gov = s.cities.nanjing.governor;
    if (gov && s.chars[gov]?.faction === 'hongguang') expect(b.def.commander).toBe(gov);
  });
  it('部将代选守城战机，不替城主弃城、出降', async () => {
    const { autoPickS } = await import('../src/core/siege');
    expect(autoPickS([{ odds: 0.3 }, { odds: 1, dispose: true }])).toBe(0);
  });
});

describe('威慑计入城中之军', () => {
  it('一千围军对城中两万野战军：威慑比按 1 比 20 计', () => {
    const s = nanjingWithZheng(); s.cities.nanjing.garrison = 0;
    expect(siegeAwe(s, 'nanjing').ratio).toBeLessThan(0.1);
  });
});

describe('小仗不因多一人成营而翻盘', () => {
  it('333/334 人攻 133：胜场相差无几', () => {
    const seeds = Array.from({ length: 64 }, (_, i) => (i + 1) * 7919);
    const mix = { inf: .65, cav: .2, gun: .15, navy: 0 };
    const sd = (t: number, g = false) => makeSide({ name: 'S', faction: 's', commander: 's', commanderName: 's', tong: 60, mou: 55, wai: 50, surrender: 30, armies: [], stratagems: 2, mix, garrison: g, troops: t, morale: 70 });
    const w = (a: number, d: number) => seeds.filter(seed => autoResolve(createBattle({ id: 't', kind: 'siege', node: 'x', nodeName: 'x', att: sd(a), def: sd(d, true), seed, wall: 10, terrain: 'city', weather: 'clear' })).winner === 'att').length;
    expect(Math.abs(w(333, 133) - w(334, 133))).toBeLessThanOrEqual(6);
    expect(Math.abs(w(499, 200) - w(500, 200))).toBeLessThanOrEqual(6);
  }, 300000);
});

describe('借道单向', () => {
  it('弘光许大顺借道：大顺可过，弘光不因此得入大顺之城', () => {
    const s = createGame('hongguang', 1);
    setStance(s, 'hongguang', 'shun', 'truce', s.turn + 12);
    applyOffer(s, { kind: 'passage_ask', from: 'shun', silver: 0, city: 'nanjing', title: 't', text: '', options: [] }, 0);
    expect(passOn(s, 'hongguang', 'shun')).toBe(true);
    expect(passOn(s, 'shun', 'hongguang')).toBe(false);
    expect(armyRoute(s, 'hongguang', 'nanjing', s.factions.shun.capital, false)).toBeNull();
  });
});

describe('在途车队前路被断', () => {
  it('出发后沿途尽失：不再全额到账，转投或散失并有急报', () => {
    const s = createGame('hongguang', 1);
    s.convoys = [{ id: 'cv', faction: 'hongguang', from: 'nanjing', to: 'wuchang', grain: 0, silver: 10000, sent: s.turn, arrive: s.turn + 3, days: 100, path: ['taiping', 'wuhu', 'chizhou', 'anqing', 'jiujiang', 'huangzhou', 'wuchang'] }];
    for (const id of ['chizhou', 'anqing', 'jiujiang', 'huangzhou']) s.cities[id].controller = 'qing';
    setStance(s, 'qing', 'hongguang', 'war');
    const v0 = s.cities.wuchang.silver;
    for (let k = 0; k < 4; k++) { arriveConvoys(s); s.turn++; }
    expect(s.cities.wuchang.silver).toBe(v0);
    expect(s.reports.some(r => /前路/.test(r.text))).toBe(true);
  });
});

describe('献礼收款边界', () => {
  it('对方无府库：不来献礼', () => {
    const s = createGame('hongguang', 1); s.flags.dip_force = 1;
    for (const f of Object.values(s.factions)) if (f.id !== 'hongguang') { const c = s.cities[f.capital]; if (c) c.controller = 'local'; }
    expect(proposalsFor(s, true).some(o => o.kind === 'gift_in')).toBe(false);
  });
});
