/* 外交与天下诸势力 */
import { h, wan } from '../dom';
import { portrait } from '../portrait';
import { cardHand, cardArt, type GameCard, type Chip } from '../cards';
import { unificationProgress } from '../../core/turn';
import { POLITIES } from '../../data/factions';
import { VICTORY_AREAS } from '../../data/geography';
import { friendly, stance, roughTroops } from '../../core/state';
import { pactOn, passOn } from '../../core/orders';
import type { App } from '../app';
import { STANCE_NAME, ic } from '../common';

export const diplomacyDialog = {
  /** 外交：各家势力卡（君主头像、关系、所立之约），点一家进其对策 */
  openDiplomacy(this: App) {
    const s = this.s!;
    const power = (id: string) => Object.values(s.cities).filter(c => c.controller === id).length;
    // 对手（各自为主者）在前、按城多寡；本方下属排在最后
    const list = Object.values(s.factions).filter(f => f.id !== s.player && !f.defunct && f.id !== 'local' && f.id !== 'helan')
      .sort((a, b) => Number(a.overlord === s.player) - Number(b.overlord === s.player) || Number(!!a.overlord) - Number(!!b.overlord) || power(b.id) - power(a.id));
    const ST_IC: Record<string, string> = { war: 'war', neutral: 'hold', truce: 'hourglass', alliance: 'envoy' };
    const cards: GameCard[] = list.map(f => {
      const st = f.overlord === s.player ? 'overlord' : stance(s, s.player, f.id);
      const lead = s.chars[f.leader];
      const cities = Object.values(s.cities).filter(c => c.controller === f.id).length;
      const pacts: Chip[] = [];
      if (passOn(s, f.id, s.player)) pacts.push({ icon: 'move', text: '可借其道', tone: 'good' });
      if (passOn(s, s.player, f.id)) pacts.push({ icon: 'move', text: '许其借道' });
      if (pactOn(s, 'trade', s.player, f.id) && st !== 'war') pacts.push({ icon: 'commerce', text: '互市', tone: 'good' });
      if (pactOn(s, 'goodwill', s.player, f.id)) pacts.push({ icon: 'reward', text: '结好', tone: 'good' });
      return { id: f.id, title: f.name.length <= 5 ? f.name : f.short, sub: lead?.name ?? '', art: lead ? portrait(lead, f.color, f.polity) : cardArt('factions', f.color, cities), portrait: !!lead, color: f.color, badge: `${cities} 城`,
        chips: [{ icon: ST_IC[st] ?? 'crown', text: STANCE_NAME[st] ?? st, tone: st === 'war' ? 'bad' : st === 'alliance' || st === 'overlord' ? 'good' : 'plain' }, ...pacts] };
    });
    this.modal('envoy', '外交', '点一家，定对策', [cardHand(cards, id => { this.closeModal(); setTimeout(() => s.factions[id].overlord === s.player ? this.formReward(id) : this.formEnvoy(id), 0); }, { stampText: '使' })], [this.cancelBtn()], 'wide');
  },

  /* ================= 势力 / 人物 ================= */
  /** 统一进度的一句话：阵营进度、剩余对手、本方直辖贡献与是否主导 */
  unityLine(this: App): string {
    const s = this.s!, u = unificationProgress(s);
    if (u.vassalOf) return `本方奉${s.factions[u.vassalOf]?.short ?? ''}号令，须先自立，方能一统 · 本方及所属 ${u.held}/${u.total}`;
    return `本方及所属 ${u.held}/${u.total}${u.rivals.length ? ` · 尚有对手 ${u.rivals.length} 家（盟友亦是对手）` : ''} · 天下只归一家`;
  },

  openFactions(this: App) {
    const s = this.s!;
    const list = h('div', { class: 'list', id: 'faction-table' });
    for (const f of Object.values(s.factions)) {
      if (f.id === 'local' || f.defunct) continue;
      const cities = Object.values(s.cities).filter(c => c.controller === f.id).length;
      const troops = Object.values(s.armies).filter(a => a.faction === f.id).reduce((n, a) => n + a.troops, 0) + Object.values(s.cities).filter(c => c.controller === f.id).reduce((n, c) => n + c.garrison, 0);
      const st = stance(s, s.player, f.id);
      const btn = f.id === s.player ? null : f.overlord === s.player ? h('button', { class: 'mini', onclick: () => { this.closeModal(); this.formReward(f.id); } }, ic('reward'), `服从 ${f.loyalty}`)
        : h('button', { class: 'mini', 'data-envoy': f.id, onclick: () => { this.closeModal(); this.formEnvoy(f.id); } }, ic('envoy'), '遣使');
      list.append(h('div', { class: 'lrow' },
        h('div', { class: 'coin', style: { background: f.color } }, POLITIES[f.polity].mark || f.short),
        h('div', { class: 'nm' }, h('b', null, f.name), h('small', null, `奉${POLITIES[f.polity].name} · ${cities} 城 · ${friendly(s, s.player, f.id) ? wan(troops) : roughTroops(troops)} 兵`)),
        h('span', { class: 'stance st-' + st }, STANCE_NAME[st] ?? st), btn));
    }
    const me = s.factions[s.player];
    if (me.overlord && !s.factions[me.overlord]?.defunct) {
      const pend = this.orders.some(o => o.kind === 'independence');
      list.prepend(h('div', { class: 'lrow mine-lord' }, h('div', { class: 'coin', style: { background: s.factions[me.overlord].color } }, ic('crown')),
        h('div', { class: 'nm' }, h('b', null, `奉${s.factions[me.overlord].name}号令`), h('small', null, `服从 ${me.loyalty ?? '—'} · 自立后不再受其节制，但部下忠诚者不悦`)),
        h('button', { class: 'mini', id: 'act-independence', disabled: pend, onclick: () => { this.closeModal(); this.addOrder({ id: this.newOrderId(), kind: 'independence' }); } }, ic('crown'), pend ? '已下令' : '自立')));
    }
    const u = unificationProgress(s);
    this.modal('factions', '天下诸家', `统一进度 ${u.held} / ${u.total}`, [
      h('div', { class: 'progress' }, h('i', { style: { width: (u.held / u.total * 100) + '%' } })),
      h('div', { class: 'note', id: 'unity-line' }, this.unityLine()),
      h('div', { class: 'note' }, `计入统一：${VICTORY_AREAS.join(' · ')}`),
      h('div', { class: 'note' }, `尚存对手：${u.rivals.join('、') || '无'}`),
      h('div', { class: 'sec-title' }, ic('factions'), '诸家'), list,
    ], [{ label: '关闭', icon: 'close', onclick: () => {} }]);
  },
};
