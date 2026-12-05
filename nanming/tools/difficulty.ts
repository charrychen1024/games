/* 难度测量（规格 B2-1c / B2-2）：每家 N 局，“放任”（玩家不下令）与“代玩”（电脑按玩家的规矩替玩家下令）各跑一遍。
 * 用法：npx tsx tools/difficulty.ts [--n=100] [--factions=hongguang,qing,...] [--mode=both|idle|proxy] [--until=1650] [--workers=9] [--seed0=1]
 *   --until=YEAR  快速档：只跑到该年年末（统一率、中位存活年按实际跑到的年份计，未覆灭者记为该年）
 * 输出 test-results/difficulty.json 与五家对照表；代玩统一的局另存逐月命令到 test-results/difficulty-unified/。 */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createGame } from '../src/data/scenario1644';
import { runMonthWith } from '../src/core/proxy';
import { citiesOf } from '../src/core/state';
import { TOTAL_TURNS, turnOf, lunarOf } from '../src/core/calendar';
import type { Order } from '../src/core/types';

export const FACTIONS = ['hongguang', 'qing', 'shun', 'xi', 'zheng'];
const NAME: Record<string, string> = { hongguang: '弘光', qing: '大清', shun: '大顺', xi: '张献忠部', zheng: '郑氏' };

interface Job { faction: string; seed: number; proxy: boolean; until?: number }
interface Game { faction: string; seed: number; proxy: boolean; alive46: boolean; capital46: boolean; fellTurn: number | null; unified: boolean; crisisTurn: number | null; endTurn: number; cityMonths: number; endCities: number; peakCities: number; startCities: number; end: string; error?: string; ms: number }

/** 跑一局：返回指标原始值；代玩统一时附逐月命令 */
export function playOne(job: Job): Game & { orders?: Order[][] } {
  const t0 = Date.now();
  let s = createGame(job.faction, job.seed);
  const cap = s.factions[job.faction].capital;
  const start = citiesOf(s, s.player).length;
  const t46 = turnOf(1646, 12), stop = job.until ? Math.min(TOTAL_TURNS, turnOf(job.until, 12) + 1) : TOTAL_TURNS;
  const g: Game = { faction: job.faction, seed: job.seed, proxy: job.proxy, alive46: false, capital46: false, fellTurn: null, unified: false, crisisTurn: null, endTurn: 0, end: '', ms: 0, cityMonths: 0, endCities: 0, peakCities: start, startCities: start };
  const log: Order[][] = [];
  try {
    while (!s.ended && s.turn < stop) {
      const turn = s.turn;
      const r = runMonthWith(s, job.proxy);
      log.push(r.orders);
      s = r.state;
      const n = s.factions[s.player]?.defunct ? 0 : citiesOf(s, s.player).length;
      if (g.crisisTurn === null && n <= start * 0.7) g.crisisTurn = turn;
      g.cityMonths += n; g.endCities = n; g.peakCities = Math.max(g.peakCities, n);
      if (turn === t46) { g.alive46 = n > 0; g.capital46 = s.cities[cap]?.controller === s.player; }
    }
  } catch (e) { g.error = String((e as Error)?.stack ?? e).slice(0, 400); }
  g.endTurn = s.turn;
  g.end = s.ended?.kind ?? 'running';
  if (s.ended?.kind === 'fallen' || s.ended?.kind === 'subject') g.fellTurn = s.turn;
  g.unified = s.ended?.kind === 'unified';
  g.ms = Date.now() - t0;
  return g.unified && job.proxy ? { ...g, orders: log } : g;
}

