/* 规格 B2-3“有路可走” / B-V6：每家一份统一回放（种子与逐月命令），重放到统一那一月，断言达成统一。
 * 规则改动使回放不再统一时，用 tools/replay-record.ts 重录，并在规格 B 的变更记录里写明原因。 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { createGame } from '../src/data/scenario1644';
import { runMonthWith } from '../src/core/proxy';
import type { Order } from '../src/core/types';

const FACTIONS = ['hongguang', 'qing', 'shun', 'xi', 'zheng'];
const file = (f: string) => new URL(`./replays/${f}.json`, import.meta.url);

describe('B-V6 统一回放', () => {
  for (const f of FACTIONS) {
    const has = existsSync(file(f));
    it.skipIf(!has)(`B-V6 ${f}：按记录的逐月命令重放，达成统一`, () => {
      const r = JSON.parse(readFileSync(file(f), 'utf8')) as { faction: string; seed: number; unifiedTurn: number; orders: Order[][] };
      let s = createGame(r.faction, r.seed);
      for (const os of r.orders) { if (s.ended) break; s = runMonthWith(s, false, os).state; }
      expect(s.ended?.kind, `${f} 种子 ${r.seed}：${s.ended?.text ?? '未终局'}`).toBe('unified');
      expect(s.turn).toBe(r.unifiedTurn);
    }, 120_000);
  }
});
