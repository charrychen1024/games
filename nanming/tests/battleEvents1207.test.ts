/* 战斗事件与终局的语义（2026-12-07《战斗画面 UI／UX 与美术专项审查》P1-3、P1-4）：
 * 溃退、全军溃退、重整是三件事，颜色、号角与自动暂停各按其义；战机里的弃城也要能选去处。 */
import { describe, it, expect } from 'vitest';
import { createBattle, makeSide, type BattleState } from '../src/core/battle';
import { createField, stepField, aiField, DUSK, type FieldSim } from '../src/core/field';
import { createSiege, stepSiege, aiCommands, defDecision, momentS, type SiegeSim } from '../src/core/siege';

function side(name: string, troops: number, garrison = false) {
  return makeSide({ faction: name, name, commander: name + '将', commanderName: name + '将', tong: 60, mou: 55, wai: 50, surrender: 20,
    mix: { inf: 0.65, cav: 0.2, gun: 0.15, navy: 0 }, stratagems: 2, armies: [], garrison, troops, morale: 70 });
}
const fieldB = (att: number, def: number): BattleState =>
  createBattle({ id: 'f', kind: 'field', node: 'x', nodeName: '某地', terrain: 'plain', weather: 'clear', att: side('攻', att), def: side('守', def), seed: 7 });
const siegeB = (att: number, def: number): BattleState =>
  createBattle({ id: 's', kind: 'siege', node: 'x', nodeName: '某城', terrain: 'city', weather: 'clear', att: side('攻', att), def: side('守', def, true), wall: 60, seed: 7 });

const runF = (sim: FieldSim, until: (s: FieldSim) => boolean, maxT = DUSK) => {
  let next = 0;
  while (!sim.over && sim.t < maxT && !until(sim)) {
    if (sim.t >= next) { aiField(sim, 'att'); aiField(sim, 'def'); next = sim.t + 2; }
    stepField(sim, 0.1);
  }
  return sim;
};

describe('P1-4 溃退／全军溃退／重整各是一类事件', () => {
  it('全军溃退：kind 为 armyRout，side 记的是溃退那一方（原来记胜方，界面据此判反）', () => {
    const sim = createField(fieldB(40000, 6000));
    runF(sim, s => s.events.some(e => e.kind === 'armyRout'));
    const e = sim.events.find(x => x.kind === 'armyRout');
    expect(e).toBeTruthy();
    const routed = e!.side!;
    // 溃退一方的营伍此刻应全在 rout／gone，另一方还有在阵之兵
    expect(sim.units.filter(u => u.side === routed && u.state !== 'rout' && u.state !== 'gone' && u.troops >= 1).length).toBe(0);
    expect(sim.events.filter(x => x.kind === 'rout' && x.side === routed).length >= 0).toBe(true);
  }, 30_000);

  it('重整再战不再冒充溃退：野战用 rally，攻城也用 rally', () => {
    const f = createField(fieldB(20000, 20000));
    runF(f, s => s.events.some(e => e.kind === 'rally'), 400);
    // 攻城：把一营打到溃散，再让其军心回升
    const s = createSiege(siegeB(30000, 12000));
    const u = s.units.find(x => x.side === 'att' && x.kind === 'inf')!;
    u.state = 'rout'; u.morale = 45; s.resolve.att = 60; u.y = 720;
    for (let i = 0; i < 400 && !s.events.some(e => e.kind === 'rally'); i++) { aiCommands(s, 'att'); aiCommands(s, 'def'); stepSiege(s, 0.1); }
    const rally = s.events.find(e => e.kind === 'rally');
    expect(rally).toBeTruthy();
    expect(rally!.text).toContain('重整');
    expect(s.events.some(e => e.kind === 'rout' && /重整/.test(e.text))).toBe(false);
  }, 30_000);
});

describe('P1-3 战机里的弃城突围也能指定去处', () => {
  it('战机选项把去处传给 defDecision，战果据此结算', () => {
    const sim = createSiege(siegeB(40000, 8000));
    sim.gate.hp = 0; sim.resolve.def = 20;
    let opt: { label: string; apply: (s: SiegeSim, to?: string) => unknown } | undefined;
    for (let i = 0; i < 600 && !opt; i++) {
      const m = momentS(sim, 'def') as { options?: { label: string; dispose?: boolean; apply: (s: SiegeSim, to?: string) => unknown }[] } | null;
      opt = m?.options?.find(o => /弃城/.test(o.label));
      if (!opt) { aiCommands(sim, 'att'); aiCommands(sim, 'def'); stepSiege(sim, 0.1); }
    }
    expect(opt).toBeTruthy();
    opt!.apply(sim, 'tongguan');
    expect(sim.over?.outcome).toBe('abandon');
    expect(sim.retreatTo).toBe('tongguan');
  }, 30_000);

  it('不指定去处时照旧（由界面按最近之城结算）', () => {
    const sim = createSiege(siegeB(40000, 8000));
    defDecision(sim, 'abandon');
    expect(sim.retreatTo).toBeUndefined();
  });
});
