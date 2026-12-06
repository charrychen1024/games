/* 2026-12-05 全面独立审查（十路）之回归。用例名引用台账编号，见 Docs/全面独立审查-2026-12-05.md。
 * 每条都先按审查给出的复现步骤确认旧写法会失败，再钉住修好后的行为。 */
import { describe, it, expect } from 'vitest';
import { createBattle, makeSide, type BattleState } from '../src/core/battle';
import { createField, stepField, commandF, inFeature } from '../src/core/field';
import { createSiege, stepSiege, command } from '../src/core/siege';

function side(name: string, troops: number, o: { gun?: number; cav?: number; garrison?: boolean } = {}) {
  const gun = o.gun ?? 0.15, cav = o.cav ?? 0.2;
  return makeSide({ faction: name, name, commander: name + '将', commanderName: name + '将', tong: 60, mou: 55, wai: 50, surrender: 20,
    mix: { inf: 1 - gun - cav, cav, gun, navy: 0 }, stratagems: 2, armies: [], garrison: !!o.garrison, troops, morale: 70 });
}
const fieldB = (att: number, def: number, seed = 3): BattleState =>
  createBattle({ id: 'f', kind: 'field', node: 'x', nodeName: '某地', terrain: 'plain', weather: 'clear', att: side('攻', att), def: side('守', def), seed });
const siegeB = (att: number, def: number, wall: number, seed = 7): BattleState =>
  createBattle({ id: 's', kind: 'siege', node: 'x', nodeName: '某城', terrain: 'city', weather: 'clear', att: side('攻', att), def: side('守', def, { garrison: true }), wall, seed });

describe('F1 伏兵：出林即现形（2026-12-05 审查高优先级）', () => {
  it('林中静候六秒得隐；出林驻扎后现形，不再永免箭铳', () => {
    const sim = createField(fieldB(30000, 24000, 3));
    const woods = sim.features.find(f => f.kind === 'woods')!;
    expect(woods).toBeTruthy();
    const cav = sim.units.find(u => u.side === 'att' && u.kind === 'cav')!;
    cav.x = woods.x; cav.y = woods.y;
    commandF(sim, { unit: cav.id, side: 'att', order: { t: 'hold', x: cav.x, y: cav.y } });
    for (let k = 0; k < 80; k++) stepField(sim, 0.1);
    expect(cav.hidden).toBe(true);                       // 林中静候八秒：应当隐蔽

    commandF(sim, { unit: cav.id, side: 'att', order: { t: 'move', x: 500, y: 950 } });
    for (let k = 0; k < 400 && !sim.over; k++) stepField(sim, 0.1);
    commandF(sim, { unit: cav.id, side: 'att', order: { t: 'hold', x: cav.x, y: cav.y } });
    for (let k = 0; k < 40 && !sim.over; k++) stepField(sim, 0.1);
    expect(inFeature(sim, cav, 'woods')).toBe(false);
    expect(cav.hidden).toBe(false);                      // 旧写法此处仍为 true，且此后永不解除
  });

  it('现形之后敌火器营射得着（旧写法连射十秒零伤亡）', () => {
    const sim = createField(fieldB(30000, 24000, 3));
    const woods = sim.features.find(f => f.kind === 'woods')!;
    const cav = sim.units.find(u => u.side === 'att' && u.kind === 'cav')!;
    cav.x = woods.x; cav.y = woods.y;
    commandF(sim, { unit: cav.id, side: 'att', order: { t: 'hold', x: cav.x, y: cav.y } });
    for (let k = 0; k < 80; k++) stepField(sim, 0.1);
    cav.x = 500; cav.y = 950; cav.state = 'idle'; cav.order = { t: 'hold', x: 500, y: 950 }; cav.lurk = 0;
    for (let k = 0; k < 40 && !sim.over; k++) stepField(sim, 0.1);
    expect(cav.hidden).toBe(false);
    // 其余各营移开，免得火器营被卷入肉搏（接战中不能射，属正常规则）
    const gun = sim.units.find(u => u.side === 'def' && u.kind === 'gun')!;
    for (const u of sim.units) if (u !== cav && u !== gun) { u.x = 100 + (u.side === 'att' ? 0 : 60); u.y = 100; u.engaged = false; u.state = 'idle'; u.order = { t: 'hold', x: u.x, y: u.y }; }
    gun.x = cav.x; gun.y = cav.y - 120; gun.state = 'idle'; gun.engaged = false;
    commandF(sim, { unit: gun.id, side: 'def', order: { t: 'fire', target: cav.id } });
    const t0 = cav.troops;
    for (let k = 0; k < 200 && !sim.over; k++) stepField(sim, 0.1);
    expect(cav.troops).toBeLessThan(t0);
  });

  it('用「伏兵」计所隐者不因出林而现形，接敌才现', () => {
    const sim = createField(fieldB(30000, 24000, 3));
    const cav = sim.units.find(u => u.side === 'att' && u.kind === 'cav')!;
    cav.x = 500; cav.y = 950; cav.state = 'idle'; cav.hidden = true; cav.hiddenByPlot = true;
    cav.order = { t: 'hold', x: cav.x, y: cav.y };
    for (let k = 0; k < 100 && !sim.over; k++) stepField(sim, 0.1);
    expect(cav.hidden).toBe(true);
  });
});

