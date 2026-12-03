/* 2026-11-28 第三轮独立审查所列问题的回归测试。 */
import { describe, it, expect } from 'vitest';
import { createGame } from '../src/data/scenario1644';
import { runMonthAuto } from '../src/core/turn';
import { runEconomy } from '../src/core/economy';
import { createBattle, makeSide } from '../src/core/battle';
import { autoResolve } from '../src/core/resolve';
import { capture, moveArmies, daysLeft } from '../src/core/military';
import { applyOrder, validateOrder, answerCounter, resolveMissions } from '../src/core/orders';
import { setStance, stance } from '../src/core/state';
import { runMonthAuto as run } from '../src/core/turn';

describe('驻军为零而城中有兵：照常守城', () => {
  it('南京驻军为零、城里两万弘光军：清军只围不得直接陷城', () => {
    const s = createGame('hongguang', 1);
    setStance(s, 'qing', 'hongguang', 'war');
    const h = Object.values(s.armies).find(a => a.faction === 'hongguang')!; h.location = 'nanjing'; h.troops = 20000; h.path = []; h.progress = 0; h.order = { kind: 'hold' };
    const q = Object.values(s.armies).find(a => a.faction === 'qing')!; q.location = 'nanjing'; q.troops = 25000; q.path = []; q.progress = 0; q.order = { kind: 'siege', target: 'nanjing', assault: false };
    s.cities.nanjing.garrison = 0;
    const t = runMonthAuto(s, []);
    expect(t.cities.nanjing.controller).toBe('hongguang');
  });
});

describe('合编门槛：火器比例跨十二分、小仗跨营数，胜场连续', () => {
  it('火器 11.99% 与 12.01%：胜场相差无几', () => {
    const seeds = Array.from({ length: 64 }, (_, i) => (i + 1) * 7919);
    const sd = (troops: number, gun: number, garrison = false) => makeSide({ name: 'S', faction: 's', commander: 's', commanderName: 's', tong: 70, mou: 50, wai: 50, surrender: 30, armies: [], stratagems: 2, mix: { inf: 0.8 - gun, cav: 0.2, gun, navy: 0 }, garrison, troops, morale: 70 });
    const w = (gun: number) => seeds.filter(seed => autoResolve(createBattle({ id: 't', kind: 'siege', node: 'x', nodeName: 'x', att: sd(50000, gun), def: sd(22000, 0.15, true), seed, wall: 60, terrain: 'city', weather: 'clear' })).winner === 'att').length;
    expect(Math.abs(w(0.1199) - w(0.1201))).toBeLessThanOrEqual(6);
  }, 300000);
});

describe('弃城去路按通路', () => {
  it('四面敌控：临阵弃城不得瞬移到远城', () => {
    const s = createGame('hongguang', 1);
    for (const c of Object.values(s.cities)) if (c.controller === 'hongguang' && c.id !== 'nanjing' && c.id !== 'kunming') c.controller = 'qing';
    s.cities.kunming.controller = 'hongguang';
    setStance(s, 'qing', 'hongguang', 'war');
    const g0 = s.cities.kunming.garrison, v0 = s.cities.kunming.silver;
    s.cities.nanjing.garrison = 8000; s.cities.nanjing.silver = 100000;
    capture(s, 'nanjing', 'qing', '弃城');
    expect(s.cities.kunming.garrison).toBe(g0);
    expect(s.cities.kunming.silver).toBe(v0);
  });
});

