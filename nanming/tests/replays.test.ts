/* 规格 B2-3“有路可走” / B-V6：每家一份回放记录，放在 tests/replays/<势力>.json。
 * - 已有统一记录（status: 'unified'）：按记录的种子与逐月命令重放到统一那一月，断言达成统一、月份不差。
 * - 尚无统一记录（status: 'unreached'）：文件写明原因与目前最好的一局；测试照样执行，核对记录完整，并在测试名里写明“尚无统一记录”。
 * 规则改动使回放不再统一时，用 tools/replay-record.ts 重录，并在规格 B 的变更记录里写明原因。 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createGame } from '../src/data/scenario1644';
import { runMonthWith } from '../src/core/proxy';
import type { Order } from '../src/core/types';

const FACTIONS = ['hongguang', 'qing', 'shun', 'xi', 'zheng'];
type Rec =
  | { faction: string; status: 'unified'; seed: number; unifiedTurn: number; how: string; orders: Order[][] }
  | { faction: string; status: 'unreached'; reason: string; best: { seed: number; peakCities: number; victoryCities: number; startCities: number } };
const load = (f: string) => JSON.parse(readFileSync(new URL(`./replays/${f}.json`, import.meta.url), 'utf8')) as Rec;

describe('B-V6 统一回放', () => {
  for (const f of FACTIONS) {
    const r = load(f);   // 文件缺失即报错：每家都必须有记录
    if (r.status === 'unified') {
      it(`B-V6 ${f}：种子 ${r.seed} 按记录的逐月命令重放，第 ${r.unifiedTurn} 月统一`, () => {
        let s = createGame(r.faction, r.seed);
        for (const os of r.orders) { if (s.ended) break; s = runMonthWith(s, false, os).state; }
        expect(s.ended?.kind, `${f} 种子 ${r.seed}：${s.ended?.text ?? '未终局'}`).toBe('unified');
        expect(s.turn).toBe(r.unifiedTurn);
      }, 180_000);
    } else {
      it(`B-V6 ${f}：尚无统一记录——${r.reason}`, () => {
        expect(r.faction).toBe(f);
        expect(r.reason.length).toBeGreaterThan(10);
        expect(r.best.peakCities).toBeLessThan(r.best.victoryCities);
        expect(r.best.seed).toBeGreaterThan(0);
      });
    }
  }
});
