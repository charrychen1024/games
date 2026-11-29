import { describe, expect, it } from 'vitest';
import { createGame } from '../src/data/scenario1644';
import { yangzhouSiegeState } from '../src/data/presets';
import { buildSiegeBattle, applyBattle, defendingTroops, siegeAwe, siegeRatioText } from '../src/core/military';
import { persuadeChance } from '../src/core/orders';
import { createSiege, defDecision, momentS, toBattleResult } from '../src/core/siege';
import { setStance } from '../src/core/state';
import { monthSummary } from '../src/core/summary';
import { playerSideOf, runMonthAuto } from '../src/core/turn';

function nanjing(player: string, garrison: number, relief = 20000) {
  const s = createGame(player, 17);
  const a = s.armies.a_duoduo, z = s.armies.a_zhk;
  s.armies = { [a.id]: a, [z.id]: z };
  for (const army of [a, z]) {
    army.location = 'nanjing';
    army.path = [];
    army.progress = 0;
    army.order = { kind: 'hold' };
  }
  a.troops = 1000;
  a.order = { kind: 'siege', target: 'nanjing', assault: true };
  z.troops = relief;
  s.cities.nanjing.garrison = garrison;
  setStance(s, 'qing', 'hongguang', 'war');
  setStance(s, 'qing', 'zheng', 'war');
  s.sieges.nanjing = { node: 'nanjing', attacker: 'qing', armies: [a.id], startTurn: s.turn, months: 1 };
  return s;
}

describe('城主、援军和旁观者的守城权限', () => {
  it('月中守城界面取得已执行本月命令的局势，月初存档保持原样', () => {
    const s = yangzhouSiegeState(1);
    s.cities.yangzhou.policy = 'balanced';
    let sawSiege = false;
    runMonthAuto(s, [{ id: 'fort', kind: 'policy', node: 'yangzhou', policy: 'fortify' }], interrupt => {
      if (interrupt.type === 'battle' && interrupt.battle.kind === 'siege' && interrupt.battle.node === 'yangzhou') {
        expect(interrupt.state.cities.yangzhou.policy).toBe('fortify');
        expect(s.cities.yangzhou.policy).toBe('balanced');
        sawSiege = true;
      }
      return undefined;
    });
    expect(sawSiege).toBe(true);
  });

  it.each([0, 1, 5000])('南京固定驻军 %i 人，只有城主能主动交城', garrison => {
    for (const player of ['hongguang', 'zheng', 'xi']) {
      const s = nanjing(player, garrison);
      const b = buildSiegeBattle(s, 'nanjing')!;
      expect(b.def.commander).toBe(s.cities.nanjing.governor);
      expect(playerSideOf(s, b)).toBe(player === 'xi' ? null : 'def');
      for (const choice of ['surrender', 'abandon'] as const) {
        const sim = createSiege(b);
        defDecision(sim, choice);
        expect(sim.over?.outcome).toBe(player === 'hongguang' ? choice : undefined);
      }
      const sim = createSiege(b);
      defDecision(sim, 'surrender');
      applyBattle(s, toBattleResult(b, sim), true);
      expect(s.cities.nanjing.controller).toBe(player === 'hongguang' ? 'qing' : 'hongguang');
      expect(s.battles.length).toBe(player === 'hongguang' ? 1 : 0);
    }
  });

  it('城内军心动摇时，援军的战机也不能令全城出降', () => {
    const s = nanjing('zheng', 100);
    const sim = createSiege(buildSiegeBattle(s, 'nanjing')!);
    sim.t = 5;
    sim.resolve.def = 24;
    const moment = momentS(sim, 'def')!;
    expect(moment.options.length).toBeGreaterThan(0);
    expect(moment.options.some(o => o.dispose)).toBe(false);
  });

  it('威慑和遣使共用实际守城人数，排除出城和行军中的援军', () => {
    const s = nanjing('zheng', 0);
    const check = () => persuadeChance(s, 'qing', 'hongchengchou', 'nanjing').factors.some(x => x.includes('我军压境'));
    expect(siegeRatioText(siegeAwe(s, 'nanjing').ratio)).toBe('1 比 20');
    expect(check()).toBe(false);
    s.armies.a_zhk.sortie = true;
    expect(defendingTroops(s, 'nanjing')).toBe(0);
    expect(check()).toBe(true);
    s.armies.a_zhk.sortie = false;
    s.armies.a_zhk.progress = 1;
    expect(buildSiegeBattle(s, 'nanjing')).toBeNull();
    expect(defendingTroops(s, 'nanjing')).toBe(0);
  });

  it('城主退守街巷时，亲自指挥的援军保留原令', () => {
    const s = nanjing('zheng', 9000);
    const sim = createSiege(buildSiegeBattle(s, 'nanjing')!);
    sim.t = 10;
    sim.gate.hp = 0;
    const m = momentS(sim, 'def', u => !u.army)!;
    m.options.find(o => o.label === '退守街巷')!.apply(sim);
    const walls = sim.units.filter(u => u.side === 'def' && u.state === 'wall');
    expect(walls.some(u => u.army && u.order.t === 'man')).toBe(true);
    expect(walls.some(u => !u.army && u.order.t === 'reserve')).toBe(true);
  });

  it('不足五名守军也按实数部署，援军损失只扣本部，郑氏能看到自己的助守战绩', () => {
    for (let g = 0; g <= 5; g++) {
      const s = nanjing('zheng', g, 4);
      const before = structuredClone(s), b = buildSiegeBattle(s, 'nanjing')!;
      const sim = createSiege(b);
      const us = sim.units.filter(u => u.side === 'def');
      expect(us.every(u => Number.isInteger(u.troops) && u.troops > 0)).toBe(true);
      expect(us.reduce((n, u) => n + u.troops, 0)).toBe(g + 4);
      const zheng = us.filter(u => u.army === 'a_zhk');
      expect(zheng.reduce((n, u) => n + u.troops, 0)).toBe(4);
      for (const u of zheng) u.troops *= 0.5;
      sim.over = { t: 10, winner: 'def', outcome: 'repulsed' };
      applyBattle(s, toBattleResult(b, sim), false);
      expect(s.armies.a_zhk.troops).toBe(2);
      expect(s.cities.nanjing.garrison).toBe(g);
      expect(monthSummary(before, s).battlesWon).toBe(1);
    }
  });
});
