import { describe, it, expect } from 'vitest';
import { memoryKV, saveTo, loadFrom, serialize } from '../src/core/save';
import { createState1644 } from '../src/data/scenario1644';
import { recordError, errorLog, errorText, ERR_MAX } from '../src/ui/errors';
import { bundleSaves, importSaveText, BUNDLE_FORMAT } from '../src/ui/storage';

describe('C6-3 错误记录', () => {
  it('C6-3 记下消息、时刻、版本号与出处，只留最近 20 条', () => {
    const kv = memoryKV();
    for (let i = 0; i < 25; i++) recordError(kv, new Error('坏了 ' + i), 'error');
    const log = errorLog(kv);
    expect(log.length).toBe(ERR_MAX);
    expect(log[0].msg).toBe('坏了 5');
    expect(log.at(-1)!.msg).toBe('坏了 24');
    expect(log.at(-1)!.ver).toMatch(/\+/);
    expect(log.at(-1)!.stack).toBeTruthy();
    expect(log.at(-1)!.where).toBe('error');
  });
  it('C6-3 字符串、对象也能记；浏览器的无害提示不记', () => {
    const kv = memoryKV();
    expect(recordError(kv, 'x 未定义')?.msg).toBe('x 未定义');
    expect(recordError(kv, { code: 3 })?.msg).toBe('{"code":3}');
    expect(recordError(kv, new Error('ResizeObserver loop limit exceeded'))).toBeNull();
    expect(errorLog(kv).length).toBe(2);
  });
  it('C6-3 记录损坏时当作空', () => {
    const kv = memoryKV(); kv.set('errors', '{坏');
    expect(errorLog(kv)).toEqual([]);
    recordError(kv, new Error('甲'));
    expect(errorLog(kv).length).toBe(1);
  });
  it('C6-2 复制的文字含版本、浏览器与每条记录', () => {
    const kv = memoryKV();
    recordError(kv, new Error('甲'), 'promise');
    const t = errorText(errorLog(kv), 'TestUA/1');
    expect(t).toMatch(/^南明 /);
    expect(t).toContain('TestUA/1');
    expect(t).toContain('甲');
    expect(t).toContain('@promise');
  });
});

describe('C2-6 存档打包导出、导入', () => {
  const s = createState1644();
  it('C2-6 全部存档打成一个文件，导入到新站后各槽可读', async () => {
    const old = memoryKV();
    saveTo(old, 'auto', { ...s, turn: 9 }, '自动');
    saveTo(old, '2', { ...s, turn: 4 }, '二');
    const text = bundleSaves(old, '0.1.0+abc')!;
    expect(JSON.parse(text).format).toBe(BUNDLE_FORMAT);
    const neu = memoryKV();
    const r = await importSaveText(neu, text);
    expect(r).toMatchObject({ kind: 'bundle', slots: ['auto', '2'], failed: [] });
    expect(loadFrom(neu, 'auto')?.state.turn).toBe(9);
    expect(loadFrom(neu, '2')?.state.turn).toBe(4);
  });
  it('C2-6 没有存档时不出文件；坏槽跳过，其余照常导入', async () => {
    expect(bundleSaves(memoryKV())).toBeNull();
    const old = memoryKV(); saveTo(old, '1', s, '一');
    const b = JSON.parse(bundleSaves(old)!); b.slots['3'] = 'LZ1:坏';
    const neu = memoryKV();
    expect(await importSaveText(neu, JSON.stringify(b))).toMatchObject({ kind: 'bundle', slots: ['1'], failed: ['3'] });
    expect(neu.get('slot:3')).toBeNull();
  });
  it('C2-6 单个存档文件照旧当作一份存档读入', async () => {
    const r = await importSaveText(memoryKV(), serialize({ ...s, turn: 6 }, '单'));
    expect(r.kind).toBe('single');
    if (r.kind === 'single') expect(r.file.state.turn).toBe(6);
    await expect(importSaveText(memoryKV(), '{"x":1}')).rejects.toThrow();
  });
});