const median = (xs: number[]) => { if (!xs.length) return NaN; const a = [...xs].sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const pct = (xs: boolean[]) => xs.length ? Math.round(xs.filter(Boolean).length / xs.length * 1000) / 10 : NaN;
const yearOf = (turn: number) => lunarOf(Math.min(turn, TOTAL_TURNS - 1)).year;

/** B2-2 六项指标（操作收益另算） */
export function metrics(gs: Game[], lastYear = 1662) {
  return {
    n: gs.length,
    survive2y: pct(gs.map(g => g.alive46)),
    capital2y: pct(gs.map(g => g.capital46)),
    medianFallYear: median(gs.map(g => g.fellTurn === null ? lastYear : yearOf(g.fellTurn))),
    unifyRate: pct(gs.map(g => g.unified)),
    crisisMonth: median(gs.map(g => g.crisisTurn ?? TOTAL_TURNS)),
    fall6m: pct(gs.map(g => g.fellTurn !== null && g.fellTurn <= 6)),
    // 补充指标（B2 第一轮后增设）：城年 = 逐月城数之和 / 12，按开局城数折算；终局城数中位
    cityYears: Math.round(median(gs.map(g => g.cityMonths / 12 / Math.max(1, g.startCities))) * 10) / 10,
    endCities: median(gs.map(g => g.endCities)),
    grow: pct(gs.map(g => g.endCities > g.startCities)),
    // 绝对口径（2026-12-05 审查）：原 grow 以开局城数为基准，大西 1 城起、弘光 31 城起，
    // 「终局比开局多」对两家完全不是一回事，五家星级因此不可比。改用统一的绝对城数门槛。
    hold30: pct(gs.map(g => g.endCities >= 30)),
    hold60: pct(gs.map(g => g.endCities >= 60)),
    cityYearsAbs: Math.round(median(gs.map(g => g.cityMonths / 12)) * 10) / 10,
    errors: gs.filter(g => g.error).length,
    avgMs: Math.round(gs.reduce((n, g) => n + g.ms, 0) / Math.max(1, gs.length)),
  };
}
type M = ReturnType<typeof metrics>;

/** B2-3 档位（2026-12-05 第二次修订，按当日五家各 20 局代玩实测定标）：
 *  扩张改用**绝对城数**门槛 hold30（终局≥30 城的局数占比），五家可比——旧 grow 以开局城数为基准，
 *  大西 1 城起、弘光 31 城起，「终局比开局多」对两家不是一回事。
 *  ★ 两年存活≥95%、中位存活到剧本终了、hold30≥50%（实测大清 55%）；
 *  ★★ 两年存活≥95%、中位存活年≥1660、hold30≥20%；
 *  ★★★ 两年存活≥90%、中位存活年≥1658、都城保有≥75%（实测大西 1659／85%）；
 *  ★★★★ 两年存活≥80%、中位存活年≥1654、都城保有≥60%（实测弘光 1655／90%；大顺都城仅 40%，落到五星）；
 *  其余 ★★★★★（实测大顺首危机第 6 月、郑氏中位 1653.5）。统一率≥1% 时再按原表取较易的一档。 */
export function starsOf(m: M): number {
  let st = 5;
  if (m.survive2y >= 80 && m.medianFallYear >= 1654 && m.capital2y >= 60) st = 4;
  if (m.survive2y >= 90 && m.medianFallYear >= 1658 && m.capital2y >= 75) st = 3;
  if (m.survive2y >= 95 && m.medianFallYear >= 1660 && m.hold30 >= 20) st = 2;
  if (m.survive2y >= 95 && m.medianFallYear >= 1662 && m.hold30 >= 50) st = 1;
  const byUni = m.unifyRate >= 30 ? 1 : m.unifyRate >= 15 ? 2 : m.unifyRate >= 5 ? 3 : m.unifyRate >= 1 ? 4 : 5;
  return Math.min(st, byUni);
}

function arg(name: string, def: string): string {
  const a = process.argv.find(x => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : def;
}

async function main() {
  const n = Number(arg('n', '100')), seed0 = Number(arg('seed0', '1'));
  const factions = arg('factions', FACTIONS.join(',')).split(',');
  const mode = arg('mode', 'both');
  const until = arg('until', '') ? Number(arg('until', '')) : undefined;
  const workers = Math.max(1, Number(arg('workers', String(Math.max(1, cpus().length - 1)))));
  const jobs: Job[] = [];
  for (const proxy of mode === 'both' ? [true, false] : [mode === 'proxy'])
    for (const faction of factions) for (let i = 0; i < n; i++) jobs.push({ faction, seed: seed0 + i, proxy, until });
  const games: Game[] = [];
  const t0 = Date.now();
  mkdirSync('test-results/difficulty-unified', { recursive: true });
  let next = 0, done = 0;
  await new Promise<void>((resolve, reject) => {
    let live = 0;
    const spawn = () => {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: {}, execArgv: ['--import', 'tsx'] });
      live++;
      const feed = () => { if (next < jobs.length) w.postMessage(jobs[next++]); else w.postMessage(null); };
      w.on('message', (g: Game & { orders?: Order[][] }) => {
        if (g.orders) writeFileSync(`test-results/difficulty-unified/${g.faction}-${g.seed}.json`, JSON.stringify({ faction: g.faction, seed: g.seed, endTurn: g.endTurn, orders: g.orders }));
        delete g.orders;
        games.push(g);
        done++;
        if (done % 20 === 0 || done === jobs.length) process.stderr.write(`  ${done}/${jobs.length}  ${Math.round((Date.now() - t0) / 1000)}s\n`);
        feed();
      });
      w.on('error', reject);
      w.on('exit', () => { if (--live === 0) resolve(); });
      feed();
    };
    for (let i = 0; i < Math.min(workers, jobs.length); i++) spawn();
  });
  const lastYear = until ?? 1662;
  const out: Record<string, { idle?: M; proxy?: M; gain?: { years: number; unify: number; cityYears: number }; stars?: number }> = {};
  for (const f of factions) {
    const pick = (p: boolean) => games.filter(g => g.faction === f && g.proxy === p).sort((a, b) => a.seed - b.seed);
    const r: (typeof out)[string] = {};
    if (pick(false).length) r.idle = metrics(pick(false), lastYear);
    if (pick(true).length) { r.proxy = metrics(pick(true), lastYear); r.stars = starsOf(r.proxy); }
    if (r.idle && r.proxy) r.gain = { years: r.proxy.medianFallYear - r.idle.medianFallYear, unify: Math.round((r.proxy.unifyRate - r.idle.unifyRate) * 10) / 10, cityYears: Math.round((r.proxy.cityYears - r.idle.cityYears) * 10) / 10 };
    out[f] = r;
  }
  let commit = '';
  try { commit = execSync('git rev-parse --short HEAD').toString().trim(); } catch { /* 无 git */ }
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/difficulty.json', JSON.stringify({ date: new Date().toISOString(), commit, n, seed0, until: until ?? null, seconds: Math.round((Date.now() - t0) / 1000), factions: out, games }, null, 1));
  // 对照表
  const row = (m?: M) => m ? `${m.survive2y}% | ${m.capital2y}% | ${m.medianFallYear} | ${m.unifyRate}% | ${m.crisisMonth} | ${m.fall6m}% | ${m.cityYears} | ${m.endCities} | ${m.grow}%` : '— | — | — | — | — | — | — | — | —';
  console.log(`\n难度测量 ${n} 局/家${until ? `（快速档：跑到 ${until} 年末）` : ''}，用时 ${Math.round((Date.now() - t0) / 1000)} 秒，提交 ${commit}`);
  console.log('| 势力 | 方式 | 两年存活 | 都城保有 | 中位存活年 | 统一率 | 首次危机月 | 半年内覆灭 | 城年（开局城数倍） | 终局城数 | 终局多于开局 |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|');
  for (const f of factions) {
    const r = out[f];
    console.log(`| ${NAME[f] ?? f} | 放任 | ${row(r.idle)} |`);
    console.log(`| ${NAME[f] ?? f} | 代玩 | ${row(r.proxy)} |`);
  }
  console.log('\n| 势力 | 操作收益（存活年） | 操作收益（统一率） | 操作收益（城年） | 建议星级 | 报错局数 |');
  console.log('|---|---|---|---|---|---|');
  for (const f of factions) { const r = out[f]; console.log(`| ${NAME[f] ?? f} | ${r.gain?.years ?? '—'} | ${r.gain?.unify ?? '—'} | ${r.gain?.cityYears ?? '—'} | ${r.stars ?? '—'} | ${(r.idle?.errors ?? 0) + (r.proxy?.errors ?? 0)} |`); }
}

if (!isMainThread) {
  void workerData;
  parentPort!.on('message', (job: Job | null) => { if (!job) { process.exit(0); } parentPort!.postMessage(playOne(job)); });
} else if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(e => { console.error(e); process.exit(1); });
}
