import { describe, it, expect } from 'vitest';
import { serialize, deserialize, saveMeta } from '../src/core/save';
import { createState1644 } from '../src/data/scenario1644';
import { VERSION, COMMIT, BUILT_AT, versionLabel } from '../src/ui/version';

describe('C6-4 版本号', () => {
  it('C6-4 构建时注入版本号与提交号', () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+/);
    expect(COMMIT).toMatch(/^([0-9a-f]{7,}|dev)$/);
    expect(typeof BUILT_AT).toBe('string');
    expect(versionLabel()).toContain(VERSION);
  });
  it('C6-4 存档记录写入时的版本号；没设时不写（旧格式不变），读档不受影响', () => {
    const s = createState1644();
    expect(JSON.parse(serialize(s, '甲')).app).toBeUndefined();
    saveMeta.app = '0.1.0+abc1234';
    try {
      const t = serialize(s, '甲');
      expect(JSON.parse(t).app).toBe('0.1.0+abc1234');
      expect(deserialize(t).state.turn).toBe(s.turn);
    } finally { saveMeta.app = ''; }
  });
});
