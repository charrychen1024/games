import { describe, expect, it } from 'vitest';
import { createGame } from '../src/data/scenario1644';
import { cityForecast, yearOutlook, arriveConvoys, runEconomy, marketCap } from '../src/core/economy';
import { applyOrder } from '../src/core/orders';
import { setStance } from '../src/core/state';
import { supplyRoute } from '../src/core/route';

function granary(grain: number) {
  const s = createGame('hongguang', 1), c = s.cities.suzhou;
  s.armies = {};
  Object.assign(c, { grain, silver: 100000, garrison: 10000, pop: 40, agri: 0, commerce: 80, trade: 0, minxin: 60 });
  return { s, c };
}

describe('同一套规则预估并发放钱粮', () => {
  it('急籴和月底市籴分别报价，共用额度，逐笔吻合且预估不修改存档', () => {
    const { s, c } = granary(0), original = structuredClone(s);
    const f = cityForecast(s, c);
    expect(f.emergency).toEqual({ grain: 4000, silver: -7268 });
    expect(f.market).toEqual({ grain: 8000, silver: -13904 });
    expect(yearOutlook(s, c, 1).shortGrain).toBeNull();
    expect(s).toEqual(original);
    runEconomy(s);
    expect(c.grain).toBe(f.grain.total);
    expect(c.silver).toBe(original.cities.suzhou.silver + f.silver.total);
  });

  it('市面额度用尽与围城短发分别告知真实原因和缺额', () => {
    const { s, c } = granary(0);
    c.tradeTurn = s.turn; c.tradeN = marketCap(s, c);
    runEconomy(s);
    expect(s.reports.some(r => r.node === c.id && /实发 0 石，缺 4000 石.*市面/.test(r.text))).toBe(true);
    const g = granary(5993);
    g.s.sieges.suzhou = { node: 'suzhou', attacker: 'qing', armies: [], months: 1, startTurn: 0 };
    expect(cityForecast(g.s, g.c).grain.unmet).toBe(7);
    runEconomy(g.s);
    expect(g.s.reports.some(r => /应发 6000 石，实发 5993 石，缺 7 石。城被围/.test(r.text))).toBe(true);
  });

  it('库存恰够修城时可开工，少一两的旧欠军按整支军队应领月饷折算', () => {
    const { s, c } = granary(0);
    Object.assign(c, { silver: 3600, commerce: 0, garrison: 0, policy: 'fortify', wall: 70 });
    runEconomy(s);
    expect(c.wall).toBe(73); expect(c.silver).toBe(0);
    const z = createGame('zheng', 1), a = z.armies.a_zhk;
    z.armies = { [a.id]: a };
    for (const x of Object.values(z.cities)) Object.assign(x, { silver: 0, grain: 0, garrison: 0, pop: 0, trade: 0, policy: 'balanced' });
    Object.assign(z.cities.dengzhou, { silver: 7466, grain: 100000 });
    setStance(z, a.faction, z.cities.dengzhou.controller, 'war');
    Object.assign(a, { location: 'dengzhou', supply: 'dengzhou', forage: 'plunder', unpaid: 3, arrears: 16800 });
    runEconomy(z);
    expect(a.troops).toBe(8000); expect(a.unpaid).toBe(3); expect(a.arrears).toBe(16801);
  });
});

describe('郑氏转运按实际走过的路核对', () => {
  function start() {
    const s = createGame('zheng', 1), from = 'xiamen', to = 'yongchang';
    const leg = supplyRoute(s, s.player, from, to);
    expect(leg.days).toBe(111);
    applyOrder(s, s.player, { kind: 'transfer', from, to, silver: 1000, grain: 0, id: 'receipt' });
    return { s, from, to, leg };
  }

  it('已通过的城封锁仍运到；到期预估与结算一致，旧存档同程可读', () => {
    const { s, to, leg } = start();
    arriveConvoys(s);
    expect(s.convoys![0].path).not.toContain(leg.path[0]);
    const passed = s.convoys![0].cursor!;
    expect(passed.progress).toBeGreaterThan(0);
    s.sieges[passed.node] = { node: passed.node, attacker: 'qing', armies: [], months: 1, startTurn: s.turn };
    s.cities[leg.path[0]].controller = 'qing';
    setStance(s, s.player, 'qing', 'war');
    for (let k = 1; k < 3; k++) { s.turn++; arriveConvoys(s); }
    s.turn++;
    const before = s.cities[to].silver, f = cityForecast(s, s.cities[to]);
    arriveConvoys(s);
    expect(s.cities[to].silver - before).toBe(1000);
    expect(f.silver.items.some(i => i.kind === 'convoy' && i.v === 1000)).toBe(true);
    expect(s.reports.some(r => /运到永昌/.test(r.text))).toBe(true);
    const legacy = start();
    delete legacy.s.convoys![0].cursor;
    legacy.s.turn = 3; arriveConvoys(legacy.s);
    expect(legacy.s.reports.some(r => /运到永昌/.test(r.text))).toBe(true);
  });

  it('前方封锁不穿城，目的地失守时能沿通路折回并通知出资的郑氏', () => {
    const blocked = start(), original = blocked.s.cities[blocked.to].silver;
    setStance(blocked.s, 'qing', 'zheng', 'war'); blocked.s.cities[blocked.leg.path[1]].controller = 'qing';
    arriveConvoys(blocked.s);
    expect(blocked.s.cities[blocked.to].silver).toBe(original);
    expect(blocked.s.reports.some(r => /前路受阻/.test(r.text))).toBe(true);
    const { s, to, from } = start();
    arriveConvoys(s); s.turn++;
    s.cities[to].controller = 'qing'; setStance(s, 'qing', 'zheng', 'war');
    const silver = s.cities[from].silver;
    for (; s.turn < 6; s.turn++) arriveConvoys(s);
    expect(s.cities[from].silver - silver).toBe(1000);
    expect(s.reports.some(r => /折回中左所/.test(r.text))).toBe(true);
  });
});