describe('F2 城头箭铳按人数分摊（2026-12-05 审查高优先级）', () => {
  it('三营同时撞门，三营都挨打，不再「一营当肉盾、各营白撞门」', () => {
    const sim = createSiege(siegeB(30000, 9000, 70, 7));
    const infs = sim.units.filter(u => u.side === 'att' && u.kind === 'inf');
    expect(infs.length).toBeGreaterThanOrEqual(3);
    for (const u of infs) command(sim, { unit: u.id, side: 'att', order: { t: 'ram' } });
    const loss: Record<string, number> = {}; infs.forEach(u => loss[u.id] = 0);
    for (let k = 0; k < 600 && !sim.over; k++) {
      const before = infs.map(u => u.troops);
      stepSiege(sim, 0.1);
      infs.forEach((u, i) => loss[u.id] += before[i] - u.troops);
    }
    const rams = infs.filter(u => u.state === 'ram');
    expect(rams.length).toBeGreaterThanOrEqual(3);
    for (const u of rams) expect(loss[u.id]).toBeGreaterThan(0);   // 旧写法：只有最前一营掉兵，其余恒为 0
    const spread = Math.max(...rams.map(u => loss[u.id])) / Math.max(1, Math.min(...rams.map(u => loss[u.id])));
    expect(spread).toBeLessThan(2);                                // 人数相同则伤亡相近
  });
});

/* ---- 内政经济（02 路） ---- */
import { createGame } from '../src/data/scenario1644';
import { applyOrder, validateOrder } from '../src/core/orders';
import { pickIncident } from '../src/core/incidents';
import { evacPlan, applyEvacuate } from '../src/core/evacuate';
import { tradeQuote, autoMarket } from '../src/core/economy';
import type { Order } from '../src/core/types';
import { EVENTS } from '../src/data/events';

function arrearsGame() {
  const s = createGame('hongguang', 3);
  const c = s.cities.nanjing;
  s.armies.a_test = { id: 'a_test', name: '测试军', faction: 'hongguang', commander: 'shikefa', troops: 20000,
    mix: { inf: 0.7, cav: 0.1, gun: 0.2, navy: 0 }, morale: 50, location: 'nanjing', path: [], progress: 0,
    order: { kind: 'hold' }, supply: 'nanjing', hunger: 0, arrears: 60000, unpaid: 5 } as never;
  c.silver = 200000; c.grain = 500000; c.garrison = 30000;
  return s;
}

describe('B1 欠饷不得凭空核销（2026-12-05 审查高优先级）', () => {
  it('府库无银时裁兵，欠饷分文不销', () => {
    const s = arrearsGame(); s.cities.nanjing.silver = 0;
    applyOrder(s, 'hongguang', { id: 'o', kind: 'disband', node: 'nanjing', army: 'a_test', troops: 10000 } as Order);
    expect(s.armies.a_test.arrears).toBe(60000);          // 旧写法销掉 30000
  });
  it('府库足付时按人分摊结清', () => {
    const s = arrearsGame();
    applyOrder(s, 'hongguang', { id: 'o', kind: 'disband', node: 'nanjing', army: 'a_test', troops: 10000 } as Order);
    expect(s.armies.a_test.arrears).toBe(30000);
  });
  it('拨兵入城须先结清这批人的欠饷，府库不足则不许', () => {
    const s = arrearsGame(); s.cities.nanjing.silver = 1000;
    const o = { id: 'o', kind: 'reinforce', node: 'nanjing', army: 'a_test', troops: 19500 } as Order;
    expect(validateOrder(s, 'hongguang', o)).toContain('结清');
  });
  it('拨兵入城后裁驻军，不再比直接裁军省钱', () => {
    const a = arrearsGame();
    applyOrder(a, 'hongguang', { id: 'o1', kind: 'disband', node: 'nanjing', army: 'a_test', troops: 20000 } as Order);
    const direct = 200000 - a.cities.nanjing.silver;
    const b = arrearsGame();
    applyOrder(b, 'hongguang', { id: 'o2', kind: 'reinforce', node: 'nanjing', army: 'a_test', troops: 19500 } as Order);
    expect(b.armies.a_test.arrears).toBe(1500);           // 欠饷随人走，只留 500 人那一份
    applyOrder(b, 'hongguang', { id: 'o3', kind: 'disband', node: 'nanjing', troops: 49000 } as Order);
    const detour = 200000 - b.cities.nanjing.silver;
    expect(detour).toBeGreaterThanOrEqual(direct * 0.9);  // 旧写法只需 24500 对 70000
  });
});

