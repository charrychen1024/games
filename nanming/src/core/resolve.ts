/* 由部将代为指挥，快进打完（与玩家亲征同一套模拟）。
 * 单独成块：只被月结（turn.ts）与战斗界面引用，military → battle 的链路不再把即时战斗规则拉进首屏。 */
import { lossesOf, type BattleState } from './battle';
import { runSiege, toBattleResult, createSiege, stepSiege, aiCommands, momentS, autoMomentS, type SiegeSim, type SUnit, type SMoment } from './siege';
import { runField, toFieldResult, createField, stepField, aiField, momentF, autoMomentF, type FieldSim, type Moment } from './field';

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

/* ---------------- 实时战斗的推进（界面与测试共用，B1-1b） ----------------
 * 每拍：到点双方依次下令（攻方先）→ 推进 0.1 秒 → 攻守依次看战机。需要人定夺的战机停下“亮牌”，择定后接着看下一方。
 * 界面（rtBattle.ts）的逐帧循环与入口一致性测试都只调这里，次序不会两处各写一份。 */
export interface LiveBattle { b: BattleState; ssim: SiegeSim | null; fsim: FieldSim | null; sim: SiegeSim | FieldSim; aiNext: number }
export function liveBattle(b: BattleState, sim?: SiegeSim | FieldSim): LiveBattle {
  const ssim = b.kind === 'siege' ? (sim as SiegeSim | undefined) ?? createSiege(b) : null;
  const fsim = ssim ? null : (sim as FieldSim | undefined) ?? createField(b);
  return { b, ssim, fsim, sim: (ssim ?? fsim)!, aiNext: 0 };
}
/** 部将（电脑）为一方下令：野战带上该方军略（坚守营垒、强攻），与快算一致 */
export function liveAi(L: LiveBattle, sd: 'att' | 'def', opts?: { eager?: boolean; hold?: boolean; mayOrder?: (u: SUnit) => boolean }) {
  if (L.ssim) aiCommands(L.ssim, sd, opts ?? {});
  else aiField(L.fsim!, sd, opts ?? { hold: !!L.b[sd].camp, eager: L.b[sd].tactic === 'rush' });
}
export type LiveAuto = { m: { title: string; options: { label: string }[] }; k: number; r: { ok: boolean; text: string } | void };
export interface LivePolicy {
  /** 到下令之时为一方下令（敌方通常 liveAi；我方未交部将时不下令） */
  order(sd: 'att' | 'def'): void;
  /** 这一方的战机是否停下请人定夺；否则由部将按 autoPick 自择 */
  ask(sd: 'att' | 'def'): boolean;
  /** 停下亮牌：择定施行后调 resume() 接着看下一方的战机 */
  onAsk(m: SMoment | Moment, resume: () => void): void;
  /** 部将自择攻城战机时可动的营（援军守城：不动玩家所领之营） */
  mayAuto?(sd: 'att' | 'def'): ((u: SUnit) => boolean) | undefined;
  onAuto?(sd: 'att' | 'def', r: LiveAuto): void;
  afterStep?(): void;
}
/** 攻守依次看战机（from 起）；停下亮牌则返回 true */
export function liveMoments(L: LiveBattle, P: LivePolicy, from = 0): boolean {
  for (let i = from; i < 2; i++) {
    const sd = (['att', 'def'] as const)[i];
    if (L.sim.over) return false;
    if (P.ask(sd)) {
      const m = L.ssim ? momentS(L.ssim, sd) : momentF(L.fsim!, sd);
      if (m) { P.onAsk(m, () => { liveMoments(L, P, i + 1); }); return true; }
    } else {
      const r = L.ssim ? autoMomentS(L.ssim, sd, P.mayAuto?.(sd)) : autoMomentF(L.fsim!, sd);
      if (r) P.onAuto?.(sd, r);
    }
  }
  return false;
}
/** 推进一拍；遇需定夺的战机停下返回 true */
export function liveTick(L: LiveBattle, P: LivePolicy): boolean {
  if (L.sim.t >= L.aiNext) { for (const sd of ['att', 'def'] as const) P.order(sd); L.aiNext = L.sim.t + 2; }
  if (L.ssim) stepSiege(L.ssim, 0.1); else stepField(L.fsim!, 0.1);
  P.afterStep?.();
  return liveMoments(L, P);
}
/** 结果折回战局格式 */
export const liveResult = (L: LiveBattle): BattleState => L.ssim ? toBattleResult(L.b, L.ssim) : toFieldResult(L.b, L.fsim!);
