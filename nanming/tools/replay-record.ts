/* 录统一回放（规格 B2-3“有路可走”）：npx tsx tools/replay-record.ts <势力> [起始种子=1] [局数=200]
 * 先找 tools/difficulty.ts 留下的代玩统一记录（test-results/difficulty-unified/），没有再逐个种子代玩，找到第一局统一的，
 * 存为 tests/replays/<势力>.json（种子与逐月命令）。规则改动使旧回放不再统一时，用它重录。 */
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createGame } from '../src/data/scenario1644';
import { runMonthWith } from '../src/core/proxy';
import type { Order } from '../src/core/types';

const faction = process.argv[2];
if (!faction) { console.error('用法：npx tsx tools/replay-record.ts <势力> [起始种子] [局数]'); process.exit(1); }
const from = Number(process.argv[3] ?? 1), count = Number(process.argv[4] ?? 200);

/** 按记录重放，返回结局与统一之月 */
function replay(seed: number, orders: Order[][]) {
  let s = createGame(faction, seed);
  for (const os of orders) { if (s.ended) break; s = runMonthWith(s, false, os).state; }
  return s;
}
function save(seed: number, orders: Order[][]) {
  const s = replay(seed, orders);
  if (s.ended?.kind !== 'unified') return false;
  mkdirSync('tests/replays', { recursive: true });
  writeFileSync(`tests/replays/${faction}.json`, JSON.stringify({ faction, status: 'unified', seed, how: '代玩电脑（tools/replay-record.ts）', unifiedTurn: s.turn, orders: orders.slice(0, s.turn + 1) }));
  console.log(`已存 tests/replays/${faction}.json：种子 ${seed}，第 ${s.turn} 月统一`);
  return true;
}

const dir = 'test-results/difficulty-unified';
const found = existsSync(dir) ? readdirSync(dir).filter(n => n.startsWith(faction + '-')).map(n => JSON.parse(readFileSync(`${dir}/${n}`, 'utf8')) as { seed: number; endTurn: number; orders: Order[][] }).sort((a, b) => a.endTurn - b.endTurn) : [];
if (!found.some(r => save(r.seed, r.orders))) {
  let ok = false;
  for (let seed = from; seed < from + count && !ok; seed++) {
    let s = createGame(faction, seed);
    const log: Order[][] = [];
    while (!s.ended) { const r = runMonthWith(s, true); log.push(r.orders); s = r.state; }
    console.log(`种子 ${seed}：${s.ended.kind}`);
    if (s.ended.kind === 'unified') ok = save(seed, log);
  }
  if (!ok) { console.log(`${faction}：${count} 局代玩无一统一`); process.exit(2); }
}
