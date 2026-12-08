import { describe, expect, it } from 'vitest';
import { createGame } from '../src/data/scenario1644';
import { runMonthAuto } from '../src/core/turn';
import { monthSummary, orderHit } from '../src/core/summary';
import type { Order } from '../src/core/types';

const firstPolicy: Order[] = [{ id: 'first-policy', kind: 'policy', node: 'nanjing', policy: 'agri' }];

describe('首令—结果：本月新方针必须算玩家的命令', () => {
  it('首月只下劝农：总结和 orderHit 都指出南京的效果', () => {
    const before = createGame('hongguang', 93673);
    const after = runMonthAuto(before, firstPolicy);
    const hit = orderHit(after, 0, 'hongguang', firstPolicy);
    expect(hit).not.toBeNull();
    expect(hit?.node).toBe('nanjing');
    expect(hit?.field).toBe('agri');
    expect(hit?.delta).toBeGreaterThan(0);
    expect(monthSummary(before, after, 'hongguang', firstPolicy).hit?.node).toBe('nanjing');
  });

  it('没有新命令时，持续旧方针不能冒充本月新命令', () => {
    const before = createGame('hongguang', 93673);
    const after = runMonthAuto(before, firstPolicy);
    const second = runMonthAuto(after, []);
    expect(second.cities.nanjing.policy).toBe('agri');
    expect(orderHit(second, 1, 'hongguang', [])).toBeNull();
    expect(monthSummary(after, second, 'hongguang', []).hit).toBeNull();
  });
});
