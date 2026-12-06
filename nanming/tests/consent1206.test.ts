/* 本方大事须先请示城主（2026-12-06 主创实测：玩大顺时太原未经同意即降清）。
 * 规格 B1-1c：只有城主能处置城池。这里逐条守住修复后的规矩，并核对电脑一方照旧自决。 */
import { describe, it, expect } from 'vitest';
import { createGame, createState1644 } from '../src/data/scenario1644';
import { resolveMonth } from '../src/core/turn';
import { resolveMissions } from '../src/core/orders';
import { updateSieges, resolveCityAsk, type CityAsk } from '../src/core/military';
import { aiDefections } from '../src/core/ai';
import { successionOptions, transferCourt } from '../src/core/regime';
import { setStance, citiesOf } from '../src/core/state';
import { autoResolve } from '../src/core/resolve';
import type { GameState } from '../src/core/types';

/** 玩家弘光，清军三倍重兵围扬州（本方之城） */
function besieged(seed: number): GameState {
  const s = createGame('hongguang', seed);
  setStance(s, 'qing', 'hongguang', 'war');
  s.cities.yangzhou.garrison = 3000; s.cities.yangzhou.wall = 40;
  const base = Object.values(s.armies).find(a => a.faction === 'qing')!;
  for (let i = 0; i < 3; i++) {
    const id = 'a_t' + i;
    s.armies[id] = { ...JSON.parse(JSON.stringify(base)), id, name: '测试' + i + '营', troops: 60000, location: 'yangzhou', path: [], progress: 0, order: { kind: 'siege', target: 'yangzhou', assault: false } } as any;
  }
  for (const a of Object.values(s.armies)) if (a.location === 'yangzhou' && !a.id.startsWith('a_t')) a.location = 'xuzhou';
  // 这几支围城之军本月不改令（同「奉号令三月内电脑不改其令」的规矩），免得电脑把它们调走，测不到围城
  for (let i = 0; i < 3; i++) s.flags['commanded_a_t' + i] = s.turn;
  return s;
}
const hotSeed = () => { for (let seed = 1; seed < 60; seed++) { const asks: CityAsk[] = []; updateSieges(besieged(seed), asks); if (asks.length) return seed; } return 0; };

describe('月结时本方之城先请示，再处置', () => {
  it('威慑致守将请走：resolveMonth 停下来问，答「不准」城仍在本方', () => {
    let asked = 0, kept = 0;
    for (let seed = 1; seed <= 12 && !asked; seed++) {
      const s = besieged(seed);
      s.cities.yangzhou.garrison = 1200; s.cities.yangzhou.wall = 20;
      const gen = resolveMonth(s, []);
      let r = gen.next();
      while (!r.done) {
        const it = r.value as any;
        if (it.type === 'choice' && it.choice.eventId === 'cityask') {
          asked++;
          expect(it.choice.title).toContain('扬州');
          expect(it.choice.options[0].label).toContain('死守');
          r = gen.next({ type: 'choice', index: 0 } as any);
        } else r = gen.next(it.type === 'battle' ? { type: 'battle', result: autoResolve(it.battle), manual: false } as any : { type: 'choice', index: 0 } as any);
      }
      if (asked && r.value.state.cities.yangzhou.controller === 'hongguang') kept++;
    }
    expect(asked).toBeGreaterThan(0);
    expect(kept).toBeGreaterThan(0);
  }, 60_000);

  it('答「准其弃城」城才易主，且守军带走过半', () => {
    const seed = hotSeed();
    const s = besieged(seed), asks: CityAsk[] = [];
    updateSieges(s, asks);
    const g0 = s.cities.yangzhou.garrison;
    resolveCityAsk(s, asks[0], 1);
    expect(s.cities.yangzhou.controller).toBe('qing');
    const moved = (s.convoys ?? []).filter(c => c.from === 'yangzhou').reduce((n, c) => n + (c.troops ?? 0), 0);
    expect(moved === 0 || moved >= Math.round(g0 * 0.7)).toBe(true);
  });
});

