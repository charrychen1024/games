import { describe, expect, it } from 'vitest';
import { hintFlow } from '../src/ui/flow/hint';

describe('教学完成提示', () => {
  it('明确完成、复习入口与正式经营按钮', () => {
    const content = (hintFlow as unknown as { tutorialDoneContent: () => { title: string; body: string; replay: string; primary: string; secondary: string } }).tutorialDoneContent();
    expect(content.title).toBe('教学已完成');
    expect(content.body).toContain('统一天下');
    expect(content.body).toContain('到「外交」可查看进度');
    expect(content.replay).toContain('菜单 → 玩法');
    expect(content.replay).toContain('重开地图教学');
    expect(content.replay).toContain('重看入幕');
    expect(content.replay).toContain('战斗操作');
    expect(content.primary).toBe('开始经营势力');
    expect(content.secondary).toBe('查看玩法');
  });
});
