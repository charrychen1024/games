import { describe, expect, it } from 'vitest';
import * as Scene from '../src/ui/scene';
import * as News from '../src/ui/newsFx';

describe('战果与史事动效节奏', () => {
  it('战果动画只演一次并停在最终状态', () => {
    const progress = (Scene as unknown as { sceneProgress: (mode: string, elapsed: number, loop: number, climax: number, live: boolean) => { t: number; live: boolean } }).sceneProgress;
    expect(progress('once', 1.5, 6, 3, true)).toEqual({ t: 1.5, live: true });
    expect(progress('once', 6.1, 6, 3, true)).toEqual({ t: 6, live: false });
    expect(progress('once', 0, 6, 3, false)).toEqual({ t: 6, live: false });
  });

  it('循环和静止场景保持原有语义', () => {
    const progress = (Scene as unknown as { sceneProgress: (mode: string, elapsed: number, loop: number, climax: number, live: boolean) => { t: number; live: boolean } }).sceneProgress;
    expect(progress('loop', 7, 6, 3, true)).toEqual({ t: 1, live: true });
    expect(progress('still', 7, 6, 3, false)).toEqual({ t: 3, live: false });
  });

  it('长史事卡比短卡留更多阅读时间，并设上下限', () => {
    const readMs = (News as unknown as { newsReadMs: (text: string) => number }).newsReadMs;
    const short = readMs('城破。');
    expect(short).toBe(3400);
    expect(readMs('清军分兵渡江，诸将各自整军待命，城中闻讯后争论是否出城迎敌。')).toBeGreaterThan(short);
    expect(readMs('')).toBe(3400);
    expect(readMs('史'.repeat(1000))).toBeLessThanOrEqual(8600);
  });
});