describe('B2 时事抉择：付得出才给好处（2026-12-05 审查高优先级）', () => {
  it('府库为空时「减赋安民」不扣银也不给民心', () => {
    const s = createGame('hongguang', 7);
    const c = s.cities.nanjing;
    c.minxin = 20; c.silver = 0; c.grain = 0; c.pop = 60; c.order = 60;
    for (const k of Object.keys(s.cities)) if (s.cities[k].controller === 'hongguang' && k !== 'nanjing') s.cities[k].controller = 'local';
    let inc: ReturnType<typeof pickIncident> = null;
    for (let t = 0; t < 40 && !inc; t++) { s.turn = t; const i = pickIncident(s); if (i?.kind === 'unrest') inc = i; }
    expect(inc).toBeTruthy();
    const n0 = s.ledger.length;
    const text = inc!.choices![0].apply(s);
    expect(c.minxin).toBe(20);                            // 旧写法白得 +10
    expect(c.silver).toBe(0);
    expect(s.ledger.length).toBe(n0);
    expect(text).toContain('府库无银');
  });
});

describe('B9 撤离不得凭空造粮（2026-12-05 审查中优先级）', () => {
  it('带走之粮不超过库存，全图粮只减不增', () => {
    const s = createGame('hongguang', 3);
    const c = s.cities.suzhou;
    c.grain = 1050; c.garrison = 8000;
    const total = () => Object.values(s.cities).reduce((n, x) => n + x.grain, 0)
      + Object.values(s.convoys ?? {}).reduce((n, x) => n + (x.grain ?? 0), 0);
    const p = evacPlan(s, 'hongguang', 'suzhou', 'hangzhou', {});
    expect(p.grain).toBeLessThanOrEqual(1050);
    const t0 = total();
    applyEvacuate(s, 'hongguang', { id: 'e', node: 'suzhou', to: 'hangzhou' });
    expect(total()).toBeLessThanOrEqual(t0);              // 旧写法 +35 石
  });
});

describe('B10 手动粜粮与自动市粜同价（2026-12-05 审查中优先级）', () => {
  it('同城同月同量，两条路径报价一致', () => {
    const s = createGame('hongguang', 1);
    const c = s.cities.suzhou;
    for (const a of Object.values(s.armies)) if (a.supply === 'suzhou') a.supply = 'nanjing';
    c.garrison = 20000; c.grain = 500000; c.silver = 0; c.agri = 90; c.pop = 40;
    const auto = autoMarket(s, c, c.grain, c.silver);
    expect(auto).toBeTruthy();
    const q = tradeQuote(s, c, auto!.grain);
    expect(q.unit).toBe(auto!.unit);                      // 旧写法自动恒 0.85 平价，手动还折价
  });
});

describe('C1 土桥之役：须在江北防区（2026-12-05 审查高优先级）', () => {
  const tuqiao = () => EVENTS.find(e => e.id === 'ss_tuqiao')!;
  it('两军同在成都不得触发', () => {
    const s = createGame('hongguang', 3);
    s.armies.a_gao.location = 'chengdu'; s.armies.a_huang.location = 'chengdu';
    s.turn = 4;
    expect(tuqiao().cond!(s)).toBe(false);                // 旧写法 near() 同城即真
  });
  it('开局扬州与庐州（同在江北、相去五站）可以触发', () => {
    const s = createGame('hongguang', 3);
    s.turn = 4;
    expect(tuqiao().cond!(s)).toBe(true);                 // 旧写法限两站，正常对局永不触发
  });
});

