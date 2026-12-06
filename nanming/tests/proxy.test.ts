/* 规格 B2-1：代玩电脑遵守玩家的全部规则；玩家特例清单中删去的特例 */
import { describe, it, expect } from 'vitest';
import { createGame } from '../src/data/scenario1644';
import { planFor, aiAttrition, ruleAttrition } from '../src/core/ai';
import { runMonthWith, fixedPick } from '../src/core/proxy';
import { orderBudget, ordersUsed, projectOrders, validateOrder } from '../src/core/orders';
import { citiesOf } from '../src/core/state';
import type { GameState, Order } from '../src/core/types';

/** 按玩家排令的方式逐道校验：每一道都按前面已排命令之后的局面校验，总数不超过政令次数 */
function checkLegal(s: GameState, orders: Order[]) {
  expect(ordersUsed(orders)).toBeLessThanOrEqual(orderBudget(s, s.player).total);
  for (let i = 0; i < orders.length; i++) {
    const err = validateOrder(projectOrders(s, orders.slice(0, i)), s.player, orders[i]);
    expect(err, `${s.player} 第 ${s.turn} 月 ${JSON.stringify(orders[i])}`).toBeNull();
  }
}

describe('B2-1a 代玩电脑', () => {
  for (const f of ['hongguang', 'qing', 'shun', 'xi', 'zheng']) it(`B2-1a ${f}：前六个月代玩所下命令全部合法、不超政令次数，且确有命令`, () => {
    let s = createGame(f, 3), total = 0;
    for (let m = 0; m < 6 && !s.ended; m++) {
      const os = planFor(s, s.player);
      checkLegal(s, os);
      total += os.length;
      s = runMonthWith(s, true, os).state;
    }
    expect(total).toBeGreaterThan(0);
  }, 60_000);

  it('B2-1a 同一种子代玩两遍，命令与结果逐字节相同', () => {
    const run = () => { let s = createGame('hongguang', 7); const log: Order[][] = []; for (let m = 0; m < 6; m++) { const r = runMonthWith(s, true); log.push(r.orders); s = r.state; } return JSON.stringify({ log, s }); };
    expect(run()).toBe(run());
  });

  it('B2-1a 代玩不改动所给局面', () => {
    const s = createGame('shun', 2), before = JSON.stringify(s);
    planFor(s, s.player);
    expect(JSON.stringify(s)).toBe(before);
  });

  // 2026-12-06 难度复核：代玩在弱家身上照旧出境进攻，把野战军赔光、城跟着丢，竟比不下令还早亡
  // （大顺 12 局中位 1653 年对放任 1662 年）。改为「确已在丢地且野战不及敌」才转守；清廷开局照常进取。
  for (const seed of [1, 4]) it(`B2-4 大顺代玩四年内不再覆灭（种子 ${seed}，原为 1646／1651 年亡）`, () => {
    let s = createGame('shun', seed);
    for (let m = 0; m < 48 && !s.ended; m++) s = runMonthWith(s, true).state;
    expect(!!s.factions.shun.defunct).toBe(false);
    expect(citiesOf(s, 'shun').length).toBeGreaterThan(0);
  }, 120_000);

  it('B2-4 守势判据不误伤大清：前十二个月仍在进取', () => {
    let s = createGame('qing', 3); const start = citiesOf(s, 'qing').length;
    for (let m = 0; m < 12 && !s.ended; m++) s = runMonthWith(s, true).state;
    expect(citiesOf(s, 'qing').length).toBeGreaterThan(start);
  }, 120_000);

  it('B2-1a 固定抉择：取第一个未禁用的选项', () => {
    const a = fixedPick({ type: 'choice', choice: { eventId: 'x', title: '', text: '', options: [{ label: 'a', desc: '', disabled: '不可' }, { label: 'b', desc: '' }] } });
    expect(a).toEqual({ type: 'choice', index: 1 });
  });
});

describe('B2-1b 玩家特例', () => {
  it('B2-1b 大顺新败离散：玩家的大顺同样逐月离散', () => {
    const s = createGame('shun', 1);
    const a = Object.values(s.armies).find(x => x.faction === 'shun')!;
    const t0 = a.troops;
    aiAttrition(s);
    expect(s.armies[a.id].troops).toBe(t0);   // 电脑不动玩家之军
    ruleAttrition(s);
    expect(s.armies[a.id].troops).toBe(Math.round(t0 * 0.97));
  });
  it('B2-1b 清军收编降卒：玩家的清军只在军略设为“收编”时收编', () => {
    const s = createGame('qing', 1);
    const a = Object.values(s.armies).find(x => x.faction === 'qing')!;
    // 让所在地成为新得之城
    const fresh = s.cities[a.location];
    expect(fresh).toBeTruthy();
    fresh.controller = 'qing'; fresh.takenTurn = s.turn;
    s.cities[a.supply].silver = 1e6;
    a.hunger = 0; a.unpaid = 0; a.troops = 20000;
    delete a.captives;
    aiAttrition(s); ruleAttrition(s);
    expect(a.troops).toBe(20000);
    a.captives = 'absorb';
    aiAttrition(s);
    expect(a.troops).toBe(20000);
    ruleAttrition(s);
    expect(a.troops).toBeGreaterThan(20000);
  });
});
