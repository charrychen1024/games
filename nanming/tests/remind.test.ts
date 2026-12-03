import { describe, it, expect, afterEach } from 'vitest';
import { memoryKV } from '../src/core/save';
import { exportRemind, persistResult, isIOS, EXPORT_EVERY } from '../src/ui/flow/remind';

describe('C2-3 导出存档提醒', () => {
  it('C2-3 第一次只记起点，满 12 个月在月末提醒一次，再隔 12 个月再提', () => {
    let st = exportRemind(3, {}, 'denied');
    expect(st.due).toBe(false);
    expect(st.next.last).toBe(3);
    const seen: number[] = [];
    for (let t = 4; t <= 30; t++) { const r = exportRemind(t, st.next, 'denied'); if (r.due) seen.push(t); st = r; }
    expect(seen).toEqual([3 + EXPORT_EVERY, 3 + 2 * EXPORT_EVERY]);
  });
  it('C2-3 已获持久存储、或点过“不再提醒”，都不提', () => {
    expect(exportRemind(40, { last: 1 }, 'granted').due).toBe(false);
    expect(exportRemind(40, { last: 1, never: true }, 'denied').due).toBe(false);
    expect(exportRemind(40, { last: 1 }, null).due).toBe(true);
    expect(exportRemind(40, { last: 1 }, 'unsupported').due).toBe(true);
  });
  it('C2-3 读了更早的档：从那里重新起算，不立即提醒', () => {
    const r = exportRemind(5, { last: 30 }, 'denied');
    expect(r).toEqual({ due: false, next: { last: 5 } });
  });
  it('C2-3 持久存储结果读自存档存储里 persist.ts 写的记录', () => {
    const kv = memoryKV();
    expect(persistResult(kv)).toBeNull();
    kv.set('persist', JSON.stringify({ result: 'granted', at: 'x' }));
    expect(persistResult(kv)).toBe('granted');
    kv.set('persist', '{坏');
    expect(persistResult(kv)).toBeNull();
  });
});

describe('C2-4 iOS 添加到主屏幕', () => {
  afterEach(() => { delete (globalThis as any).NM_IOS; });
  it('C2-4 认出 iPhone、iPad（含冒充 Mac 的 iPadOS），不误认电脑与安卓', () => {
    expect(isIOS('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', 5)).toBe(true);
    expect(isIOS('Mozilla/5.0 (iPad; CPU OS 16_4 like Mac OS X)', 5)).toBe(true);
    expect(isIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605', 5)).toBe(true);
    expect(isIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605', 0)).toBe(false);
    expect(isIOS('Mozilla/5.0 (Linux; Android 14) Chrome/120', 5)).toBe(false);
  });
});