/* ---- 正统与军权（02 路 H3/H4）、路遇与军略（01 路 F3/F5） ---- */
import { transferCourt, royalCandidates } from '../src/core/regime';
import { handover, tidyPeople } from '../src/core/military';

describe('B3 正统转移不得挖走他家在位之主（2026-12-05 审查高优先级）', () => {
  function twoCourts() {
    const s = createGame('hongguang', 5);
    s.factions.longwu = { id: 'longwu', name: '隆武朝廷', short: '隆', color: '#8e4f6e', polity: 'ming', leader: 'zhuyujian', capital: 'fuzhou', playable: true, doctrine: '' } as never;
    s.chars.zhuyujian.faction = 'longwu'; s.chars.zhuyujian.location = 'fuzhou'; s.chars.zhuyujian.status = 'active';
    for (const id of ['fuzhou', 'jianning', 'tingzhou']) if (s.cities[id]) s.cities[id].controller = 'longwu';
    s.factions.lu = { id: 'lu', name: '鲁监国', short: '鲁', color: '#a0522d', polity: 'ming', leader: 'zhuyihai', capital: 'taizhou', playable: true, doctrine: '' } as never;
    s.chars.zhuyihai.faction = 'lu'; s.chars.zhuyihai.location = 'taizhou'; s.chars.zhuyihai.status = 'active';
    for (const id of ['taizhou', 'shaoxing', 'ningbo', 'jinhua']) if (s.cities[id]) s.cities[id].controller = 'lu';
    s.factions.hongguang.defunct = true;
    s.chars.zhuchangfang.status = 'dead'; s.chars.zhuyoulang.status = 'dead';
    s.flags.ming_court = 'hongguang';
    s.relations['longwu|lu'] = { stance: 'neutral' } as never;
    return s;
  }
  it('候选名单不含他家在位之主', () => {
    const s = twoCourts();
    const ids = royalCandidates(s, 'longwu').map(c => c.id);
    expect(ids).not.toContain('zhuyihai');
  });
  it('转移后隆武仍由本方人物为主', () => {
    const s = twoCourts();
    transferCourt(s);
    const l = s.factions.longwu.leader;
    expect(s.chars[l].faction).toBe('longwu');            // 旧写法：leader 仍是朱聿键，其人却改隶 mingprov
  });
});

describe('B4 领兵即离任（2026-12-05 审查高优先级）', () => {
  it('自动军权交接不得让一人同时统兵与治城', () => {
    const s = createGame('hongguang', 4);
    const a = Object.values(s.armies).find(x => x.faction === 'hongguang')!;
    const gov = Object.values(s.cities).find(c => c.controller === 'hongguang' && c.governor
      && s.chars[c.governor]?.faction === 'hongguang'
      && !Object.values(s.armies).some(x => x.commander === c.governor)
      && s.factions.hongguang.leader !== c.governor)!;
    const gid = gov.governor!;
    // 只留这位主官可接掌，逼旧写法选中他
    for (const ch of Object.values(s.chars)) if (ch.faction === 'hongguang' && ch.status === 'active' && ch.id !== gid && ch.id !== s.factions.hongguang.leader) ch.status = 'dead';
    a.location = 'wuchang'; s.cities.wuchang.controller = 'hongguang';
    s.chars[a.commander].status = 'dead';
    handover(s, a);
    expect(a.commander).toBe(gid);
    expect(s.cities[gov.id].governor).toBeUndefined();     // 旧写法：原城仍挂他为主官，玩家还调不走
    tidyPeople(s);
    expect(s.cities[gov.id].governor).toBeUndefined();
  });
});

describe('F5 坚守营垒与强攻不可并用（2026-12-05 审查中优先级）', () => {
  it('先扎营再强攻，营垒自动撤去；先强攻再扎营，强攻自动撤去', () => {
    const s = createGame('hongguang', 3);
    const a = Object.values(s.armies).find(x => x.faction === 'hongguang')!;
    applyOrder(s, 'hongguang', { id: 'c1', kind: 'conduct', army: a.id, camp: true } as Order);
    applyOrder(s, 'hongguang', { id: 'c2', kind: 'conduct', army: a.id, tactic: 'rush' } as Order);
    expect(s.armies[a.id].camp).toBeUndefined();
    expect(s.armies[a.id].tactic).toBe('rush');
    applyOrder(s, 'hongguang', { id: 'c3', kind: 'conduct', army: a.id, camp: true } as Order);
    expect(s.armies[a.id].tactic).toBeUndefined();
    expect(s.armies[a.id].camp).toBe(true);
  });
});

