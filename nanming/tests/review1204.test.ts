/* 多端改造后独立审查（2026-12-04）处理：开新局保留旧局、焦点隔离、命令角标不叠按钮、总结与急报、粮运指标 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { memoryKV, saveTo, loadFrom, removeManual, removeManualSettled } from '../src/core/save';
import { createGame, createState1644 } from '../src/data/scenario1644';
import { runMonthAuto } from '../src/core/turn';
import { oldRun, keepOldRun, keepOldRunSettled } from '../src/ui/flow/newGame';
import { openDualKV, memoryAsyncKV } from '../src/ui/persist';
import { isolate } from '../src/ui/layout/isolate';
import { monthSummary, needsAction, orderHit, nextUp } from '../src/core/summary';
import type { ReportEntry } from '../src/core/types';
import { grainMonth } from '../tools/grainStats';
import { trialState } from '../src/data/presets';
import { respSeg, labelLook } from '../src/ui/battleTouch';

const root = path.join(__dirname, '..');
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');

describe('R1204-2 开新局不顶掉唯一的自动档', () => {
  const zheng = (() => { let s = createGame('zheng', 7); for (let k = 0; k < 3; k++) s = runMonthAuto(s, []); return s; })();

  it('R1204-2 没有自动档：不弹卡（oldRun 为 null）', () => {
    expect(oldRun(memoryKV())).toBeNull();
  });

  it('R1204-2 有自动档：写明旧档的势力、日期、已玩月数，并找出第一个空的手动栏', () => {
    const kv = memoryKV();
    saveTo(kv, 'auto', zheng, '郑 · 崇祯十七年八月');
    saveTo(kv, '1', zheng, '占用');
    const o = oldRun(kv)!;
    expect(o.faction).toBe(zheng.factions.zheng.name);
    expect(o.date).toMatch(/年/);
    expect(o.months).toBe(4);
    expect(o.free).toBe('2');
  });

  it('R1204-2 样稿续档不算正篇旧局', () => {
    const kv = memoryKV();
    saveTo(kv, 'sample', zheng, '样稿');
    expect(oldRun(kv)).toBeNull();
  });

  it('R1204-2 三个手动栏都满：free 为 null（保留一项不可用）', () => {
    const kv = memoryKV();
    for (const k of ['auto', '1', '2', '3'] as const) saveTo(kv, k, zheng, k);
    expect(oldRun(kv)!.free).toBeNull();
  });

  it('R1204-2 保留旧局：自动档原文挪进空栏，新局再写自动档，两局都能读回', () => {
    const kv = memoryKV();
    saveTo(kv, 'auto', zheng, '郑 · 旧局');
    const raw = kv.get('slot:auto');
    expect(keepOldRun(kv, '2')).toBe(true);
    expect(kv.get('slot:2')).toBe(raw);
    saveTo(kv, 'auto', createGame('qing', 3), '清 · 新局');
    expect(loadFrom(kv, '2')!.state.player).toBe('zheng');
    expect(loadFrom(kv, '2')!.state.turn).toBe(3);
    expect(loadFrom(kv, 'auto')!.state.player).toBe('qing');
  });

  it('R1204-2 写入失败：返回 false，原自动档不动', () => {
    const base = memoryKV();
    saveTo(base, 'auto', zheng, '郑');
    const kv = { ...base, set: (k: string, v: string) => (k === 'slot:auto' ? base.set(k, v) : false) };
    expect(keepOldRun(kv, '1')).toBe(false);
    expect(loadFrom(kv, 'auto')!.state.player).toBe('zheng');
  });

  it('R1204-2 保留旧局必须等手动槽落定：两处都失败时返回 false，自动档与空槽不变', async () => {
    const m = memoryKV();
    saveTo(m, 'auto', zheng, '郑 · 旧局');
    const raw = m.get('slot:auto');
    let full = false, idbBad = false;
    const local = { ...m, set: (k: string, v: string) => full ? false : m.set(k, v) };
    const mem = memoryAsyncKV();
    const idb = { ...mem, set: async (k: string, v: string) => { if (idbBad) throw new Error('quota'); await mem.set(k, v); } };
    const kv = await openDualKV(local, idb);
    full = true; idbBad = true;
    expect(await keepOldRunSettled(kv, '1')).toBe(false);
    expect(kv.get('slot:auto')).toBe(raw);
    expect(loadFrom(kv, '1')).toBeNull();
  });

  it('R1204-2 保留旧局：local 成功、IndexedDB 失败也可继续，刷新后仍有手动旧局', async () => {
    const local = memoryKV();
    saveTo(local, 'auto', zheng, '郑 · 旧局');
    const mem = memoryAsyncKV();
    let idbBad = false;
    const idb = { ...mem, set: async (k: string, v: string) => { if (idbBad) throw new Error('quota'); await mem.set(k, v); } };
    const kv = await openDualKV(local, idb);
    idbBad = true;
    expect(await keepOldRunSettled(kv, '1')).toBe(true);
    expect(loadFrom(local, '1')!.state.player).toBe('zheng');
    expect(loadFrom(local, 'auto')!.state.player).toBe('zheng');
  });

  it('R1204-2 保留旧局：仅 IndexedDB 成功也可继续，刷新后从远端恢复手动旧局', async () => {
    const m = memoryKV();
    saveTo(m, 'auto', zheng, '郑 · 旧局');
    const local = { ...m, set: () => false };
    const mem = memoryAsyncKV();
    const kv = await openDualKV(local, mem);
    expect(await keepOldRunSettled(kv, '1')).toBe(true);
    expect(loadFrom(kv, '1')!.state.player).toBe('zheng');
    const reopened = await openDualKV(memoryKV(), mem);
    expect(loadFrom(reopened, '1')!.state.player).toBe('zheng');
    expect(loadFrom(reopened, 'auto')!.state.player).toBe('zheng');
  });

  it('R1204-2 槽满可删单个手动槽：不误删自动档、样稿或其他槽', () => {
    const kv = memoryKV();
    for (const k of ['auto', '1', '2', '3', 'sample'] as const) saveTo(kv, k, zheng, k);
    const untouched = Object.fromEntries(['auto', '1', '3', 'sample'].map(k => [k, kv.get('slot:' + k)]));
    expect(removeManual(kv, '2')).toBe(true);
    expect(loadFrom(kv, '2')).toBeNull();
    for (const [k, raw] of Object.entries(untouched)) expect(kv.get('slot:' + k)).toBe(raw);
    expect(removeManual(kv, 'auto')).toBe(false);
    expect(removeManual(kv, 'sample')).toBe(false);
    expect(oldRun(kv)!.free).toBe('2');
  });

  // 2026-12-06 代码审查 2.5：原先只按正则读源码，把调用写进注释也能过。改成直接调函数验行为。
  it('R1204-2 单槽删除：真的删掉，落定失败时如实返回 false', async () => {
    const kv = memoryKV();
    saveTo(kv, '1', createState1644(), '甲');
    expect(await removeManualSettled(kv, '1')).toBe(true);
    expect(kv.get('slot:1')).toBeNull();
    saveTo(kv, '2', createState1644(), '乙');
    const failing = { ...kv, settle: async () => false };
    expect(await removeManualSettled(failing, '2')).toBe(false);
    expect(await removeManualSettled(kv, 'auto')).toBe(false);   // 自动栏不许这样删
  });

  it('R1204-2 保留旧局：真的挪进空手动槽，并等落定', async () => {
    const kv = memoryKV();
    const st = createState1644();
    saveTo(kv, 'auto', st, '旧局');
    expect(await keepOldRunSettled(kv, '2')).toBe(true);
    expect(loadFrom(kv, '2')?.label).toBe('旧局');
    const failing = { ...kv, settle: async () => false };
    saveTo(failing, 'auto', st, '又一局');
    expect(await keepOldRunSettled(failing, '3')).toBe(false);
  });
});

describe('R1204-3 背景不可交互', () => {
  const el = (id: string, inert = false) => {
    const attrs = new Set(inert ? ['inert'] : []);
    return { id, hasAttribute: (a: string) => attrs.has(a), toggleAttribute: (a: string, on: boolean) => { if (on) attrs.add(a); else attrs.delete(a); return on; }, get inert() { return attrs.has('inert'); } };
  };
  it('R1204-3 只把同层的其余元素设为 inert，保留的与已 inert 的不动；还原只还原自己设的', () => {
    const title = el('title'), pick = el('pick'), modal = el('modal'), map = el('map'), old = el('old', true);
    const undo = isolate([title, pick, modal, map, old], [pick, modal]);
    expect([title.inert, pick.inert, modal.inert, map.inert, old.inert]).toEqual([true, false, false, true, true]);
    undo();
    expect([title.inert, pick.inert, modal.inert, map.inert, old.inert]).toEqual([false, false, false, false, true]);
  });
  it('R1204-3 嵌套：先隔离选势力，再上旋转遮罩；逐层还原', () => {
    const title = el('title'), pick = el('pick'), rot = el('rotate');
    const a = isolate([title, pick, rot], [pick, rot]);
    const b = isolate([title, pick, rot], [rot]);
    expect([title.inert, pick.inert, rot.inert]).toEqual([true, true, false]);
    b();
    expect([title.inert, pick.inert]).toEqual([true, false]);
    a();
    expect(title.inert).toBe(false);
  });
  it('R1204-3 选势力页与旋转遮罩都用隔离，返回时焦点回到“开始”', () => {
    const t = read('src/ui/screens/title.ts');
    expect(t).toMatch(/isolate\(/);
    expect(t).toMatch(/#btn-new/);
    expect(read('src/ui/layout/rotate.ts')).toMatch(/isolate\(/);
  });
});

describe('R1204-E 命令列表入口不叠在“结束本月”上', () => {
  const css = read('src/ui/styles/09-phone.css');
  const rule = css.match(/#ph-orders \{[^}]*\}/)?.[0] ?? '';
  it('R1204-E 手机命令入口是独立的、看得见的按钮：不绝对定位、有底色与边框', () => {
    expect(rule).not.toMatch(/position:\s*absolute/);
    expect(rule).not.toMatch(/background:\s*none/);
    expect(rule).toMatch(/border:\s*1\.5px solid/);
  });
  it('R1204-E 命令入口排在“结束本月”之前（同一行，不嵌在它的框里）', () => {
    const t = read('src/ui/panels/topbar.ts');
    expect(t.indexOf("id: 'ph-orders'")).toBeGreaterThan(0);
    expect(t.indexOf("id: 'ph-orders'")).toBeLessThan(t.indexOf("id: 'btn-next'"));
  });
  it('R1204-E 触屏布局检查有“主要按钮点按区域不重叠”一项', () => {
    expect(read('tools/e2e-touch.mjs')).toMatch(/主要按钮的点按区域互不重叠/);
  });
});

describe('R1204-4a 总结里写命令的结果与下月最急一件事', () => {
  const s0 = createGame('hongguang', 1);
  const recruit = { id: 'o1', kind: 'recruit', node: 'nanjing', troops: 3000 } as any;
  const s1 = runMonthAuto(s0, [recruit]);

  it('R1204-4a 有命令：取账上本方命令所致的最大一笔（募兵 → 南京驻军增）', () => {
    const hit = orderHit(s1, s0.turn)!;
    expect(hit).toBeTruthy();
    expect(hit.node).toBe('nanjing');
    expect(hit.field).toBe('garrison');
    expect(hit.delta).toBeGreaterThan(0);
    expect(hit.text).toMatch(/募兵/);
  });
  it('R1204-4a 有成败的命令回报优先于账目', () => {
    const s2 = structuredClone(s1);
    s2.reports.push({ turn: s0.turn, cat: '交涉', text: '劝降扬州：守将不从。', node: 'yangzhou', ok: false, src: { kind: 'order', ref: 'o9' } } as ReportEntry);
    const hit = orderHit(s2, s0.turn)!;
    expect(hit.ok).toBe(false);
    expect(hit.node).toBe('yangzhou');
  });
  it('R1204-4a 没下命令：没有命令结果', () => {
    expect(orderHit(runMonthAuto(s0, []), s0.turn)).toBeNull();
  });
  it('R1204-4a 下月最急：本方之城被围、断粮的急报排在最前，点了能飞到那座城', () => {
    const s2 = structuredClone(s1);
    s2.reports.push({ turn: s0.turn, cat: '急报', urgent: true, text: '远方某事。', node: 'beijing' } as ReportEntry);
    s2.reports.push({ turn: s0.turn, cat: '急报', urgent: true, text: '扬州守军缺粮。口粮应发 1000 石。', node: 'yangzhou' } as ReportEntry);
    s2.sieges.yangzhou = s2.sieges.yangzhou ?? ({ attacker: 'qing', since: s0.turn } as any);
    const nx = nextUp(s2, s0.turn)!;
    expect(nx.node).toBe('yangzhou');
    expect(nx.why).toBe('siege');
  });
  it('R1204-4a 没有急报时，本方被围之城也算最急', () => {
    const s2 = structuredClone(s1);
    s2.reports = s2.reports.filter(r => !r.urgent);
    s2.sieges.yangzhou = { attacker: 'qing', since: s0.turn } as any;
    expect(nextUp(s2, s0.turn)?.node).toBe('yangzhou');
  });
  it('R1204-4a monthSummary 带上 hit 与 next', () => {
    const sm = monthSummary(s0, s1);
    expect(sm.hit?.node).toBe('nanjing');
    expect('next' in sm).toBe(true);
  });
});

describe('R1204-4d 急报里标出要我处理的，置顶', () => {
  const s = createGame('hongguang', 1);
  const r = (o: Partial<ReportEntry>) => ({ turn: 0, cat: '急报', text: 'x', ...o } as ReportEntry);
  it('R1204-4d 本方仍据有之城的急报要处理；别家之城、非急报不要', () => {
    expect(needsAction(s, r({ urgent: true, node: 'yangzhou' }))).toBe(true);
    expect(needsAction(s, r({ urgent: true, node: 'beijing' }))).toBe(false);
    expect(needsAction(s, r({ cat: '内政', node: 'yangzhou' }))).toBe(false);
    expect(needsAction(s, r({ urgent: true, node: 'yangzhou', faction: 'qing' }))).toBe(false);
  });
  it('R1204-4d 本方之军断粮的急报要处理（不论在哪）', () => {
    const a = Object.values(s.armies).find(x => x.faction === 'hongguang')!;
    expect(needsAction(s, r({ urgent: true, node: 'beijing', src: { kind: 'upkeep', ref: a.id } }))).toBe(true);
  });
  it('R1204-4d 军情面板按“要处理”置顶，并有标记与筛选', () => {
    const t = read('src/ui/panels/report.ts');
    expect(t).toMatch(/needsAction/);
    expect(t).toMatch(/待处理/);
  });
});

describe('R1204-4a 本月得失卡上的“要事”一栏', () => {
  it('R1204-4a 总结卡写出命令结果与下月最急，点了飞到那座城', () => {
    const t = read('src/ui/dialogs/misc.ts');
    expect(t).toMatch(/ms-hit/);
    expect(t).toMatch(/ms-next/);
    expect(t).toMatch(/summaryGo/);
    expect(read('src/ui/flow/turn.ts')).toMatch(/summaryGo/);
  });
});

describe('R1204-4c 对照脚本的粮运指标', () => {
  it('R1204-4c 自南京调粮往扬州：起运、到货、驻军口粮月数都数得出', () => {
    const s0 = trialState(0);
    const o = { id: 'g1', kind: 'transfer', from: 'nanjing', to: 'yangzhou', grain: 10000, silver: 0 } as any;
    const s1 = runMonthAuto(s0, [o]);
    const g = grainMonth(s0, s1, 'yangzhou');
    expect(g.shipped).toBe(10000);
    expect(g.arrived).toBeGreaterThan(0);
    expect(g.arrived).toBeLessThanOrEqual(10000);
    expect(g.months).toBeGreaterThan(0);
    expect(typeof g.short).toBe('boolean');
  });
  it('R1204-4c 不运粮：起运、到货为零', () => {
    const s0 = trialState(0);
    const g = grainMonth(s0, runMonthAuto(s0, []), 'yangzhou');
    expect(g.shipped).toBe(0);
    expect(g.arrived).toBe(0);
  });
  it('R1204-4c compare.ts 输出起运、到货、缺粮月、驻军口粮四列', () => {
    const t = read('tools/compare.ts');
    for (const k of ['起运', '到货', '缺粮月', '口粮']) expect(t).toContain(k);
  });
});

describe('R1204-4b 小屏战场：敌我标签分得清，选中一营高亮它负责的城段', () => {
  const u = (o: any) => ({ id: 'u', side: 'att', kind: 'inf', name: '前营', troops: 1000, start: 1000, morale: 70, stamina: 1, x: 500, y: 300, order: { t: 'hold' }, state: 'hold', hit: 0, engaged: false, ...o });
  it('R1204-4b 负责的城段：攻方按所攻之段（含炮击、压制），守方按所守之段（城头位置），其余为 null', () => {
    expect(respSeg(u({ order: { t: 'assault', seg: 3 } }))).toBe(3);
    expect(respSeg(u({ order: { t: 'bombard', seg: 1 } }))).toBe(1);
    expect(respSeg(u({ state: 'climb', seg: 4 }))).toBe(4);
    expect(respSeg(u({ order: { t: 'ram' } }))).toBe(2);
    expect(respSeg(u({ side: 'def', state: 'wall', x: 50 }))).toBe(0);
    expect(respSeg(u({ side: 'def', state: 'wall', x: 990 }))).toBe(4);
    expect(respSeg(u({}))).toBeNull();
  });
  it('R1204-4b 小屏敌军标签是红底燕尾旗、带旗杆；我军是金框牌；大屏不变', () => {
    expect(labelLook(false, true)).toMatchObject({ shape: 'flag', pole: true });
    expect(labelLook(true, true)).toMatchObject({ shape: 'box', frame: true });
    expect(labelLook(false, false)).toMatchObject({ shape: 'box', frame: false });
    expect(labelLook(false, true).fill).not.toBe(labelLook(true, true).fill);
  });
  it('R1204-4b 画面用上：rtView 读数按 labelLook 画，攻城画面画所选营的城段高亮', () => {
    expect(read('src/ui/rtView.ts')).toMatch(/labelLook\(/);
    expect(read('src/ui/siegeView.ts')).toMatch(/respSeg\(/);
    expect(read('src/ui/rtBattle.ts')).toMatch(/compact = true/);
  });
});
