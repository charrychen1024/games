/* B1-1a 兵力平滑：其他条件不变，攻方逐人加兵，攻城、野战、水战的胜场不得大幅跳变。
 * 深度档：相邻两点在同一组 128 个种子下胜场之差 ≤ 16；快速档用 48 个种子、≤ 6（同一比例）。
 * 攻方由两军合编，第二军逐人增减——既越过成营门槛，也越过兵种比例门槛（如合编后火器恰到一成二）。 */
import { describe, expect, it } from 'vitest';
import { forAll, TIMEOUT, pick } from './run';
import { wins, seedsOf, genSmooth, checkSmooth, type SmoothParams } from './smooth';
import { baseState, PLAYABLE } from './gen';
import { runEconomy, payArrears } from '../../src/core/economy';

/* B1-1a-5 欠饷逃散平滑：驻军、野战军欠饷逃散随欠饷多少连续变化——差一两银，逃散人数至多差两人
 * （2026-11-28 审查遗项：欠饷一成、缺饷一分处有门槛，差一两银多逃八十人）。 */
interface ArrearsParams { [k: string]: unknown; player: string; months: number; idx: number; troops: number; unpaid: number }
const lowest = (lo: number, hi: number, ok: (x: number) => boolean) => { while (lo < hi) { const m = Math.floor((lo + hi) / 2); if (ok(m)) hi = m; else lo = m + 1; } return lo; };
function checkArrears(p: ArrearsParams): string | null {
  const s0 = structuredClone(baseState(p.player, p.months));
  const mine = Object.values(s0.cities).filter(c => c.controller === s0.player).sort((a, b) => a.id.localeCompare(b.id));
  if (!mine.length) return null;
  // 驻军：府库存银由少到多，找出不再逃散的那一两，前一两只许多逃两人以内
  const c0 = mine[p.idx % mine.length];
  c0.garrison = p.troops; c0.grain = 1e7; delete s0.sieges[c0.id];
  const lostG = (silver: number) => { const s = structuredClone(s0); s.ledger = []; s.cities[c0.id].silver = silver; runEconomy(s); return -s.ledger.filter(e => e.node === c0.id && e.field === 'garrison' && /欠饷/.test(e.text)).reduce((n, e) => n + e.delta, 0); };
  const top = Math.round(p.troops * 0.45) + 10;
  const g0 = lowest(0, top, x => lostG(x) === 0);
  if (g0 > 0 && lostG(g0 - 1) > 2) return `${c0.id} 驻军 ${p.troops}：府库 ${g0} 两不逃散，${g0 - 1} 两逃散 ${lostG(g0 - 1)} 人`;
  // 野战军：连欠数月，本月所欠逐两增加；本方可发之银逐两增加（挪饷与否）
  const a0 = Object.values(s0.armies).filter(a => a.faction === s0.player).sort((a, b) => a.id.localeCompare(b.id))[p.idx % 7];
  if (!a0) return null;
  a0.troops = p.troops; a0.unpaid = p.unpaid; a0.arrears = 0;
  const need = Math.round(p.troops * 0.7);
  const lostA = (owed: number, payable?: number) => {
    const s = structuredClone(s0), a = s.armies[a0.id];
    const own = Object.values(s.cities).filter(c => c.controller === s.player);
    if (payable !== undefined) { for (const c of own) c.silver = 0; mine.forEach(m => { s.cities[m.id].silver = 0; }); s.cities[a.location] && (s.cities[a.location].silver = 0); for (const c of own) if (c.id !== a.location) { c.silver = payable; break; } }
    else { for (const c of own) c.silver = Math.max(c.silver, need * 4); if (s.cities[a.location]) s.cities[a.location].silver = 0; }
    payArrears(s, a, owed);
    return p.troops - a.troops;
  };
  const o0 = lowest(0, need + 1, x => lostA(x) > 0);
  if (o0 <= need && lostA(o0) > 2) return `${a0.id} ${p.troops} 人连欠 ${p.unpaid} 月：本月欠 ${o0 - 1} 两不逃散，欠 ${o0} 两逃散 ${lostA(o0)} 人`;
  const v0 = lowest(0, need * 4, x => lostA(need, x) > 0);
  if (v0 < need * 4 && lostA(need, v0) > 2) return `${a0.id} ${p.troops} 人连欠 ${p.unpaid} 月：可发之银 ${v0 - 1} 两不逃散，${v0} 两逃散 ${lostA(need, v0)} 人`;
  return null;
}

