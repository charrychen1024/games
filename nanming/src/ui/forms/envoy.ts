/* 交涉表单：赠礼、遣使、赏赐下属 */
import type { EnvoyAim } from '../../core/types';
import { h, clear, fmt, wan } from '../dom';
import { portrait } from '../portrait';
import { cardHand, cardArt, type GameCard, type Chip } from '../cards';
import { stance, treasuryOf } from '../../core/state';
import { giftBonus, pactOn, passOn, aimError, AIM_NAME, envoyMonths, envoyScore } from '../../core/orders';
import type { App } from '../app';
import { STANCE_NAME, envoyNote } from '../common';

export const envoyForms = {
  /** 赠礼：三档银两，越厚把握越高 */
  formGift(this: App, target: string) {
    const s = this.s!, tr = treasuryOf(s, s.player), cap = tr ? s.cities[tr] : undefined;
    const cards: GameCard[] = [5000, 20000, 50000].map((v, i) => ({ id: String(v), title: `${wan(v)} 两`, art: cardArt('silver', '#a8781f', i), color: '#a8781f',
      chips: [{ icon: 'envoy', text: `把握 +${giftBonus(v)}`, tone: 'good' }, { icon: 'war', text: `主战 −${Math.min(15, Math.round(v / 4000))}`, tone: 'good' }],
      disabled: !cap || cap.silver < v ? '治所府库不足' : undefined }));
    this.modal('reward', `赠礼 · ${s.factions[target].short}`, '一年之内议事更易', [cardHand(cards, k => { this.closeModal(); this.addOrder({ id: this.newOrderId(), kind: 'gift', target, silver: +k }); }, { stampText: '赠' })], [this.cancelBtn()], 'wide');
  },

  formEnvoy(this: App, target: string, aim0?: EnvoyAim) {
    const s = this.s!;
    const list = this.freeChars().sort((a, b) => b.ab.wai - a.ab.wai);
    const st = stance(s, s.player, target);
    const tf = s.factions[target];
    if (!aim0) {
      // 对策卡：遣使所求（写把握：按可派之人中最好者估）＋赠礼、绝盟、宣战
      const best = (aim: EnvoyAim) => list.length ? Math.max(...list.slice(0, 6).map(c => envoyScore(s, s.player, { id: 'x', kind: 'envoy', char: c.id, target, aim }).score)) : 0;
      const A: [EnvoyAim, string, string, Chip[]][] = [
        ['alliance', 'envoy', '#3f7a4a', [{ icon: 'factions', text: '互不相攻', tone: 'good' }]],
        ['truce', 'hourglass', '#8c6a35', [{ icon: 'hourglass', text: '停战半年' }]],
        ['peace', 'ok', '#3f6f8f', [{ icon: 'war', text: '罢兵', tone: 'good' }]],
        ['passage', 'move', '#6d6f75', [{ icon: 'move', text: '一年通行', tone: 'good' }]],
        ['trade', 'commerce', '#b0702a', [{ icon: 'silver', text: '赋税 +5%', tone: 'good' }]],
        ['discord', 'ambush', '#5a3a6a', [{ icon: 'factions', text: '拆盟 · 动摇下属' }]],
      ];
      const cards: GameCard[] = A.map(([aim, icon, col, chips], i) => {
        const err = list.length ? aimError(s, s.player, target, aim) : '无人可出使';
        const sc = err ? 0 : Math.round(best(aim));
        return { id: aim, title: AIM_NAME[aim], art: cardArt(icon, col, i), color: col, chips: [...chips, ...(err ? [] : [{ icon: sc >= 55 ? 'ok' : sc >= 45 ? 'silver' : 'close', text: sc >= 55 ? '可望' : sc >= 45 ? '或要开价' : '难成', tone: sc >= 55 ? 'good' : sc >= 45 ? 'plain' : 'bad' } as Chip])], badge: err ? undefined : `把握 ${sc}`, disabled: err ?? undefined };
      });
      cards.push({ id: 'gift', title: '赠礼', art: cardArt('reward', '#a8781f', 7), color: '#a8781f', chips: [{ icon: 'silver', text: '送银结好', tone: 'plain' }, { icon: 'envoy', text: '议事更易', tone: 'good' }] });
      if (st === 'alliance') cards.push({ id: 'break', title: '绝盟', art: cardArt('close', '#7d1a12', 8), color: '#7d1a12', chips: [{ icon: 'war', text: '对方切齿', tone: 'bad' }] });
      if (st !== 'war') cards.push({ id: 'war', title: '宣战', art: cardArt('war', '#7d1a12', 9), color: '#7d1a12', chips: [{ icon: 'war', text: '即刻交兵', tone: 'bad' }] });
      this.sceneNext = { kind: 'parley', opts: { a: this.party(s.player), b: this.party(target), seed: s.turn } };
      this.modal('envoy', `外交 · ${tf.short}`, `${STANCE_NAME[st] ?? st}${passOn(s, target, s.player) ? ' · 可借其道' : ''}${passOn(s, s.player, target) ? ' · 许其借道' : ''}${st !== 'war' && pactOn(s, 'trade', s.player, target) ? ' · 互市中' : ''}`, [cardHand(cards, k => {
        this.closeModal();
        if (k === 'gift') return void setTimeout(() => this.formGift(target), 0);
        if (k === 'break') return void this.addOrder({ id: this.newOrderId(), kind: 'breakAlly', target });
        if (k === 'war') return void this.addOrder({ id: this.newOrderId(), kind: 'war', target });
        setTimeout(() => this.formEnvoy(target, k as EnvoyAim), 0);
      }, { stampText: '议' })], [{ label: '诸家', icon: 'factions', onclick: () => { setTimeout(() => this.openDiplomacy(), 0); } }, this.cancelBtn()], 'wide');
      return;
    }
    if (!list.length) { this.toast('无人可出使', 'close'); return; }
    const fc = s.factions[s.player].color, pol = s.factions[s.player].polity;
    const cards: GameCard[] = list.map(c => { const r = envoyScore(s, s.player, { id: 'x', kind: 'envoy', char: c.id, target, aim: aim0 }); const m = envoyMonths(s, c.id, tf.capital); return { id: c.id, title: c.name, sub: c.title, art: portrait(c, fc, pol), portrait: true,
      badge: `把握 ${Math.round(r.score)}`, chips: [{ icon: 'envoy', text: `外交 ${c.ab.wai}`, tone: c.ab.wai >= 60 ? 'good' : 'plain' }, { icon: r.score >= 55 ? 'ok' : r.score >= 45 ? 'silver' : 'close', text: r.score >= 55 ? '可望' : r.score >= 45 ? '或要开价' : '难成', tone: r.score >= 55 ? 'good' : r.score >= 45 ? 'plain' : 'bad' }, { icon: 'hourglass', text: m <= 1 ? '下月回报' : `约 ${m} 月后回报` }], note: envoyNote(r.factors, c.name) }; });
    this.sceneNext = { kind: 'parley', opts: { a: this.party(s.player), b: this.party(target), seed: s.turn } };
    this.modal('envoy', `遣使 · ${tf.short} · ${AIM_NAME[aim0]}`, `选使者 · 把握 55 可成`, [cardHand(cards, id => { this.closeModal(); this.addOrder({ id: this.newOrderId(), kind: 'envoy', char: id, target, aim: aim0 }); }, { stampText: '使' })], [{ label: '换一种所求', icon: 'envoy', onclick: () => { setTimeout(() => this.formEnvoy(target), 0); } }, this.cancelBtn()], 'wide');
  },

  formReward(this: App, vassal: string) {
    const s = this.s!;
    const cap = s.cities[s.factions[s.player].capital];
    const input = h('input', { type: 'range', min: 5000, max: Math.max(5000, Math.min(80000, cap.silver)), step: 5000, value: 20000 }) as HTMLInputElement;
    const big = h('div', { class: 'big-num' });
    // 服从以 100 为顶：写明从多少到多少、实增多少
    const loy = s.factions[vassal].loyalty ?? 50;
    const upd = () => { const gain = Math.min(15, Math.round(+input.value / 2500)), to = Math.min(100, loy + gain); clear(big).append(`${fmt(+input.value)} 两 `, h('span', { class: 'up', style: { fontSize: '18px' } }, `服从 ${loy} → ${to}（实增 ${to - loy}）`)); };
    input.oninput = upd; upd();
    this.modal('reward', `犒赏${s.factions[vassal].short}部`, `当前服从 ${s.factions[vassal].loyalty}`, [big, h('div', { class: 'field' }, input)],
      [this.cancelBtn(), { label: '犒赏', icon: 'ok', primary: true, id: 'reward-ok', onclick: () => this.addOrder({ id: this.newOrderId(), kind: 'reward', vassal, silver: +input.value }) }]);
  },
};
