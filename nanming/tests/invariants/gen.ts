/* 不变量扫描的局面生成器（规格 B1-2a）。
 * 起点一律是正式开局 createGame，在其上做最小改动：清掉无关军队、按参数摆好城池、身份与道路。
 * 参数是纯数据（可 JSON 化），失败时原样打印，即可复跑。 */
import type { Rng } from '../../src/core/rng';
import { createGame } from '../../src/data/scenario1644';
import { setStance, topOf } from '../../src/core/state';
import type { Army, GameState, TroopMix } from '../../src/core/types';
import { pick } from './run';
import { runMonthAuto } from '../../src/core/turn';

export type Role = 'owner' | 'relief' | 'overlord' | 'vassal' | 'bystander';
export const ROLES: Role[] = ['owner', 'relief', 'overlord', 'vassal', 'bystander'];

/** 每种身份可用的（玩家, 城主）组合 */
export const ROLE_PAIRS: Record<Role, [string, string][]> = {
  owner: [['hongguang', 'hongguang'], ['zheng', 'zheng'], ['qing', 'qing'], ['shun', 'shun'], ['xi', 'xi']],
  // 援军：与城主同阵营（同奉一主）或结盟，非上下级
  relief: [['zheng', 'huangdegong'], ['zheng', 'mingprov'], ['zheng', 'liuliangzuo'], ['xi', 'shun'], ['shun', 'xi']],
  overlord: [['hongguang', 'gaojie'], ['hongguang', 'huangdegong'], ['hongguang', 'mingprov'], ['hongguang', 'zheng'], ['hongguang', 'liuliangzuo']],
  vassal: [['zheng', 'hongguang']],
  bystander: [['qing', 'hongguang'], ['xi', 'mingprov'], ['shun', 'zheng'], ['qing', 'huangdegong']],
};

export const MIXES: TroopMix[] = [
  { inf: 0.65, cav: 0.2, gun: 0.15, navy: 0 },
  { inf: 0.35, cav: 0.5, gun: 0.15, navy: 0 },
  { inf: 0.55, cav: 0.25, gun: 0.2, navy: 0 },
  { inf: 0.3, cav: 0, gun: 0.2, navy: 0.5 },
  { inf: 0.8, cav: 0.1, gun: 0.1, navy: 0 },
  { inf: 0.4, cav: 0.2, gun: 0.4, navy: 0 },
];

export interface CityParams {
  [k: string]: unknown;
  role: Role; player: string; host: string; attacker: string;
  cityIdx: number; garrison: number; relief: number; hostArmy: number; attackers: number; blockers: number;
  wall: number; grain: number; mix: number; assault: number; seed: number;
}

/** 攻方：与城主、玩家都不同阵营的一家 */
export function attackerFor(player: string, host: string): string {
  return player !== 'qing' && host !== 'qing' ? 'qing' : 'shun';
}

const int = (rng: Rng, lo: number, hi: number) => lo + Math.floor(rng.next() * (hi - lo + 1));
/** 兵数：一半取小仗（几百至几千），一半取大仗 */
export const troops = (rng: Rng, zeroP = 0) => rng.next() < zeroP ? 0 : rng.next() < 0.5 ? int(rng, 1, 3000) : int(rng, 3000, 60000);

export function genCity(rng: Rng): CityParams {
  const role = pick(rng, ROLES);
  const [player, host] = pick(rng, ROLE_PAIRS[role]);
  return {
    role, player, host, attacker: attackerFor(player, host),
    cityIdx: int(rng, 0, 30),
    garrison: rng.next() < 0.3 ? 0 : troops(rng),
    // 援军必带兵；其余身份一半带兵入城
    relief: role === 'relief' ? Math.max(1, troops(rng)) : role === 'bystander' ? 0 : troops(rng, 0.5),
    hostArmy: host !== player ? troops(rng, 0.6) : 0,
    attackers: Math.max(1, troops(rng)),
    blockers: troops(rng, 0.7),
    wall: int(rng, 0, 100), grain: rng.next() < 0.3 ? 0 : int(rng, 0, 200000), mix: int(rng, 0, MIXES.length - 1),
    assault: rng.next() < 0.8 ? 1 : 0, seed: int(rng, 1, 1_000_000),
  };
}

const placeArmy = (a: Army, node: string, n: number, mix?: TroopMix): Army => {
  a.location = node; a.path = []; a.progress = 0; a.order = { kind: 'hold' }; a.troops = n; a.supply = node; a.hunger = 0;
  delete a.sortie; delete a.arrears; delete a.unpaid; delete a.camp; delete a.tactic; delete a.pace; delete a.forage; delete a.captives;
  if (mix) a.mix = { ...mix };
  return a;
};

/** 按参数造出围城局面：城主之城被攻方围住；玩家按身份或在城中带兵、或旁观。返回 null 表示参数不成局（缩小时跳过）。 */
export function buildCity(p: CityParams): { s: GameState; node: string } | null {
  if (p.role === 'relief' && p.relief <= 0) return null;
  if (p.attackers <= 0) return null;
  const s = createGame(p.player, p.seed);
  const H = p.host, P = p.player, A = p.attacker;
  const mine = Object.values(s.cities).filter(c => c.controller === H).sort((a, b) => a.id.localeCompare(b.id));
  if (!mine.length) return null;
  const node = mine[p.cityIdx % mine.length].id;
  // 身份所需的敌友
  setStance(s, A, H, 'war');
  if (p.role === 'relief' && topOf(s, P) !== topOf(s, H)) setStance(s, P, H, 'alliance');
  if (p.role === 'bystander') { setStance(s, P, H, 'neutral'); setStance(s, P, A, 'neutral'); }
  else if (P !== H) setStance(s, A, P, 'war');
  const pool = (f: string) => Object.values(s.armies).filter(a => a.faction === f).sort((a, b) => a.id.localeCompare(b.id));
  const keep: Army[] = [];
  const att = pool(A)[0], blk = pool(A)[1];
  if (!att) return null;
  keep.push(placeArmy(att, node, p.attackers, MIXES[p.mix]));
  att.order = { kind: 'siege', target: node, assault: !!p.assault };
  if (blk && p.blockers > 0) { keep.push(placeArmy(blk, node, p.blockers)); blk.order = { kind: 'siege', target: node, assault: false }; }
  if (p.relief > 0) { const r = pool(P)[0]; if (!r) return null; keep.push(placeArmy(r, node, p.relief)); }
  if (p.hostArmy > 0 && H !== P) { const h = pool(H)[0]; if (h) keep.push(placeArmy(h, node, p.hostArmy)); }
  s.armies = Object.fromEntries(keep.map(a => [a.id, a]));
  for (const a of keep) if (s.chars[a.commander]) s.chars[a.commander].location = node;
  s.sieges = {};
  const c = s.cities[node];
  c.garrison = p.garrison; c.wall = p.wall; c.grain = p.grain;
  s.sieges[node] = { node, attacker: A, armies: keep.filter(a => a.faction === A).map(a => a.id), startTurn: s.turn, months: 1 };
  return { s, node };
}

export const PLAYABLE = ['hongguang', 'zheng', 'qing', 'shun', 'xi'];
const bases = new Map<string, GameState>();
/** 五家正式开局放任推进若干月的局面（同一进程内缓存，只读） */
export function baseState(player: string, months: number): GameState {
  const key = player + ':' + months;
  let s = bases.get(key);
  if (!s) {
    s = months > 0 ? runMonthAuto(baseState(player, months - 1), []) : createGame(player, 1644);
    s.reports = []; s.ledger = [];
    bases.set(key, s);
  }
  return s;
}
