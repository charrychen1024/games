/* 2026-12-06《UI方案落实独立复核》优先项的行为回归：
 * P1-3 单档导入等落定再说「存好」；P1-4 手动栏任何覆盖都问一句、都留「上一份」。 */
import { describe, it, expect } from 'vitest';
import { memoryKV, serialize, loadFrom } from '../src/core/save';
import { openDualKV, memoryAsyncKV } from '../src/ui/persist';
import { createState1644 } from '../src/data/scenario1644';
import { savesDialog, needsOverwriteConfirm } from '../src/ui/dialogs/saves';
import { trackInput } from '../src/ui/input/bind';

// 单元测试没有 DOM：给存档落定后的界面查询一个空壳（本文件只验语义，不验界面）
(globalThis as any).document = { querySelector: () => null };

const base = createState1644();

describe('P1-4 手动栏覆盖：留底与确认', () => {
  it('同回合、更高回合覆盖手动栏都留「上一份」，不算进度倒退', async () => {
    const local = memoryKV(), idb = memoryAsyncKV();
    const kv = await openDualKV(local, idb);
    kv.set('slot:1', serialize({ ...base, turn: 5, seed: 1 }, '旧局'));
    await kv.flush();
    const old = kv.get('slot:1')!;
    kv.set('slot:1', serialize({ ...base, turn: 5, seed: 2 }, '另一局'));   // 同回合、不同战役
    await kv.flush();
    expect(local.get('slot:1:prev')).toBe(old);
    expect(idb.map.get('slot:1:prev')).toBe(old);
    expect(kv.regressed).not.toContain('slot:1');
    kv.set('slot:1', serialize({ ...base, turn: 9 }, '更晚'));              // 更高回合
    await kv.flush();
    expect(loadFrom(kv, '1')?.state.turn).toBe(9);
    expect(JSON.parse(local.get('slot:1:prev')!).state.turn).toBe(5);
    expect(kv.regressed).not.toContain('slot:1');
  });

  it('审查 2.1 标题页导入别人的单档：自动栏也留「上一份」', async () => {
    const local = memoryKV(), idb = memoryAsyncKV();
    const kv = await openDualKV(local, idb);
    kv.set('slot:auto', serialize({ ...base, turn: 80, seed: 11, player: 'hongguang' }, '我的长局'));
    await kv.flush();
    const mine = kv.get('slot:auto')!;
    kv.set('slot:auto', serialize({ ...base, turn: 95, seed: 22, player: 'qing' }, '别人的清军局'));
    await kv.flush();
    expect(local.get('slot:auto:prev')).toBe(mine);      // 旧写法：回合更高又不是手动栏，长局就此消失
    expect(idb.map.get('slot:auto:prev')).toBe(mine);
    expect(loadFrom(kv, 'auto')?.state.player).toBe('qing');
  });

  it('审查 M2 同一局逐月续存不挤掉「上一份」', async () => {
    const local = memoryKV();
    const kv = await openDualKV(local, null);
    kv.set('slot:1', serialize({ ...base, turn: 5, seed: 1 }, '别局'));
    const other = kv.get('slot:1')!;
    kv.set('slot:1', serialize({ ...base, turn: 6, seed: 2, player: 'hongguang' }, '本局六月'));
    await kv.flush();
    expect(local.get('slot:1:prev')).toBe(other);
    for (const t of [7, 8, 9]) kv.set('slot:1', serialize({ ...base, turn: t, seed: 2, player: 'hongguang' }, `本局第 ${t} 月`));
    await kv.flush();
    expect(local.get('slot:1:prev')).toBe(other);        // 旧写法：续存两次就把「别局」挤没了
  });

  it('自动栏逐月推进不逐月留底（免得每月都算一次「上一份」）', async () => {
    const kv = await openDualKV(memoryKV(), null);
    kv.set('slot:auto', serialize({ ...base, turn: 3 }, '三月'));
    kv.set('slot:auto', serialize({ ...base, turn: 4 }, '四月'));
    await kv.flush();
    expect(kv.get('slot:auto:prev')).toBeNull();
  });

  it('标签相同但种子或所扮势力不同也算另一局：要问覆盖', () => {
    const old = { label: '弘光 · 甲申年三月', state: { ...base, seed: 7 } } as any;
    expect(needsOverwriteConfirm(old, { ...base, seed: 7 } as any, '弘光 · 甲申年三月')).toBe(false);   // 真是同一局：续存不问
    expect(needsOverwriteConfirm(old, { ...base, seed: 8 } as any, '弘光 · 甲申年三月')).toBe(true);
    expect(needsOverwriteConfirm(old, { ...base, seed: 7, player: 'qing' } as any, '弘光 · 甲申年三月')).toBe(true);
    // 同一局隔月续存：标签变了也不该每次问（2026-12-06 代码审查 M2）
    expect(needsOverwriteConfirm(old, { ...base, seed: 7 } as any, '弘光 · 甲申年四月')).toBe(false);
  });
});

