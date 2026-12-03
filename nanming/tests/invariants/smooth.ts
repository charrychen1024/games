/* B1-1a 兵力平滑的公用部分：按参数造一场战斗（攻方两军合编，第二军逐人增减），找出编成门槛，按同一组种子数胜场。 */
import { createBattle, makeSide, type BattleKind, type BattleState } from '../../src/core/battle';
import { autoResolve } from '../../src/core/resolve';
import { createSiege } from '../../src/core/siege';
import { createField } from '../../src/core/field';
import type { TroopMix } from '../../src/core/types';
import { MIXES } from './gen';
import { SOAK, pick } from './run';
import type { Rng } from '../../src/core/rng';

export interface SmoothParams {
  [k: string]: unknown;
  kind: BattleKind; a1: number; m1: number; a2: number; m2: number; def: number; dm: number; garrison: number; wall: number; tong: number; terrain: number; seed: number;
}
const TERRAINS = ['plain', 'hills', 'river'] as const;

/** 两军合编：兵种比例按人数加权（与 combineSide 相同） */
function blend(a: number, ma: TroopMix, b: number, mb: TroopMix): TroopMix {
  const t = a + b || 1;
  return { inf: (ma.inf * a + mb.inf * b) / t, cav: (ma.cav * a + mb.cav * b) / t, gun: (ma.gun * a + mb.gun * b) / t, navy: (ma.navy * a + mb.navy * b) / t };
}

export function smoothBattle(p: SmoothParams, a2: number, seed: number): BattleState {
  const side = (troops: number, mix: TroopMix, garrison: boolean) => makeSide({ faction: garrison ? 'd' : 'a', name: garrison ? '守' : '攻', commander: 'c', commanderName: '将', tong: p.tong, mou: 50, wai: 50, surrender: 30,
    mix, stratagems: 2, armies: [], garrison, troops, morale: 65 });
  const attMix = blend(p.a1, MIXES[p.m1], a2, MIXES[p.m2]);
  // 守城：驻军按七成五步、两成五火器计入（与 combineSide 相同）
  const g = p.kind === 'siege' ? p.garrison : 0;
  const defMix = blend(p.def, MIXES[p.dm], g, { inf: 0.75, cav: 0, gun: 0.25, navy: 0 });
  const terrain = p.kind === 'siege' ? 'city' : p.kind === 'naval' ? 'water' : TERRAINS[p.terrain % 3];
  return createBattle({ id: 'sm', kind: p.kind, node: 'x', nodeName: '某地', terrain, weather: 'clear', att: side(p.a1 + a2, attMix, false), def: side(p.def + g, defMix, p.kind === 'siege'), wall: p.wall, seed });
}

/** 开战时的编成（各营兵种与人数分档）：变化之处即门槛 */
export function signature(p: SmoothParams, a2: number): string {
  const b = smoothBattle(p, a2, 1);
  const units = b.kind === 'siege' ? createSiege(b).units : createField(b).units;
  return units.filter(u => u.side === 'att').map(u => u.kind).join(',') + '|' + units.filter(u => u.side === 'def').map(u => u.kind).join(',');
}

/** 从 a2 起往上找最近的编成门槛（至多看 span 人），找不到就用 a2 本身 */
export function thresholdNear(p: SmoothParams, span = 4000): number {
  const s0 = signature(p, p.a2);
  // 先粗看，再细找
  let lo = p.a2, step = Math.max(1, Math.floor(span / 64));
  for (let x = p.a2 + step; x <= p.a2 + span; x += step) {
    if (signature(p, x) !== s0) { for (let y = lo + 1; y <= x; y++) if (signature(p, y) !== s0) return y; }
    lo = x;
  }
  for (let y = p.a2 + 1; y <= p.a2 + Math.min(span, 64); y++) if (signature(p, y) !== s0) return y;
  return p.a2 + 1;
}

/** 把守方兵力调到胜负难料处（16 局里攻方胜 3～13 局）：一边倒的局面量不出跳变 */
export function balance(p: SmoothParams, a2: number): SmoothParams {
  let q = { ...p };
  const probe = seedsOf(16, 9000);
  for (let k = 0; k < 6; k++) {
    const w = wins(q, a2, probe);
    if (w >= 3 && w <= 13) return q;
    const f = w > 13 ? 1.5 : 0.65;
    q = { ...q, def: Math.max(1, Math.round(q.def * f)), garrison: Math.round(q.garrison * f) };
  }
  return q;
}

export const seedsOf =(n: number, base: number) => Array.from({ length: n }, (_, i) => (base + i + 1) * 7919);

/** 同一组种子下，第二军为 n 人时攻方胜几场 */
export function wins(p: SmoothParams, a2: number, seeds: number[]): number {
  let w = 0;
  for (const seed of seeds) if (autoResolve(smoothBattle(p, a2, seed)).winner === 'att') w++;
  return w;
}

const SEEDS = SOAK ? 128 : 48;
const LIMIT = SEEDS / 8;

export function genSmooth(rng: Rng): SmoothParams {
  const kind = pick(rng, ['siege', 'siege', 'field', 'field', 'naval'] as const);
  // 快速档多取小仗（几百至几千人）；深度档另含数万人的大仗
  const big = SOAK ? rng.next() < 0.35 : rng.next() < 0.1;
  const scale = big ? 30000 : rng.next() < 0.5 ? 800 : 6000;
  const int = (x: number) => Math.floor(rng.next() * x);
  const a1 = int(scale), a2 = int(scale / 2) + 1, T = a1 + a2;
  const ratio = kind === 'siege' ? 2 + rng.next() * 2 : 0.7 + rng.next() * 0.6;
  const defTotal = Math.max(1, Math.round(T / ratio));
  const gShare = kind === 'siege' ? rng.next() : 0;
  return {
    kind, a1, m1: kind === 'naval' ? 3 : int(6), a2, m2: int(6),
    def: Math.max(1, Math.round(defTotal * (1 - gShare))), dm: kind === 'naval' ? 3 : int(6), garrison: Math.round(defTotal * gShare),
    wall: int(90), tong: 40 + int(50), terrain: int(3), seed: int(1e6),
  };
}

/** 门槛前后两点的胜场之差 */
export function checkSmooth(p0: SmoothParams): string | null {
  if (p0.a1 + p0.a2 <= 0) return null;
  const n = thresholdNear(p0, Math.max(64, Math.round((p0.a1 + p0.a2) * 0.3)));
  const p = balance(p0, n);
  const seeds = seedsOf(SEEDS, p.seed);
  const w0 = wins(p, n - 1, seeds), w1 = wins(p, n, seeds);
  if (Math.abs(w1 - w0) > LIMIT) return `${p.kind}：第二军 ${n - 1}→${n} 人（合计 ${p.a1 + n - 1}→${p.a1 + n}），守方 ${p.def}+驻军 ${p.garrison}，攻方胜场 ${w0}→${w1}（${SEEDS} 局，限差 ${LIMIT}）；调平后参数 ${JSON.stringify(p)}`;
  return null;
}

