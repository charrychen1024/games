/* 结局 */
import { h, wan } from '../dom';
import gsap from 'gsap';
import { unificationProgress } from '../../core/turn';
import { TOTAL_TURNS } from '../../core/calendar';
import { citiesOf } from '../../core/state';
import { polityOf } from '../../core/regime';
import type { App } from '../app';

export const endScreen = {
  showEnd(this: App) {
    const s = this.s!;
    this.musicForState();
    const u = unificationProgress(s);
    const myBattles = s.battles.filter(b => this.isMineOrVassal(b.attacker) || this.isMineOrVassal(b.defender));
    const kind = s.ended!.kind;
    const me = s.factions[s.player];
    const own = citiesOf(s, s.player).length;
    const troops = citiesOf(s, s.player).reduce((n, c) => n + c.garrison, 0) + Object.values(s.armies).filter(a => a.faction === s.player).reduce((n, a) => n + a.troops, 0);
    const years = Math.floor((Math.min(s.turn, TOTAL_TURNS - 1)) / 12 * 10) / 10;
    const dlg = this.modal(kind === 'unified' ? 'emperor' : kind === 'fallen' ? 'ruins' : 'hourglass', kind === 'trial_end' ? '试玩结束' : kind === 'unified' ? '天下一统' : kind === 'subject' ? '天下归于他人' : kind === 'fallen' ? (s.flags['joined_' + s.player] ? '部众投靠' : '覆亡') : '天下未定', s.ended!.text, [
      h('div', { class: 'end-seal', style: { background: me.color } }, polityOf(s, me.polity).mark || me.short),
      h('div', { class: 'tiles' },
        this.tile('city', '城池', `${own}`, { unit: `/ ${Object.keys(s.cities).length}` }),
        this.tile('goal', '统一进度', `${u.held}/${u.total}`),
        this.tile('hourglass', '历时', `${years}`, { unit: '年' }),
        this.tile('battle', '参与战斗', String(myBattles.length)),
        this.tile('event', '史事线索', String(s.events.length)),
        this.tile('troops', '直辖兵', wan(troops))),
      h('div', { class: 'note' }, kind === 'trial_end' ? '可继续推进。' : kind === 'fallen' || kind === 'subject' ? '本局到此为止，可读取更早的存档重来，或换一方再战。' : kind === 'unified' ? '天下归一。可回看军情，或换一方再战。' : '剧本期满。可回看军情，或换一方再战。'),
    ], [
      { label: '回到标题', icon: 'exit', onclick: () => this.showTitle() },
      ...(kind !== 'trial_end' ? [] : [{ label: '继续推进', icon: 'next', primary: true, id: 'end-continue', onclick: () => {
        if (this.s !== s || !s.ended) return; // 只能前进一次
        delete s.ended; s.turnLimit = undefined; s.scenario = 'full'; s.turn++;
        this.autoSave();
        this.renderAll();
      } }]),
    ]);
    gsap.from(dlg.querySelector('.end-seal'), { scale: 3, rotate: -30, opacity: 0, duration: 0.6, ease: 'back.out(2)', delay: 0.2 });
  },
};
