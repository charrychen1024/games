import { describe, it, expect, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { memoryKV, saveTo, loadFrom, serialize, type KV } from '../src/core/save';
import { createState1644 } from '../src/data/scenario1644';
import { openDualKV, memoryAsyncKV, idbKV, openPersistentKV, stamp, requestPersist, persistState } from '../src/ui/persist';
import { bundleSaves } from '../src/ui/storage';

const base = createState1644();
/** 指定写入时刻与回合的存档文本 */
const save = (savedAt: string, turn: number) => JSON.stringify({ ...JSON.parse(serialize({ ...base, turn }, '测试')), savedAt });

describe('C2-1 存档双写', () => {
  it('C2-1 写入同时进 localStorage 与 IndexedDB', async () => {
    const local = memoryKV(), idb = memoryAsyncKV();
    const kv = await openDualKV(local, idb);
    expect(saveTo(kv, '1', base, '甲')).toBe(true);
    await kv.flush();
    expect(local.get('slot:1')).toBeTruthy();
    expect(idb.map.get('slot:1')).toBe(local.get('slot:1'));
    kv.remove('slot:1'); await kv.flush();
    expect(local.get('slot:1')).toBeNull();
    expect(idb.map.has('slot:1')).toBe(false);
  });

  it('C2-1 删除时 local 已清空但 IndexedDB 失败：settle 为假，当前会话回退可读旧档', async () => {
    const local = memoryKV(), mem = memoryAsyncKV();
    let idbBad = false;
    const idb = { ...mem, remove: async (k: string) => { if (idbBad) throw new Error('删除失败'); await mem.remove(k); } };
    const kv = await openDualKV(local, idb);
    saveTo(kv, '2', { ...base, turn: 3 }, '旧');
    await kv.flush();
    const raw = kv.get('slot:2');
    idbBad = true;
    kv.remove('slot:2');
    expect(await kv.settle('slot:2')).toBe(false);
    expect(local.get('slot:2')).toBeNull();
    expect(idb.map.get('slot:2')).toBe(raw);
    expect(kv.get('slot:2')).toBe(raw);
    expect(loadFrom(kv, '2')?.state.turn).toBe(3);
    expect(JSON.parse(bundleSaves(kv)!).slots['2']).toBe(raw);
  });

  it('C2-1 local 删除被静默拒绝时，即使 IndexedDB 删除成功也 settle 为假并保留可读旧档', async () => {
    const m = memoryKV();
    saveTo(m, '2', { ...base, turn: 3 }, '旧');
    const local = { ...m, remove: () => {} };
    const kv = await openDualKV(local, memoryAsyncKV());
    await kv.flush();
    const raw = local.get('slot:2');
    kv.remove('slot:2');
    expect(await kv.settle('slot:2')).toBe(false);
    expect(kv.get('slot:2')).toBe(raw);
    expect(loadFrom(kv, '2')?.state.turn).toBe(3);
  });

  it('C2-1 删除排队后立刻写入新档：较早的删除失败不得回滚掉较新的成功写入', async () => {
    const local = memoryKV(), mem = memoryAsyncKV();
    let rejectRemove: ((e: Error) => void) | undefined;
    const idb = { ...mem, remove: async () => new Promise<void>((_, no) => { rejectRemove = no; }) };
    const kv = await openDualKV(local, idb);
    saveTo(kv, '2', { ...base, turn: 3 }, '旧');
    await kv.flush();
    kv.remove('slot:2');
    saveTo(kv, '2', { ...base, turn: 4 }, '新');
    const settled = kv.settle('slot:2');
    await vi.waitFor(() => { expect(rejectRemove).toBeTypeOf('function'); });
    rejectRemove!(new Error('删除失败'));
    expect(await settled).toBe(true);
    expect(loadFrom(kv, '2')?.state.turn).toBe(4);
    expect(loadFrom({ ...memoryKV(), get: k => idb.map.get(k) ?? null }, '2')?.state.turn).toBe(4);
  });

  it('C2-1 清空 localStorage 后从 IndexedDB 恢复', async () => {
    const idb = memoryAsyncKV({ 'slot:auto': save('2026-01-01T00:00:00Z', 7) });
    const local = memoryKV();
    const kv = await openDualKV(local, idb);
    expect(kv.restored).toEqual(['slot:auto']);
    expect(loadFrom(kv, 'auto')?.state.turn).toBe(7);
    expect(local.get('slot:auto')).toBe(idb.map.get('slot:auto'));
  });

  it('C2-1 启动时已确认的 IndexedDB 旧档，在 local 恢复失败且随后连写失败时仍可读、可导出', async () => {
    const old = save('2026-01-01T00:00:00Z', 7);
    const local: KV = { ...memoryKV(), set: () => false };
    const mem = memoryAsyncKV({ 'slot:auto': old });
    let idbBad = false;
    const idb = { ...mem, set: async (k: string, v: string) => { if (idbBad) throw new Error('配额已满'); await mem.set(k, v); } };
    const kv = await openDualKV(local, idb);
    expect(loadFrom(kv, 'auto')?.state.turn).toBe(7);
    idbBad = true;
    saveTo(kv, 'auto', { ...base, turn: 8 }, '未存住 B');
    saveTo(kv, 'auto', { ...base, turn: 9 }, '未存住 C');
    expect(await kv.settle('slot:auto')).toBe(false);
    expect(loadFrom(kv, 'auto')?.state.turn).toBe(7);
    expect(JSON.parse(bundleSaves(kv)!).slots.auto).toBe(old);
    expect(idb.map.get('slot:auto')).toBe(old);
  });

  it('C2-1 清空 IndexedDB 后由 localStorage 补回', async () => {
    const local = memoryKV(); local.set('slot:2', save('2026-01-01T00:00:00Z', 3));
    const idb = memoryAsyncKV();
    await openDualKV(local, idb);
    expect(idb.map.get('slot:2')).toBe(local.get('slot:2'));
  });

  it('C2-1 两处都在而不同：取 savedAt 较新的一份', async () => {
    const older = save('2026-01-01T00:00:00Z', 3), newer = save('2026-02-01T00:00:00Z', 9);
    const l1 = memoryKV(); l1.set('slot:1', older);
    const i1 = memoryAsyncKV({ 'slot:1': newer });
    expect(loadFrom(await openDualKV(l1, i1), '1')?.state.turn).toBe(9);
    expect(l1.get('slot:1')).toBe(newer);
    const l2 = memoryKV(); l2.set('slot:1', newer);
    const i2 = memoryAsyncKV({ 'slot:1': older });
    expect(loadFrom(await openDualKV(l2, i2), '1')?.state.turn).toBe(9);
    expect(i2.map.get('slot:1')).toBe(newer);
  });

  it('C2-1 一处损坏时用另一处恢复', async () => {
    const good = save('2026-01-01T00:00:00Z', 5);
    const l1 = memoryKV(); l1.set('slot:3', 'LZ1:坏了');
    expect(loadFrom(await openDualKV(l1, memoryAsyncKV({ 'slot:3': good })), '3')?.state.turn).toBe(5);
    const l2 = memoryKV(); l2.set('slot:3', good);
    const i2 = memoryAsyncKV({ 'slot:3': '{"format":"nanming-save"' });
    expect(loadFrom(await openDualKV(l2, i2), '3')?.state.turn).toBe(5);
    expect(i2.map.get('slot:3')).toBe(good);
  });

  it('C2-1 非存档键以 localStorage 为准', async () => {
    const local = memoryKV(); local.set('settings', 'L');
    const idb = memoryAsyncKV({ settings: 'I' });
    expect((await openDualKV(local, idb)).get('settings')).toBe('L');
    expect(idb.map.get('settings')).toBe('L');
  });

  it('C2-1 localStorage 写满时 IndexedDB 收下，读到的是新档而不是旧档', async () => {
    const m = memoryKV();
    let full = false;
    const local: KV = { ...m, set: (k, v) => full ? false : m.set(k, v) };
    const idb = memoryAsyncKV();
    const kv = await openDualKV(local, idb);
    saveTo(kv, '1', { ...base, turn: 1 }, '旧');
    full = true;
    expect(saveTo(kv, '1', { ...base, turn: 2 }, '新')).toBe(true);
    expect(loadFrom(kv, '1')?.state.turn).toBe(2);
    await kv.flush();
    expect(loadFrom({ ...memoryKV(), get: k => idb.map.get(k) ?? null }, '1')?.state.turn).toBe(2);
  });

  it('C2-1 settle：写入后确认是否真的留住了（localStorage 写满且 IndexedDB 也失败时为假，读回旧档）', async () => {
    const m = memoryKV();
    let full = false, idbBad = false;
    const local: KV = { ...m, set: (k, v) => full ? false : m.set(k, v) };
    const mem = memoryAsyncKV();
    const idb = { ...mem, set: async (k: string, v: string) => { if (idbBad) throw new Error('配额已满'); await mem.set(k, v); } };
    const kv = await openDualKV(local, idb);
    saveTo(kv, '1', { ...base, turn: 1 }, '旧');
    expect(await kv.settle('slot:1')).toBe(true);
    full = true;
    saveTo(kv, '1', { ...base, turn: 2 }, '新');
    expect(await kv.settle('slot:1')).toBe(true);          // IndexedDB 收下了
    idbBad = true;
    saveTo(kv, '1', { ...base, turn: 3 }, '更新');
    expect(await kv.settle('slot:1')).toBe(false);         // 两处都没留住
    expect(loadFrom(kv, '1')?.state.turn).toBe(2);          // 读到的是确实留住的那份
  });

  it('C2-1 连写同一槽、不等落定且两笔都失败：读回原有的 A，而不是从未存住的 B（2026-12-04 多端审查问题 4）', async () => {
    const m = memoryKV();
    let full = false;
    const local: KV = { ...m, set: (k, v) => full ? false : m.set(k, v) };
    const mem = memoryAsyncKV();
    let idbBad = false;
    const idb = { ...mem, set: async (k: string, v: string) => { if (idbBad) throw new Error('配额已满'); await mem.set(k, v); } };
    const kv = await openDualKV(local, idb);
    saveTo(kv, '1', { ...base, turn: 1 }, 'A');
    await kv.flush();
    full = true; idbBad = true;
    saveTo(kv, '1', { ...base, turn: 2 }, 'B');
    saveTo(kv, '1', { ...base, turn: 3 }, 'C');
    expect(await kv.settle('slot:1')).toBe(false);
    expect(loadFrom(kv, '1')?.state.turn).toBe(1);
  });

  it('C2-1 连写同一槽：先成功后失败，读回最后成功的一份', async () => {
    const m = memoryKV();
    const local: KV = { ...m, set: () => false };   // localStorage 一直写满
    const mem = memoryAsyncKV();
    let n = 0;
    const idb = { ...mem, set: async (k: string, v: string) => { if (++n > 1) throw new Error('配额已满'); await mem.set(k, v); } };
    const kv = await openDualKV(local, idb);
    saveTo(kv, '1', { ...base, turn: 2 }, 'B');
    saveTo(kv, '1', { ...base, turn: 3 }, 'C');
    expect(await kv.settle('slot:1')).toBe(false);
    expect(loadFrom(kv, '1')?.state.turn).toBe(2);
  });

  it('C2-1 IndexedDB 不可用时退化为只写 localStorage，volatile 随 localStorage', async () => {
    const kv = await openDualKV(Object.assign(memoryKV(), { volatile: true }), null);
    expect(kv.volatile).toBe(true);
    expect(saveTo(kv, 'auto', base, '甲')).toBe(true);
    expect(loadFrom(kv, 'auto')).not.toBeNull();
    expect((await openDualKV(Object.assign(memoryKV(), { volatile: true }), memoryAsyncKV())).volatile).toBe(false);
  });

  it('C2-1 IndexedDB 写入出错不影响游戏，记下错误', async () => {
    const idb = { ...memoryAsyncKV(), set: async () => { throw new Error('配额已满'); } };
    const kv = await openDualKV(memoryKV(), idb);
    expect(saveTo(kv, '1', base, '甲')).toBe(true);
    await kv.flush();
    expect(String(kv.lastError)).toMatch(/配额/);
    expect(loadFrom(kv, '1')).not.toBeNull();
  });

  it('C2-1 stamp：存档槽取 savedAt，损坏为 -Infinity，其他键不比较', () => {
    expect(stamp('slot:1', save('2026-01-01T00:00:00Z', 1))).toBe(Date.parse('2026-01-01T00:00:00Z'));
    expect(stamp('slot:1', 'xx')).toBe(-Infinity);
    expect(stamp('settings', 'xx')).toBeNull();
  });

  it('C2-1 真实 IndexedDB 接口（fake-indexeddb）：刷新后清掉 localStorage 仍能读回', async () => {
    const factory = new IDBFactory();
    const ls1 = memoryKV();
    const a = await openDualKV(ls1, await idbKV('nm-test', factory));
    saveTo(a, 'auto', { ...base, turn: 11 }, '甲');
    await a.flush();
    // “刷新”：localStorage 被系统清掉，IndexedDB 还在
    const b = await openDualKV(memoryKV(), await idbKV('nm-test', factory));
    expect(b.restored).toContain('slot:auto');
    expect(loadFrom(b, 'auto')?.state.turn).toBe(11);
    vi.stubGlobal('indexedDB', factory);
    expect(loadFrom(await openPersistentKV(memoryKV(), 'nm-test'), 'auto')?.state.turn).toBe(11);
    vi.unstubAllGlobals();
  });

  it('C2-1 没有 IndexedDB 时 idbKV 返回 null', async () => {
    expect(await idbKV('x', undefined)).toBeNull();
  });
});

describe('C2-2 持久存储', () => {
  const storage = (persisted: boolean, grant: boolean) => ({ persisted: vi.fn(async () => persisted), persist: vi.fn(async () => grant) }) as unknown as StorageManager;

  it('C2-2 首次申请并记录结果，之后不再重复申请', async () => {
    const kv = memoryKV(), st = storage(false, true);
    expect(persistState(kv)).toBeNull();
    expect(await requestPersist(kv, st)).toBe('granted');
    expect(persistState(kv)?.result).toBe('granted');
    expect(await requestPersist(kv, st)).toBe('granted');
    expect(st.persist).toHaveBeenCalledTimes(1);
  });

  it('C2-2 被拒绝与不支持都记录下来，供“导出存档”提醒判断', async () => {
    const k1 = memoryKV();
    expect(await requestPersist(k1, storage(false, false))).toBe('denied');
    expect(persistState(k1)?.result).toBe('denied');
    const k2 = memoryKV();
    expect(await requestPersist(k2, undefined)).toBe('unsupported');
    expect(persistState(k2)?.result).toBe('unsupported');
  });

  it('C2-2 force 时重新申请（如添加到主屏幕之后）', async () => {
    const kv = memoryKV();
    await requestPersist(kv, storage(false, false));
    expect(await requestPersist(kv, storage(false, true), true)).toBe('granted');
  });

  it('C2-2 已经是持久存储时不再弹申请', async () => {
    const kv = memoryKV(), st = storage(true, false);
    expect(await requestPersist(kv, st)).toBe('granted');
    expect(st.persist).not.toHaveBeenCalled();
  });
});