describe('P1-3 单档导入：等两处落定再报结果', () => {
  const single = () => JSON.stringify({ format: 'nanming-save', version: 1, savedAt: new Date().toISOString(), label: '导入局', state: base });
  const stub = (kv: any) => {
    const toasts: string[] = [], failed: string[] = [];
    const app: any = {
      ...savesDialog,
      kv, s: null, resolving: false, warnedVolatile: false, warnedIdb: false,
      start: (st: any) => { app.s = st; }, closeModal() {}, showTitle() {},
      saveLabel: () => '导入局', saveFailed: (w: string) => failed.push(w),
      toast: (t: string) => toasts.push(t),
    };
    return { app, toasts, failed };
  };

  it('落定成功才说「已导入并存好」', async () => {
    const kv = await openDualKV(memoryKV(), memoryAsyncKV());
    const { app, toasts } = stub(kv);
    await app.doImport(single());
    await kv.flush();
    await new Promise(r => setTimeout(r, 30));
    expect(app.s).toBeTruthy();
    expect(toasts.some(t => t.includes('已导入并存好'))).toBe(true);
  });

  it('两处都没留住：报失败，不说存好', async () => {
    const local = memoryKV();
    local.set = () => false;                                               // 浏览器存储写不进
    const mem = memoryAsyncKV();
    const idb = { ...mem, set: async () => { throw new Error('数据库写不进'); } };
    const kv = await openDualKV(local, idb);
    const { app, toasts, failed } = stub(kv);
    await app.doImport(single());
    await new Promise(r => setTimeout(r, 30));
    expect(toasts.some(t => t.includes('已导入并存好'))).toBe(false);
    expect(toasts.some(t => t.includes('没能存好')) || failed.length > 0).toBe(true);
  });
});

/* ---- 2026-12-06《近期改动多维度代码审查》高优先级回归 ---- */
import { createField, stepField, commandF, inFeature } from '../src/core/field';
import { createBattle, makeSide, type BattleState } from '../src/core/battle';

const sideOf = (name: string, troops: number, gun = 0.15, cav = 0.2) => makeSide({ faction: name, name, commander: name + '将', commanderName: name + '将',
  tong: 60, mou: 55, wai: 50, surrender: 20, mix: { inf: 1 - gun - cav, cav, gun, navy: 0 }, stratagems: 2, armies: [], garrison: false, troops, morale: 70 });
const fieldOf = (a: number, d: number, seed = 3): BattleState => createBattle({ id: 'f', kind: 'field', node: 'x', nodeName: '某地',
  terrain: 'plain', weather: 'clear', att: sideOf('攻', a), def: sideOf('守', d), seed });