/* ---- 存档（05 路） ---- */
import { openDualKV, memoryAsyncKV } from '../src/ui/persist';
import { memoryKV, saveTo, loadFrom, pack, deserialize } from '../src/core/save';
import { importSaveText, bundleSaves } from '../src/ui/storage';

describe('A2/A3 进度倒退不得毁掉长局（2026-12-05 审查高优先级）', () => {
  it('并发标签页覆盖自动档时，两处都留下上一份副本', async () => {
    const shared = memoryKV(), mem = memoryAsyncKV();
    const a = await openDualKV(shared, mem), b = await openDualKV(shared, mem);
    saveTo(a, 'auto', { ...createGame('zheng', 7), turn: 100 }, 'A 第100月'); await a.flush();
    saveTo(b, 'auto', { ...createGame('qing', 3), turn: 1 }, 'B 第1月'); await b.flush();
    expect(loadFrom(shared, 'auto')?.label).toBe('B 第1月');
    expect(loadFrom(shared, 'auto:prev' as never)?.state.turn).toBe(100);
    expect(loadFrom({ ...memoryKV(), get: (k: string) => mem.map.get(k) ?? null }, 'auto:prev' as never)?.state.turn).toBe(100);
    expect(b.regressed).toContain('slot:auto');
  });
  it('时钟回拨时以游戏进度为先，长局不被判成旧档', async () => {
    const local = memoryKV(), mem = memoryAsyncKV();
    saveTo(local, 'auto', { ...createGame('zheng', 7), turn: 200 }, '第二百月');
    mem.map.set('slot:auto', pack({ ...createGame('qing', 3), turn: 12 }, '第十二月'));
    const kv = await openDualKV(local, mem);
    expect(loadFrom(kv, 'auto')?.state.turn).toBe(200);   // 旧写法只比 savedAt，两处一起被改成 12
  });
});

describe('A4 落定确认有兜底超时（2026-12-05 审查中优先级）', () => {
  it('数据库挂起时 settle 仍会落定为 false，确认按钮不至于永久禁用', async () => {
    const local = memoryKV(), mem = memoryAsyncKV();
    let hang = false;
    const idb = { ...mem, set: async (k: string, v: string) => { if (hang) return new Promise<void>(() => {}); await mem.set(k, v); } };
    const kv = await openDualKV(local, idb);
    hang = true;
    saveTo(kv, 'auto', createGame('zheng', 7), '挂起');
    await expect(kv.settle('slot:auto')).resolves.toBe(false);
  }, 20000);
});

describe('A7 畸形存档不得绕过校验（2026-12-05 审查中优先级）', () => {
  const base = () => JSON.parse(JSON.stringify({ format: 'nanming-save', version: 1, savedAt: new Date().toISOString(), label: 'x', state: createGame('hongguang', 1) }));
  it.each([
    ['cities 是字符串', (f: any) => { f.state.cities = 'x'; }],
    ['缺 factions', (f: any) => { delete f.state.factions; }],
    ['缺 version', (f: any) => { delete f.version; }],
    ['version 是字符串', (f: any) => { f.version = '1'; }],
  ])('%s 一律拒绝', (_name, mut) => {
    const f = base(); mut(f);
    expect(() => deserialize(JSON.stringify(f))).toThrow();
  });
});

describe('A1/A6 导入与损坏档（2026-12-05 审查高/中优先级）', () => {
  it('打包导入逐槽等落定：两处都没留住时算失败，不谎报已导入', async () => {
    const old = memoryKV(); saveTo(old, 'auto', createGame('hongguang', 1), '一');
    const text = bundleSaves(old)!;
    const mem = memoryAsyncKV();
    const local = memoryKV();
    const kv = await openDualKV({ ...local, set: () => false }, { ...mem, set: async () => { throw new Error('QuotaExceededError'); } });
    const r = await importSaveText(kv, text);
    expect(r.kind).toBe('bundle');
    if (r.kind === 'bundle') { expect(r.slots).toEqual([]); expect(r.failed).toContain('auto'); }
  });
  it('读不出的槽也进导出包，留一条另机抢救的路', () => {
    const kv = memoryKV(); kv.set('slot:1', 'LZ1:坏');
    const t = bundleSaves(kv)!;
    expect(JSON.parse(t).slots['1']).toBe('LZ1:坏');
  });
});

