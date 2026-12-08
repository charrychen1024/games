/* 战果的大字、说明与胜负语气。从 rtBattle 抽出（A-V3：界面文件 ≤800 行），只按战局事实措辞，不管画面。 */
import type { BattleState } from '../core/battle';
import type { SiegeSim } from '../core/siege';
import type { FieldSim } from '../core/field';
import { SEGMENTS } from '../core/siege';
import gsap from 'gsap';
import { isReduced } from './motion';

export interface Verdict { win: boolean; big: string; text: string; tone: 'win' | 'lose' | 'even' }

/** 战果的大字与说明。fleeDest：弃城时实际退往之城（null 表示无城可退）——文案须与真实结果一致（2026-12-07 审查） */
export function resultWord(sim: SiegeSim | FieldSim, ssim: SiegeSim | null, fsim: FieldSim | null, b0: BattleState, side: 'att' | 'def', foe: 'att' | 'def', fleeDest?: string | null): Verdict {
  const o = sim.over!;
  const meWin = o.winner === side;
  if (ssim) {
    const wallNow = Math.round(ssim.segs.reduce((n, g) => n + Math.max(0, g.hp), 0) / SEGMENTS), wall0 = Math.round(b0.wall ?? wallNow);
    const wallText = wallNow < wall0 ? `城防由 ${wall0} 降至 ${wallNow}` : `城防 ${wallNow}，未损`;
    const table: Record<string, [string, string, string, string]> = {
      breach: ['破城', `${b0.att.name}夺下${b0.nodeName}。`, '城破', `${b0.nodeName}失守。`],
      surrender: ['城降', `${b0.nodeName}守军开城出降。`, '城降', ssim.events.at(-1)?.text ?? `${b0.nodeName}守军开城出降。`],
      collapse: ['城降', `${b0.nodeName}守军崩溃。`, '城降', `${b0.nodeName}守军崩溃。`],
      blockade: ['围城', '本月不攻，深沟高垒断其粮道；城中粮尽则守军逃散、守将或献城。', '被围', `${b0.att.name}围而不攻，城中粮道已断。`],
      retreat: ['未克', `收兵回营，城未克；各军改为围困（要再攻须重新下令）。${wallText}${ssim.gate.hp <= 0 ? '，城门已破' : ''}。`, '守住', `${b0.att.name}收兵退去，${b0.nodeName}守住了。`],
      repulsed: ['受挫', `攻城受挫，${b0.att.name}溃退。`, '击退', `击退${b0.att.name}。`],
      abandon: ['入城', `${b0.def.name}弃城而走，${b0.nodeName}到手。`, '弃城', `弃${b0.nodeName}而走，${fleeDest ? `残部退往${fleeDest}` : '无城可退，残部就地溃散'}。`],
    };
    const row = table[o.outcome];
    const r = side === 'att' ? { big: row[0], text: row[1] } : { big: row[2], text: row[3] };
    return { win: meWin, ...r, tone: meWin ? 'win' : o.outcome === 'retreat' || o.outcome === 'blockade' ? 'even' : 'lose' };
  }
  const f = fsim!.over!;
  const enemy = b0[foe].name;
  if (f.outcome === 'held') {
    if (f.verdict === '相持') return { win: false, big: '相持', text: `日暮收兵，两军相持。`, tone: 'even' };
    return meWin ? { win: true, big: '小胜', text: `日暮收兵，${enemy}折损更多。`, tone: 'win' } : { win: false, big: '小挫', text: `日暮收兵，我军折损较多。`, tone: 'even' };
  }
  if (f.outcome === 'retreat') return meWin ? { win: true, big: '敌退', text: `${enemy}鸣金退走，战场归我。`, tone: 'win' } : { win: false, big: '收兵', text: `我军收兵退走，保全了兵力。`, tone: 'even' };
  return meWin ? { win: true, big: '大胜', text: `${enemy}全军溃败。`, tone: 'win' } : { win: false, big: '溃败', text: `我军溃败。`, tone: 'lose' };
}

/** 战场大字：只写前半句，整句在左下日志里，免得压住两军交锋线 */
export function showBanner(banner: HTMLElement, text: string, kind: 'good' | 'bad') {
  // 大字只写前半句（整句在左下日志里），免得压住两军交锋线（2026-11-28 复核）
  const short = text.length > 12 ? text.split(/[，,；]/)[0].replace(/[！!。]$/, '') : text;
  gsap.killTweensOf(banner);   // 连续军情不让上一条的淡出计时误伤新消息
  banner.textContent = short; banner.className = 'sbanner ' + kind;
  if (isReduced()) {
    gsap.set(banner, { opacity: 1, scale: 1 });
    gsap.to(banner, { opacity: 0, delay: 2.6, duration: 0.15, onComplete: () => banner.classList.add('hidden') });
    return;
  }
  gsap.fromTo(banner, { opacity: 0, scale: 1.2 }, { opacity: 1, scale: 1, duration: 0.35 });
  gsap.to(banner, { opacity: 0, delay: 2.6, duration: 0.5, onComplete: () => banner.classList.add('hidden') });
}
