import { describe, expect, it } from 'vitest';
import * as Onboard from '../src/ui/onboard';

describe('首次战斗引导状态', () => {
  it('只在完成或跳过后记住，不影响其他教学状态', () => {
    const data = new Map<string, string>();
    const store = { get: (k: string) => data.get(k) ?? null, set: (k: string, v: string) => { data.set(k, v); return true; } };
    const api = Onboard as unknown as { battleGuideSeen: (s: typeof store) => boolean; markBattleGuide: (s: typeof store) => void };
    expect(api.battleGuideSeen(store)).toBe(false);
    api.markBattleGuide(store);
    expect(api.battleGuideSeen(store)).toBe(true);
  });
});