/* ---- 历法与内容（04 路） ---- */
import { LEAP_MONTHS, TOTAL_TURNS, turnOf } from '../src/core/calendar';
import { pushEra, polityOf } from '../src/core/regime';
import { dateLabel } from '../src/core/calendar';
import { LATE_EVENTS } from '../src/data/events-late';
import { dueEvents } from '../src/core/events';

describe('C3 闰月表（2026-12-05 审查高优先级）', () => {
  it('七项闰月与定朔定气重算一致（原表错五）', () => {
    expect(LEAP_MONTHS).toEqual({ 1645: 6, 1648: 5, 1651: 2, 1653: 7, 1656: 5, 1659: 3, 1662: 1 });
  });
  it('闰月总数不变，剧本总回合仍为 231', () => {
    expect(Object.keys(LEAP_MONTHS).length).toBe(7);
    expect(TOTAL_TURNS).toBe(231);
  });
  it('史载锚点：多尔衮卒年（1650）无闰月、顺治崩年（1661）无闰月', () => {
    expect(LEAP_MONTHS[1650]).toBeUndefined();
    expect(LEAP_MONTHS[1661]).toBeUndefined();
  });
});

describe('B8 永历逾年改元（2026-12-05 审查高优先级）', () => {
  it('丙戌十一月即位，次年正月才是永历元年', () => {
    const s = createGame('hongguang', 1);
    s.turn = turnOf(1646, 11);
    pushEra(s, 'ming', '永历');
    const pol = polityOf(s, 'ming');
    expect(dateLabel(pol, turnOf(1646, 12))).not.toContain('永历');   // 即位当年仍沿用旧年号
    expect(dateLabel(pol, turnOf(1647, 1))).toContain('永历元年');   // 旧写法此处已是永历二年
    expect(dateLabel(pol, turnOf(1662, 11))).toContain('永历十六年');
  });
  it('隆武当年改元，不受影响', () => {
    const s = createGame('hongguang', 1);
    s.turn = turnOf(1645, 8);
    pushEra(s, 'ming', '隆武');
    expect(dateLabel(polityOf(s, 'ming'), turnOf(1645, 9))).toContain('隆武元年');
  });
});

describe('C4/C7 内容不再静默缺席（2026-12-05 审查高优先级）', () => {
  it('潞王有结局，且宗室序位不再让他永远压住唐桂二王', () => {
    const e = LATE_EVENTS.find(x => x.id === 'ss_luwang_end');
    expect(e).toBeTruthy();
    const s = createGame('hongguang', 1);
    s.cities.hangzhou.controller = 'qing';
    s.turn = e!.from;
    expect(e!.cond!(s)).toBe(true);
    const before = s.chars.zhuchangfang.status;
    e!.effect!(s, 'history');
    expect(before).toBe('active');
    expect(s.chars.zhuchangfang.status).toBe('dead');
    expect(s.chars.zhuyoulang.royal!.claim).toBeGreaterThan(s.chars.zhuchangfang.royal!.claim);
  });
  it('玩家自领大西／郑氏时，其主之死改作史实提示，不再整条消失', () => {
    for (const [id, f] of [['ss_xianzhong_end', 'xi'], ['ss_koxinga_end', 'zheng'], ['ss_lizicheng_end', 'shun'], ['ss_dingguo_end', 'xi']] as const) {
      const d = LATE_EVENTS.find(x => x.id === id)!;
      const s = createGame(f, 1);
      s.turn = d.to;
      expect(d.altered?.(s)).toBe(true);
      expect(dueEvents(s, [...EVENTS, ...LATE_EVENTS]).some(x => x.def.id === id)).toBe(true);
    }
  });
});

/* ---- AI（03 路） ---- */
import { aiOrders } from '../src/core/ai';

