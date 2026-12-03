/* 由部将代为指挥，快进打完（与玩家亲征同一套模拟）。
 * 单独成块：只被月结（turn.ts）与战斗界面引用，military → battle 的链路不再把即时战斗规则拉进首屏。 */
import { lossesOf, type BattleState } from './battle';
import { runSiege, toBattleResult } from './siege';
import { runField, toFieldResult } from './field';

export function autoResolve(b: BattleState): BattleState {
  if (b.kind === 'siege') return toBattleResult(b, runSiege(b));
  return toFieldResult(b, runField(b));
}

/** 攻城方略里的“部将快算五局”：同一战局换几个种子各打一遍，写胜几局、平均与最多最少折多少。
 *  第一局就是本场的种子——交部将、菜单快进实际打出的正是这一局，实际结果必在五局之内（B1-1f-4） */
export function quickTrials(b: BattleState, n = 5): { wins: number; avgLoss: number; minLoss: number; maxLoss: number; results: BattleState[] } {
  const results = Array.from({ length: n }, (_, i) => autoResolve(i === 0 ? b : { ...b, seed: (b.seed * 31 + i * 7919) >>> 0 }));
  const loss = results.map(r => lossesOf(r, 'att'));
  return { wins: results.filter(r => r.winner === 'att').length, avgLoss: Math.round(loss.reduce((x, y) => x + y, 0) / n), minLoss: Math.min(...loss), maxLoss: Math.max(...loss), results };
}
