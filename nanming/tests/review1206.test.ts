/* 2026-12-06《UI方案落实独立复核》优先项的行为回归：
 * P1-3 单档导入等落定再说「存好」；P1-4 手动栏任何覆盖都问一句、都留「上一份」。 */
import { describe, it, expect } from 'vitest';
import { memoryKV, serialize, loadFrom } from '../src/core/save';
import { openDualKV, memoryAsyncKV } from '../src/ui/persist';
import { createState1644 } from '../src/data/scenario1644';
import { savesDialog, needsOverwriteConfirm } from '../src/ui/dialogs/saves';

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
    expect(needsOverwriteConfirm(old, { ...base, seed: 7 } as any, '弘光 · 甲申年四月')).toBe(true);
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