describe('审查 2.3 林中开火即现形', () => {
  it('火器营在林中静候得隐，一开火就现形，敌方射得着', () => {
    const sim = createField(fieldOf(30000, 24000, 3));
    const woods = sim.features.find(f => f.kind === 'woods')!;
    const gun = sim.units.find(u => u.side === 'att' && u.kind === 'gun')!;
    const foe = sim.units.find(u => u.side === 'def' && u.kind === 'inf')!;
    gun.x = woods.x; gun.y = woods.y;
    commandF(sim, { unit: gun.id, side: 'att', order: { t: 'hold', x: gun.x, y: gun.y } });
    for (let k = 0; k < 80; k++) stepField(sim, 0.1);
    expect(inFeature(sim, gun, 'woods')).toBe(true);
    expect(gun.hidden).toBe(true);
    // 敌营开到射程内，令本营开火
    foe.x = woods.x; foe.y = woods.y - 100; foe.state = 'idle'; foe.engaged = false;
    commandF(sim, { unit: gun.id, side: 'att', order: { t: 'fire', target: foe.id } });
    for (let k = 0; k < 60 && !sim.over; k++) stepField(sim, 0.1);
    expect(gun.state).toBe('shoot');
    expect(gun.hidden).toBe(false);          // 旧写法：林中开火永远隐身，敌方打不到
  });
});

/* M1 代玩「不称臣」按结构化标记判，不再按文字猜 */
import { fixedPick } from '../src/core/proxy';
import type { Interrupt } from '../src/core/turn';
const choiceOf = (options: { label: string; desc: string; submit?: boolean }[]): Interrupt =>
  ({ type: 'choice', choice: { eventId: 'x', title: 't', text: '', options } }) as Interrupt;

describe('审查 M1 代玩择策：只避开真的称臣项', () => {
  it('叛将献城：「受其献城」说明里有「归附」，仍应取它，不该白放弃城池', () => {
    const it = choiceOf([
      { label: '受其献城', desc: '某城与守军随之归附；厚礼约 3 万两。', submit: false },
      { label: '厚礼迎之', desc: '只身来投，可以任用。', submit: false },
    ]);
    expect(fixedPick(it, true)).toMatchObject({ type: 'choice', index: 0 });
  });
  it('忠贞营：只把「受明封号」当称臣，取「议和而不受封」', () => {
    const it = choiceOf([
      { label: '受明封号，合兵抗清', desc: '改奉明室，号忠贞营。', submit: true },
      { label: '议和而不受封', desc: '与明停战，各守其地，仍以大顺为号。', submit: false },
    ]);
    expect(fixedPick(it, true)).toMatchObject({ type: 'choice', index: 1 });
  });
  it('没有任何标记时退回文字判断（老数据兼容）', () => {
    const it = choiceOf([{ label: '受抚归附', desc: '改奉某家' }, { label: '婉拒', desc: '不受' }]);
    expect(fixedPick(it, true)).toMatchObject({ type: 'choice', index: 1 });
  });
});

describe('A2-8 点按之后的假鼠标移动不算输入方式切换（2026-12-06）', () => {
  const track = () => {
    const root = { dataset: {} as Record<string, string> };
    const got: Record<string, (e: any) => void> = {};
    const doc = (globalThis as any).document;   // 本文件顶上的空壳先收起来，量完放回
    (globalThis as any).document = { documentElement: root, addEventListener: (n: string, f: any) => { got[n] = f; } };
    try { trackInput(root as any); } finally { (globalThis as any).document = doc; }
    const send = (type: string, pointerType: string, x: number, y: number) => got[type]({ type, pointerType, clientX: x, clientY: y });
    return { root, send };
  };
  it('滚动后补发在点按处的鼠标移动：仍按触屏显示', () => {
    const { root, send } = track();
    send('pointerdown', 'touch', 85, 655);
    expect(root.dataset.input).toBe('touch');
    send('pointermove', 'mouse', 85, 656);
    expect(root.dataset.input).toBe('touch');
  });
  it('鼠标真的移动：照常切回鼠标', () => {
    const { root, send } = track();
    send('pointerdown', 'touch', 85, 655);
    send('pointermove', 'mouse', 120, 655);
    expect(root.dataset.input).toBe('mouse');
  });
  it('触屏的移动不切到鼠标；鼠标按下即算', () => {
    const { root, send } = track();
    send('pointermove', 'mouse', 10, 10);
    expect(root.dataset.input).toBe('mouse');
    send('pointerdown', 'touch', 50, 50); send('pointermove', 'touch', 60, 60);
    expect(root.dataset.input).toBe('touch');
    send('pointerdown', 'mouse', 60, 60);
    expect(root.dataset.input).toBe('mouse');
  });
});