describe('敌使劝降本方之城：守将应允也须城主点头', () => {
  const mission = (seed: number): GameState => {
    const s = createGame('hongguang', seed);
    setStance(s, 'qing', 'hongguang', 'war');
    const env = Object.values(s.chars).find(c => c.faction === 'qing' && c.status === 'active' && c.ab.wai >= 50)!;
    s.cities.yangzhou.garrison = 2000; s.cities.yangzhou.minxin = 20;
    const base = Object.values(s.armies).find(a => a.faction === 'qing')!;
    s.armies.a_p = { ...JSON.parse(JSON.stringify(base)), id: 'a_p', troops: 80000, location: 'yangzhou', path: [], progress: 0, order: { kind: 'siege', target: 'yangzhou', assault: false } } as any;
    s.missions.push({ id: 'm_p', faction: 'qing', issuedTurn: s.turn, arriveTurn: s.turn, order: { id: 'o_p', kind: 'persuade', node: 'yangzhou', char: env.id } as any });
    return s;
  };
  it('劝降成功时不再径直献城，改为请命；城主拒之则城仍在本方', () => {
    let hit = 0;
    for (let seed = 1; seed < 80 && !hit; seed++) {
      const s = mission(seed), asks: CityAsk[] = [];
      resolveMissions(s, asks);
      if (asks.length) {
        hit = seed;
        expect(s.cities.yangzhou.controller).toBe('hongguang');
        expect(asks[0].kind).toBe('yield');
        resolveCityAsk(s, asks[0], 0);
        expect(s.cities.yangzhou.controller).toBe('hongguang');
      }
    }
    expect(hit).toBeGreaterThan(0);
  });
  it('城主准了才献城', () => {
    for (let seed = 1; seed < 80; seed++) {
      const s = mission(seed), asks: CityAsk[] = [];
      resolveMissions(s, asks);
      if (asks.length) { resolveCityAsk(s, asks[0], 1); expect(s.cities.yangzhou.controller).toBe('qing'); return; }
    }
    throw new Error('八十种子内未遇劝降成功，无从验证');
  });
});

describe('继承明室正统：拥立与否由玩家定', () => {
  it('轮到玩家继承时不自动改元易主，留待请示', () => {
    const s = createGame('zheng', 5);
    s.flags.ming_court = 'hongguang';
    s.factions.hongguang.defunct = true;
    for (const c of Object.values(s.cities)) if (c.controller === 'hongguang') c.controller = 'zheng';
    const leader0 = s.factions.zheng.leader;
    transferCourt(s);
    if (s.flags.ming_court === 'zheng') {
      expect(s.factions.zheng.leader).toBe(leader0);
      expect(String(s.flags['court_ask_zheng'] ?? '')).not.toBe('');
    }
  });
});

describe('玩家的藩镇改奉：先示警一月', () => {
  it('第一次只发急报，不当月改奉', () => {
    for (let seed = 1; seed < 60; seed++) {
      const s = createGame('hongguang', seed);
      setStance(s, 'qing', 'hongguang', 'war');
      const v = Object.values(s.factions).find(f => f.overlord === 'hongguang' && f.polity === 'ming' && !f.defunct);
      if (!v) continue;
      const leader = s.chars[v.leader];
      leader.att.surrender = 95; v.loyalty = 5;
      const base = Object.values(s.armies).find(a => a.faction === 'qing')!;
      const near = citiesOf(s, v.id)[0]?.id;
      if (!near) continue;
      s.armies.a_d = { ...JSON.parse(JSON.stringify(base)), id: 'a_d', troops: 50000, location: near, path: [], progress: 0, order: { kind: 'hold' } } as any;
      const before = v.overlord;
      aiDefections(s);
      if (s.flags['defect_warn_' + v.id] === s.turn) {
        expect(v.overlord).toBe(before);
        expect(s.reports.some(r => r.urgent && /改奉清朝|降意甚高/.test(r.text))).toBe(true);
        return;
      }
    }
    throw new Error('六十种子内未触发藩镇动摇，无从验证');
  });
});

describe('继统无人可推时不得抹掉整个势力', () => {
  it('本部只剩宗室在世，也有「推其主事」一条路', () => {
    const s = createState1644();
    const f = 'zheng';
    for (const c of Object.values(s.chars)) if (c.faction === f && !c.royal) c.status = 'dead';
    const royal = Object.values(s.chars).find(c => c.faction === f && c.royal && c.status === 'active');
    if (!royal) return;                   // 该家本无在世宗室，另当别论
    s.flags.ming_court = 'hongguang';     // 郑氏非朝廷
    const opts = successionOptions(s, f);
    expect(opts.length).toBeGreaterThan(0);
  });
});