describe('B1-1a 兵力平滑', () => {
  it('B1-1a-1 门槛前后逐人加兵，胜场不跳变', () => {
    // 缩小时只缩兵数、不缩种子与比例编号
    forAll('B1-1a 兵力平滑', genSmooth, checkSmooth, { seed: 101, quick: 4, deep: 60, budget: 24,
      shrink: p => (['a1', 'a2', 'def', 'garrison'] as const).flatMap(k => p[k] > 1 ? [{ ...p, [k]: Math.floor(p[k] / 2) }, { ...p, [k]: Math.floor(p[k] * 0.9) }] : []) });
  }, TIMEOUT);

  it('B1-1a-3 反例：野战骑兵过两成二分两翼、步兵过万分营、水师过八千分哨，胜场不再跳变', () => {
    const base = (o: Partial<SmoothParams>): SmoothParams => ({ kind: 'field', a1: 0, m1: 0, a2: 0, m2: 0, def: 0, dm: 0, garrison: 0, wall: 0, tong: 60, terrain: 0, seed: 0, ...o });
    const seeds = seedsOf(24, 5);
    // 扫描所得最小反例：旧版 64 局分别为 9→28、33→48 胜（24 局约差 7、6）；步兵过万分营（旧版 32→42）由扫描覆盖，单测太慢不列
    for (const [p, n] of [
      [base({ a1: 5607, m1: 5, a2: 2937, m2: 2, def: 10248, dm: 2, tong: 68, seed: 191305 }), 3739],
      [base({ kind: 'naval', m2: 3, dm: 3, def: 11000 }), 11852],
    ] as const) expect(Math.abs(wins(p, n - 1, seeds) - wins(p, n, seeds))).toBeLessThanOrEqual(3);
  }, TIMEOUT);

  // 深度档反例：水战主船过七千人、两哨初分时，哪怕两哨只有一两人，攻方 128 局胜场也由 64 升到 87。
  // 根因：同侧船队互相挤开时不论大小、各让一半——一两人的小哨贴在中军身侧，把七千人的中军往前推，接敌早一步、选敌也变了。
  // 改为按人数分让（大者少挪），小哨推不动大队。
  it('B1-1a-4 反例：水战两哨初分（第二军 2300→2301 人）胜场不跳变', () => {
    const p: SmoothParams = { kind: 'naval', a1: 7474, m1: 3, a2: 111, m2: 0, def: 9199, dm: 3, garrison: 0, wall: 81, tong: 63, terrain: 1, seed: 342531 };
    const seeds = seedsOf(128, p.seed);
    expect(Math.abs(wins(p, 2300, seeds) - wins(p, 2301, seeds))).toBeLessThanOrEqual(16);
  }, TIMEOUT);

  it('B1-1a-2 原例：333/334 人攻 133、499/500 人攻 200、2,307/2,308 人攻 1,000', () => {
    const one = (a: number, d: number, kind: 'siege' | 'field', wall: number): SmoothParams => ({ kind, a1: 0, m1: 0, a2: a, m2: 0, def: kind === 'siege' ? 0 : d, dm: 0, garrison: kind === 'siege' ? d : 0, wall, tong: 60, terrain: 0, seed: 0 });
    const seeds = seedsOf(64, 0);
    for (const [a, d, wall] of [[334, 133, 10], [500, 200, 10], [308, 80, 10], [2308, 1000, 60]] as const) {
      const p = one(a, d, 'siege', wall);
      expect(Math.abs(wins(p, a - 1, seeds) - wins(p, a, seeds))).toBeLessThanOrEqual(8);
    }
  }, TIMEOUT);
});

describe('B1-1a-5 欠饷逃散平滑', () => {
  it('B1-1a-5 驻军、野战军欠饷差一两银，逃散至多差两人', () => {
    forAll('B1-1a 欠饷平滑', (rng): ArrearsParams => ({ player: pick(rng, PLAYABLE), months: pick(rng, [0, 2, 6]), idx: Math.floor(rng.next() * 30), troops: pick(rng, [3000, 20000, 80000, 200000]) + Math.floor(rng.next() * 1000), unpaid: 3 + Math.floor(rng.next() * 4) }),
      checkArrears, { seed: 105, quick: 6, deep: 300, shrink: () => [] });
  }, TIMEOUT);
});