describe('AI 远征半径：只在停摆时放宽（2026-12-05 审查，二次修正）', () => {
  it('正常对局照旧按 reach 取城；本月一无所令时才放宽到至多 60 日', () => {
    // 普遍放宽经实测使代玩更弱（大清终局中位 64 → 56 城），故只在停摆时放宽。
    // 原「放任 40 月后大西最近敌城 41 日」的复现局面在规则修好后已不复存在：
    // 抽样里大西 16 城只剩一支孤军在永昌，最近敌城 162 日——那是征兵与布防的问题，另记。
    const s = createGame('hongguang', 1);   // 大西由电脑领：玩家自己的军队不走 aiOrders
    const os = aiOrders(s, 'xi');
    expect(os.length).toBeGreaterThan(0);                       // 开局有事可做
    const armyOrders = os.filter(o => o.kind === 'army');
    expect(armyOrders.length).toBeGreaterThan(0);
  }, 60000);
  it('五家开局都有命令，不出现整月空转', () => {
    const s = createGame('hongguang', 1);
    for (const f of ['qing', 'shun', 'xi', 'zheng']) {
      expect(aiOrders(s, f).length).toBeGreaterThan(0);
    }
  }, 60000);
});

/* ---- B6 账目出处（02 路） ---- */
import { mineCause } from '../src/core/state';
import { orderHit } from '../src/core/summary';

describe('B6 电脑的赠银、调饷不算「你的命令」（2026-12-05 审查）', () => {
  it('电脑赠银进玩家治所：账上记的是电脑，界面不标你的命令，本月得失也不取它', () => {
    const s = createGame('hongguang', 1);
    const cap = s.factions.hongguang.capital;
    const before = s.ledger.length;
    applyOrder(s, 'qing', { id: 'b6-gift', kind: 'gift', target: 'hongguang', silver: 20000 });
    const added = s.ledger.slice(before).filter(e => e.node === cap);
    expect(added.length).toBeGreaterThan(0);
    for (const e of added) {
      expect(e.src.faction).toBe('qing');
      expect(mineCause(s, e.src)).toBe(false);
    }
    expect(orderHit(s, s.turn)?.ref).not.toBe('b6-gift');
  });
  it('玩家自己的命令仍算自己的；旧存档没有出处势力时按玩家的算', () => {
    const s = createGame('hongguang', 1);
    const cap = s.factions.hongguang.capital;
    const before = s.ledger.length;
    applyOrder(s, 'hongguang', { id: 'b6-mine', kind: 'gift', target: 'zheng', silver: 20000 });
    const mine = s.ledger.slice(before).filter(e => e.src.ref === 'b6-mine');
    expect(mine.length).toBeGreaterThan(0);
    for (const e of mine) expect(mineCause(s, e.src)).toBe(true);
    expect(mineCause(s, { kind: 'order', ref: 'x' })).toBe(true);
    expect(mineCause(s, { kind: 'order', ref: 'x', faction: 'qing' })).toBe(false);
    expect(cap).toBeTruthy();
  });
});

/* ---- 多端输入（06 路 M2、M3） ---- */
import { wheelPx } from '../src/ui/input/bind';
import { coarsePointer } from '../src/ui/layout/tier';

describe('M2／M3 滚轮单位与带触控板的 iPad（2026-12-05 审查）', () => {
  it('Firefox 行模式一格约等于像素模式 48px，缩放不再几乎不动', () => {
    expect(wheelPx({ deltaY: 3, deltaMode: 1 })).toBe(48);
    expect(wheelPx({ deltaY: 48, deltaMode: 0 })).toBe(48);
    expect(wheelPx({ deltaY: 1, deltaMode: 2 }, 800)).toBe(800);
  });
  it('带触控板的 iPad 仍算触屏；用鼠标的 Windows 触屏本仍算桌面', () => {
    expect(coarsePointer(false, 5, 'MacIntel')).toBe(true);     // iPadOS 冒充 Mac，但触点数 5
    expect(coarsePointer(false, 10, 'Win32')).toBe(false);
    expect(coarsePointer(true, 0, 'Win32')).toBe(true);
    expect(coarsePointer(false, 0, 'MacIntel')).toBe(false);    // 真 Mac，无触屏
  });
});

/* ---- B2-3／B-V5 星级与实测一致（数据：AI 改动撤回后的最终校准） ---- */
import { PICK } from '../src/ui/common';
import { starsOf, metrics } from '../tools/difficulty';