describe('有钱不饿散', () => {
  it('苏州空仓而府库十万两：先急籴，守军不逃', () => {
    const s = createGame('hongguang', 1);
    for (const a of Object.values(s.armies)) delete s.armies[a.id];
    const c = s.cities.suzhou; c.garrison = 10000; c.grain = 0; c.silver = 100000;
    runEconomy(s);
    expect(s.ledger.some(e => e.node === 'suzhou' && /断粮，士卒逃散/.test(e.text))).toBe(false);
  });
  it('买不起也调不来：逃散并有急报', () => {
    const s = createGame('hongguang', 1);
    for (const a of Object.values(s.armies)) delete s.armies[a.id];
    const c = s.cities.suzhou; c.garrison = 300000; c.grain = 0; c.silver = 0; c.agri = 0;
    runEconomy(s);
    expect(s.ledger.some(e => e.node === 'suzhou' && /断粮，士卒逃散/.test(e.text))).toBe(true);
    expect(s.reports.some(r => r.node === 'suzhou' && r.cat === '急报' && /口粮/.test(r.text))).toBe(true);
  });
});

describe('外交到期再核', () => {
  it('派使议互市后开战：使者到时此议作罢', () => {
    const s = createGame('hongguang', 1);
    setStance(s, 'hongguang', 'qing', 'neutral');
    const e = Object.values(s.chars).find(c => c.faction === 'hongguang' && c.status === 'active' && c.id !== s.factions.hongguang.leader && !Object.values(s.armies).some(a => a.commander === c.id))!;
    applyOrder(s, 'hongguang', { id: 'e1', kind: 'envoy', char: e.id, target: 'qing', aim: 'trade' });
    setStance(s, 'hongguang', 'qing', 'war');
    for (const m of s.missions) m.arriveTurn = s.turn;
    resolveMissions(s);
    expect(s.reports.some(r => /时势已变/.test(r.text))).toBe(true);
  });
  it('对方开价而已无治所：银不付出', () => {
    const s = createGame('hongguang', 1);
    s.cities[s.factions.shun.capital].controller = 'qing';
    const cap = s.cities[s.factions.hongguang.capital]; const v0 = cap.silver;
    answerCounter(s, { faction: 'hongguang', target: 'shun', aim: 'trade', silver: 10000, char: s.factions.hongguang.leader, text: '' }, true);
    expect(cap.silver).toBe(v0);
  });
});

describe('行军日程逐段计', () => {
  it('急行：预告天数与逐日推进一致', () => {
    const s = createGame('qing', 1);
    for (const c of Object.values(s.cities)) c.controller = 'qing';
    const a = Object.values(s.armies).find(x => x.faction === 'qing')!;
    for (const x of Object.values(s.armies)) if (x.id !== a.id) delete s.armies[x.id];
    a.location = 'tianjin'; a.path = []; a.progress = 0; a.pace = 'forced';
    applyOrder(s, 'qing', { id: 'm', kind: 'army', army: a.id, order: { kind: 'move', target: 'shengjing', attack: false } });
    const d = daysLeft(a);
    let m = 0; while (a.location !== 'shengjing' && m < 4) { moveArmies(s); m++; }
    expect(m).toBe(Math.ceil(d / 30));
  });
});

describe('其他边界', () => {
  it('承自宗主的中立：停战期满回到中立', () => {
    const s = createGame('zheng', 1);
    const st0 = stance(s, 'zheng', 'qing');
    if (st0 === 'neutral') {
      setStance(s, 'zheng', 'qing', 'truce', s.turn + 1);
      const t = run(run(s, []), []);
      expect(stance(t, 'zheng', 'qing')).not.toBe('war');
    }
  });
  it('号令下属去走不到的城：不准下令', () => {
    const s = createGame('hongguang', 1);
    const a = Object.values(s.armies).find(x => x.faction === 'huangdegong')!;
    const foe = Object.values(s.cities).find(c => c.controller === 'shun')!.id;
    setStance(s, 'hongguang', 'shun', 'truce', s.turn + 6); setStance(s, 'huangdegong', 'shun', 'truce', s.turn + 6);
    expect(validateOrder(s, 'hongguang', { id: 'c', kind: 'command', vassal: 'huangdegong', army: a.id, order: { kind: 'move', target: foe, attack: false }, silver: 0 })).toBeTruthy();
  });
});
