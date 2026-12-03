/* 由部将代为指挥，快进打完（与玩家亲征同一套模拟）。
 * 单独成块：只被月结（turn.ts）与战斗界面引用，military → battle 的链路不再把即时战斗规则拉进首屏。 */
import type { BattleState } from './battle';
import { runSiege, toBattleResult } from './siege';
import { runField, toFieldResult } from './field';

export function autoResolve(b: BattleState): BattleState {
  if (b.kind === 'siege') return toBattleResult(b, runSiege(b));
  return toFieldResult(b, runField(b));
}
