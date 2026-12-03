/* B1-1b 入口一致：同一场战斗、同一组决定，走菜单快进（月结里的 autoResolve）、入场委任、手动战斗中“全部交给部将”，
 * 胜负和伤亡完全相同。
 * 后两种入口在界面（src/ui/rtBattle.ts）的逐帧循环里：这里按同一套规矩复演那段循环——每帧推进的拍数不定、
 * 攻方先下令、每两秒双方部将各下一次令、每拍之后攻守依次看战机，我方战机停下“亮牌”、由部将按 autoPick 代选后接着打。
 * 界面循环若改了次序，须同步改这里。 */
import { describe, expect, it } from 'vitest';
import type { BattleState } from '../../src/core/battle';
import { autoResolve } from '../../src/core/resolve';
import { createSiege, stepSiege, aiCommands, autoMomentS, momentS, autoPickS, toBattleResult, type SiegeSim } from '../../src/core/siege';
import { createField, stepField, aiField, autoMomentF, momentF, autoPick, toFieldResult, type FieldSim } from '../../src/core/field';
import { runMonthAuto } from '../../src/core/turn';
import { makeRng } from '../../src/core/rng';
import { forAll, TIMEOUT, pick } from './run';
import { buildCity, genCity, type CityParams } from './gen';
import { genSmooth, smoothBattle, type SmoothParams } from './smooth';

/** 界面里的委任：frames 为每帧折合的拍数（倍速、卡顿不同）；takeOverAt 为玩家在第几秒点“部将代打”（0 即入场委任） */
export function delegated(b: BattleState, side: 'att' | 'def', frames: number[], takeOverAt = 0): BattleState {
  const ssim: SiegeSim | null = b.kind === 'siege' ? createSiege(b) : null;
  const fsim: FieldSim | null = ssim ? null : createField(b);
  const sim = (ssim ?? fsim)!;
  const ai = (sd: 'att' | 'def') => { if (ssim) aiCommands(ssim, sd, {}); else aiField(fsim!, sd, { hold: !!b[sd].camp, eager: b[sd].tactic === 'rush' }); };
  let aiNext = 0, f = 0, pending: (() => void) | null = null;
  // 未委任之前玩家什么也不做：我方不下令（与界面相同），战机也不择——只能在第 0 秒就委任，否则结果本就该不同
  const autoMe = () => sim.t >= takeOverAt;
  const moments = (from: number): boolean => {
    for (let i = from; i < 2; i++) {
      const sd = (['att', 'def'] as const)[i];
      if (sim.over) return false;
      if (sd === side) {
        const m = ssim ? momentS(ssim, sd) : momentF(fsim!, sd);
        if (m) {
          // 亮牌：战局停住，部将片刻后代选
          pending = () => { const k = ssim ? autoPickS(m.options) : autoPick(m.options); if (k >= 0) m.options[k].apply(sim as never); moments(i + 1); };
          return true;
        }
      } else if (ssim) autoMomentS(ssim, sd); else autoMomentF(fsim!, sd);
    }
    return false;
  };
  let acc = 0;
  for (let guard = 0; !sim.over && guard < 200000; guard++) {
    if (pending) { const p: () => void = pending; pending = null; p(); continue; }
    acc += frames[f++ % frames.length] * 0.1;
    while (acc >= 0.1 - 1e-9 && !sim.over) {
      acc -= 0.1;
      if (sim.t >= aiNext) { for (const sd of ['att', 'def'] as const) if (sd !== side || autoMe()) ai(sd); aiNext = sim.t + 2; }
      if (ssim) stepSiege(ssim, 0.1); else stepField(fsim!, 0.1);
      if (moments(0)) break;
    }
  }
  return ssim ? toBattleResult(b, ssim) : toFieldResult(b, fsim!);
}

const same = (a: BattleState, z: BattleState) => JSON.stringify([a.winner, a.outcome, a.att.lanes, a.def.lanes, a.defenderLosses, a.wall]) === JSON.stringify([z.winner, z.outcome, z.att.lanes, z.def.lanes, z.defenderLosses, z.wall]);

interface EntryParams { [k: string]: unknown; sp: SmoothParams; side: number; frames: number[] }
function checkEntry(p: EntryParams): string | null {
  const b = smoothBattle(p.sp, p.sp.a2, p.sp.seed);
  const side = p.side ? 'def' : 'att';
  const quick = autoResolve(b), live = delegated(b, side, p.frames);
  if (!same(quick, live)) return `${b.kind} 玩家在${side === 'att' ? '攻' : '守'}方：快进 ${quick.winner}/${quick.outcome}，委任 ${live.winner}/${live.outcome}（攻折 ${b.att.startTroops - live.att.lanes.reduce((n, l) => n + l.troops, 0)}）`;
  return null;
}

/** 月结：每场玩家参与的仗都改用界面委任来打，月底与菜单快进完全相同 */
function checkMonth(p: CityParams & { frames: number[] }): string | null {
  const built = buildCity(p);
  if (!built) return null;
  const { s } = built;
  const viaMenu = runMonthAuto(s, []);
  const viaLive = runMonthAuto(s, [], it => it.type === 'battle' ? { type: 'battle', result: delegated(it.battle, it.side, p.frames), manual: false } : undefined);
  const a = JSON.stringify([viaMenu.cities, viaMenu.armies, viaMenu.battles]), z = JSON.stringify([viaLive.cities, viaLive.armies, viaLive.battles]);
  return a === z ? null : '同一月里，界面委任与菜单快进的月结不同';
}

const genFrames = (rng: ReturnType<typeof makeRng>) => Array.from({ length: 1 + Math.floor(rng.next() * 5) }, () => pick(rng, [1, 1, 2, 4, 6, 10]));

describe('B1-1b 入口一致', () => {
  it('B1-1b-1 单场：快进与界面委任（倍速、帧长不一）胜负伤亡完全相同', () => {
    forAll('B1-1b 单场', (rng): EntryParams => ({ sp: genSmooth(rng), side: rng.next() < 0.5 ? 1 : 0, frames: genFrames(rng) }), checkEntry, { seed: 201, quick: 200, deep: 5000, shrink: () => [] });
  }, TIMEOUT);

  it('B1-1b-2 整月：玩家每场都交部将，月结与菜单快进一致', () => {
    forAll('B1-1b 整月', (rng) => ({ ...genCity(rng), frames: genFrames(rng) }), checkMonth, { seed: 202, quick: 80, deep: 2000 });
  }, TIMEOUT);

  it('B1-1b-3 原例：标准城防 60，攻 2.5 万守 1 万，玩家在攻方', () => {
    for (let seed = 1; seed <= 16; seed++) {
      const sp: SmoothParams = { kind: 'siege', a1: 0, m1: 0, a2: 25000, m2: 0, def: 0, dm: 0, garrison: 10000, wall: 60, tong: 60, terrain: 0, seed };
      expect(checkEntry({ sp, side: 0, frames: [4] })).toBeNull();
    }
  }, TIMEOUT);
});