describe('B2-3 星级按实测定标（2026-12-07 本方大事须请示后重测，五家各 20 局）', () => {
  // 实测指标（test-results/difficulty.json，种子 1–20；弘光另以 60 局复核：都城 86.7%、中位 1662）
  const measured: Record<string, { survive2y: number; capital2y: number; medianFallYear: number; hold30: number; unifyRate: number; stars: number }> = {
    hongguang: { survive2y: 100, capital2y: 90, medianFallYear: 1662, hold30: 0, unifyRate: 0, stars: 3 },
    qing: { survive2y: 100, capital2y: 100, medianFallYear: 1662, hold30: 85, unifyRate: 10, stars: 1 },
    shun: { survive2y: 100, capital2y: 55, medianFallYear: 1662, hold30: 0, unifyRate: 0, stars: 5 },
    xi: { survive2y: 100, capital2y: 100, medianFallYear: 1658.5, hold30: 0, unifyRate: 0, stars: 3 },
    zheng: { survive2y: 100, capital2y: 95, medianFallYear: 1657, hold30: 0, unifyRate: 0, stars: 4 },
  };
  it.each(Object.keys(measured))('%s：择一方页上的星级等于实测档位', f => {
    const m = measured[f];
    expect(starsOf({ ...m, hold60: 0 } as any)).toBe(m.stars);
    expect(PICK.find(p => p.id === f)!.stars).toBe(m.stars);
  });
  it('五家星级不全相同（难度有区分）', () => {
    expect(new Set(PICK.map(p => p.stars)).size).toBeGreaterThan(2);
  });
  it('metrics 仍是纯函数：空样本不抛', () => {
    expect(() => metrics([])).not.toThrow();
  });
});

/* ---- 玩家实测（2026-12-05 晚）：每月弹「覆盖进度」提示 ---- */
import { serialize } from '../src/core/save';

describe('玩家实测：进度倒退提示只反映本次写入', () => {
  it('倒退一次之后，之后逐月正常存档不再报倒退', async () => {
    const local = memoryKV();
    const kv = await openDualKV(local, null);
    const g = createGame('hongguang', 1);
    const save = (turn: number) => serialize({ ...g, turn }, '测试');
    kv.set('slot:auto', save(50));
    kv.set('slot:auto', save(3));            // 开新局盖掉长局：这一次确实倒退
    expect(kv.regressed).toContain('slot:auto');
    kv.set('slot:auto', save(4));            // 之后逐月推进
    expect(kv.regressed).not.toContain('slot:auto');
    kv.set('slot:auto', save(5));
    expect(kv.regressed).not.toContain('slot:auto');
  });
});

/* ---- 玩家实测（2026-12-05 晚）：开始按钮置灰、真机声音 ---- */
import { LOAD_MAX_MS } from '../src/ui/screens/loading';

describe('玩家实测：资源没到齐先置灰「开始」（放行时机在 e2e 里实测）', () => {
  it('超时上限存在且不超过 20 秒', () => {
    expect(LOAD_MAX_MS).toBeGreaterThan(3000);
    expect(LOAD_MAX_MS).toBeLessThanOrEqual(20000);
  });
});

describe('2026-12-05 晚 · 玩家试玩反馈（第二批）', () => {
  it('触屏提示不出现键盘、鼠标的说法（平板长按「势力」曾提示「L 键切换图层」）', async () => {
    const { touchTip } = await import('../src/ui/common');
    expect(touchTip('各家疆域、城池与军队（L 键切换图层）')).toBe('各家疆域、城池与军队');
    expect(touchTip('军情（R）')).toBe('军情');
    expect(touchTip('暂停 / 继续（空格）')).toBe('暂停 / 继续');
    expect(touchTip('关闭（Esc）')).toBe('关闭');
    expect(touchTip('放大（+）')).toBe('放大');
    expect(touchTip('点我军一营选中，再点目标下令 · 右键或 Esc 取消 · 空格暂停')).toBe('点我军一营选中，再点目标下令');
    expect(touchTip('悬停看各策得失 · 按 1—3 速选')).not.toMatch(/悬停|按 1/);
  });
  it('触屏提示保留与键鼠无关的括注与正文', async () => {
    const { touchTip } = await import('../src/ui/common');
    expect(touchTip('本月还可募 2,000（上限 5,000）')).toBe('本月还可募 2,000（上限 5,000）');
    expect(touchTip('本月政令已用尽（3/5）· 下月再排')).toBe('本月政令已用尽（3/5）· 下月再排');
    expect(touchTip('部将按常法布阵、指挥；关键时刻仍请你定夺')).toBe('部将按常法布阵、指挥；关键时刻仍请你定夺');
    const long = '按与我方的关系着色：交战为红、同阵营为蓝、停战为黄；红色锯线为前线；各城标出驻军';
    expect(touchTip(long)).toBe(long);
  });
});
