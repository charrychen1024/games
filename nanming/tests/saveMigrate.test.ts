import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { deserialize, migrate, SAVE_VERSION, SAVE_FORMAT, pack, type Migration } from '../src/core/save';
import { createState1644 } from '../src/data/scenario1644';

const DIR = path.join(__dirname, 'fixtures', 'saves');

describe('C2-5 存档版本迁移', () => {
  it('C2-5 每个历史版本都有一份样本存档', () => {
    for (let v = 1; v <= SAVE_VERSION; v++) expect(fs.existsSync(path.join(DIR, `v${v}.json`)), `缺少 v${v}.json`).toBe(true);
  });

  it('C2-5 全部样本存档可以读取，并迁移到当前版本', () => {
    const files = fs.readdirSync(DIR).filter(f => /^v\d+\.json$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const save = deserialize(fs.readFileSync(path.join(DIR, f), 'utf8'));
      expect(save.version, f).toBe(SAVE_VERSION);
      expect(save.state.turn, f).toBeGreaterThan(0);
      expect(Object.keys(save.state.cities).length, f).toBeGreaterThan(10);
    }
  });

  it('C2-5 压缩槽位格式同样经过迁移', () => {
    const f = deserialize(pack(createState1644(), '测试'));
    expect(f.version).toBe(SAVE_VERSION);
  });

  it('C2-5 迁移按版本逐级执行，跳级的旧档依次走完每一步', () => {
    const steps: Record<number, Migration> = {
      1: f => ({ ...f, state: { ...f.state, mark: ['1→2'] } as any }),
      2: f => ({ ...f, state: { ...f.state, mark: [...(f.state as any).mark, '2→3'] } as any }),
    };
    const out: any = migrate({ format: SAVE_FORMAT, version: 1, savedAt: '', label: '', state: { turn: 0 } } as any, steps, 3);
    expect(out.version).toBe(3);
    expect(out.state.mark).toEqual(['1→2', '2→3']);
  });

  it('C2-5 缺少某一级迁移时明确报错，不读出半旧的档', () => {
    expect(() => migrate({ format: SAVE_FORMAT, version: 1, state: {} } as any, {}, 2)).toThrow(/迁移/);
  });

  it('C2-5 当前版本的存档原样返回', () => {
    const f = { format: SAVE_FORMAT, version: SAVE_VERSION, savedAt: '', label: '', state: createState1644() };
    expect(migrate(f)).toBe(f);
  });
});
