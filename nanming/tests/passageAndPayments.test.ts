import { describe, expect, it } from 'vitest';
import { createGame } from '../src/data/scenario1644';
import { autoResolve } from '../src/core/resolve';
import { aiCommerceAndGifts, applyOffer, type OfferKind } from '../src/core/diplomacy';
import { applyBattle, buildFieldBattle, marchRoute, moveArmies, setArmyOrder } from '../src/core/military';
import { applyOrder, pactKey, validateOrder } from '../src/core/orders';
import { closedTo, passOn } from '../src/core/route';
import { setStance, stance } from '../src/core/state';
import type { Order } from '../src/core/types';

describe('借道、在途军令与道路接战', () => {
  it('拒绝、重订、旧档和约满时，借道提示与两向路权一致', () => {
    const s = createGame('hongguang', 7);
    setStance(s, 'hongguang', 'shun', 'truce', 36);
    const offer = { kind: 'passage_ask' as const, from: 'shun', silver: 20000, title: '借道', text: '', options: [] };
    const access = () => [passOn(s, 'hongguang', 'shun'), !closedTo(s, 'shun', 'nanjing'),
      passOn(s, 'shun', 'hongguang'), !closedTo(s, 'hongguang', 'xian')];
    applyOffer(s, offer, 2);
    expect(access()).toEqual([false, false, false, false]);
    applyOffer(s, offer, 0);
    expect(access()).toEqual([true, true, false, false]);
    expect(s.ledger.filter(e => e.src.ref === 'pass:shun').map(e => e.delta)).toEqual([-20000, 20000]);
    s.turn += 12;
    expect(access()).toEqual([false, false, false, false]);
    s.flags[pactKey('pass', 'shun', 'hongguang')] = s.turn + 2;
    expect(access()).toEqual([true, true, true, true]);
    setStance(s, 'hongguang', 'shun', 'war');
    expect(passOn(s, 'hongguang', 'shun')).toBe(false);
  });

  it('预览与真实有偿号令同查未走完的首段，闭关后驻守仍可下令', () => {
    const s = createGame('hongguang', 1), a = s.armies.a_huang;
    a.location = 'changde'; s.cities.chenzhou.controller = 'xi'; s.cities.zhenyuan.controller = 'hongguang';
    setStance(s, 'hongguang', 'xi', 'neutral');
    setArmyOrder(s, a, { kind: 'move', target: 'chenzhou', attack: false }); a.progress = 1;
    const order: Order = { id: 'in-flight', kind: 'command', vassal: a.faction, army: a.id, silver: 30000, order: { kind: 'move', target: 'zhenyuan', attack: false } };
    expect(marchRoute(s, a, 'zhenyuan').path?.[0]).toBe('chenzhou');
    setStance(s, 'hongguang', 'xi', 'truce', 12);
    const error = marchRoute(s, a, 'zhenyuan').error;
    expect(error).toContain('辰州');
    expect(validateOrder(s, s.player, order)).toBe(error);
    const silver = s.cities.nanjing.silver;
    applyOrder(s, s.player, order);
    expect(s.cities.nanjing.silver).toBe(silver);
    expect(s.flags['commanded_' + a.id]).toBeUndefined();
    expect(setArmyOrder(s, a, order.order)).toBe(false);
    expect(validateOrder(s, s.player, { ...order, order: { kind: 'hold' } })).toBeNull();
  });

  it.each([false, true])('双端分别闭关，交换兵力，双方只在路上相遇，战后回各自可入城（弘光优势 %s）', strong => {
    const s = createGame('shun', 1), a = s.armies.a_shi, b = s.armies.a_li;
    const third = s.armies.a_huang;
    s.armies = { [a.id]: a, [b.id]: b, [third.id]: third };
    s.cities.changde.controller = 'qing'; s.cities.chenzhou.controller = 'xi';
    a.location = 'changde'; b.location = 'chenzhou'; third.location = 'chenzhou';
    third.order = {kind: 'hold'}; third.path = []; third.progress = 0;
    setStance(s, 'hongguang', 'shun', 'war');
    for (const f of ['qing', 'xi']) for (const g of ['shun', 'hongguang']) setStance(s, f, g, 'neutral');
    setArmyOrder(s, a, { kind: 'move', target: b.location, attack: false });
    setArmyOrder(s, b, { kind: 'move', target: a.location, attack: false });
    a.progress = b.progress = 2; a.troops = strong ? 40000 : 4000; b.troops = strong ? 4000 : 40000;
    setStance(s, 'hongguang', 'xi', 'truce', 13); setStance(s, 'shun', 'qing', 'truce', 13);
    const road = moveArmies(s).find(c => c.roadTo)!;
    const battle = buildFieldBattle(s, road)!;
    expect(battle.nodeName).toContain('途中');
    expect([...battle.att.armies, ...battle.def.armies].sort()).toEqual([a.id, b.id].sort());
    const result = autoResolve(battle);
    expect(result[result.winner!].faction).toBe(strong ? 'hongguang' : 'shun');
    applyBattle(s, result, false);
    for (const unit of [a, b]) {
      expect(closedTo(s, unit.faction, unit.location)).toBe(false);
      expect(unit.progress).toBe(0);
      expect(unit.path).toEqual([]);
    }
  });
});

describe('有偿交涉以交割为生效条件', () => {
  it.each<OfferKind>(['gift_in', 'passage_ask', 'truce_ask', 'tribute_demand'])('%s：付款方差一两时，双方均不动账、不缔约', kind => {
    const s = createGame('hongguang', 1);
    setStance(s, 'shun', 'hongguang', kind === 'truce_ask' ? 'war' : 'neutral');
    const before = stance(s, 'hongguang', 'shun');
    const payer = kind === 'tribute_demand' ? s.cities.nanjing : s.cities.xian;
    payer.silver = 9999;
    const response = applyOffer(s, { kind, from: 'shun', title: '', text: '', options: [], silver: 10000 }, 0);
    expect(response).toContain('未交银');
    expect(payer.silver).toBe(9999);
    expect(s.ledger).toHaveLength(0);
    expect(stance(s, 'shun', 'hongguang')).toBe(before);
    expect(passOn(s, 'hongguang', 'shun')).toBe(false);
    expect(s.reports.at(-1)?.ok).toBe(false);
  });

  it('电脑献礼缺收款府库时不耗冷却，治所收复后同一局面立即成功', () => {
    const s = createGame('qing', 3);
    for (const c of Object.values(s.cities)) if (c.controller === 'shun') c.controller = 'local';
    s.chars[s.factions.xi.leader].att.hawk = 0; s.cities.kuizhou.silver = 100000;
    s.armies.a_zhang.troops = 10000; s.armies.a_bai.location = 'kuizhou';
    const key = 'aicm_shun_xi';
    aiCommerceAndGifts(s);
    expect(s.flags[key]).toBeUndefined();
    expect(s.ledger.filter(e => e.src.ref === key)).toEqual([]);
    s.cities.xian.controller = 'shun';
    aiCommerceAndGifts(s);
    expect(s.flags[key]).toBe(s.turn);
    expect(s.ledger.filter(e => e.src.ref === key).map(e => e.delta)).toEqual([-10000, 10000]);
  });
});
