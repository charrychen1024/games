/* 军务表单：号令下属、加派、军略、在途 */
import type { ArmyOrder } from '../../core/types';
import { h, clear, fmt } from '../dom';
import { shortDate } from '../../core/calendar';
import { nodeName, treasuryOf } from '../../core/state';
import { transitOf, etaText, type TransitItem } from '../../core/transit';
import { obedience, armyOrderText } from '../../core/orders';
import type { App } from '../app';
import { ic } from '../common';

export const armyForms = {
  formCommand(this: App, army: string, order: ArmyOrder) {
    const s = this.s!;
    const a = s.armies[army], f = s.factions[a.faction];
    const silver = h('input', { type: 'range', min: 0, max: Math.min(60000, s.cities[treasuryOf(s, s.player)]?.silver ?? 0), step: 2000, value: 0, id: 'cmd-silver' }) as HTMLInputElement;
    const big = h('div', { class: 'big-num', style: { fontSize: '22px' } });
    const est = h('div', { id: 'cmd-est' });
    const upd = () => {
      // 与正式执行同序：先发犒银（服从随之上升），再看是否奉命
      const v = +silver.value, loy = f.loyalty ?? 50, bonus = Math.min(5, Math.round(v / 4000));
      const ld = s.chars[f.leader];
      const t = { ...s, factions: { ...s.factions, [a.faction]: { ...f, loyalty: Math.min(100, loy + bonus) } },
        chars: ld ? { ...s.chars, [ld.id]: { ...ld, att: { ...ld.att, loyalty: Math.max(0, Math.min(100, ld.att.loyalty + bonus)) } } } : s.chars };
      const r = obedience(t, s.player, { id: 'x', kind: 'command', vassal: a.faction, army, order, silver: v }, false);
      big.textContent = `犒银 ${fmt(+silver.value)} 两`;
      clear(est).append(this.gauge(r.score, r.factors, '服从（临事 ±10）'));
    };
    silver.oninput = upd; upd();
    this.modal('urgent', `号令${f.short}部`, `${a.name} · ${armyOrderText(order)}`, [est, big, h('div', { class: 'field' }, h('label', null, ic('silver'), '犒银'), silver)],
      [this.cancelBtn(), { label: '传令', icon: 'ok', primary: true, id: 'cmd-ok', onclick: () => this.addOrder({ id: this.newOrderId(), kind: 'command', vassal: a.faction, army, order, silver: +silver.value }) }]);
  },

  formReinforce(this: App, army: string) {
    const s = this.s!;
    const a = s.armies[army], c = s.cities[a.location];
    const input = h('input', { type: 'range', min: -(c.garrison - 500), max: a.troops - 500, step: 500, value: 0 }) as HTMLInputElement;
    const big = h('div', { class: 'big-num', style: { fontSize: '22px' } });
    const upd = () => { const n = +input.value; big.textContent = n >= 0 ? `军 → 城  ${fmt(n)}` : `城 → 军  ${fmt(-n)}`; };
    input.oninput = upd; upd();
    this.modal('reinforce', '互拨兵员', `${a.name} ⇄ ${nodeName(a.location)}`, [big, h('div', { class: 'field' }, input)],
      [this.cancelBtn(), { label: '确定', icon: 'ok', primary: true, onclick: () => { if (+input.value) this.addOrder({ id: this.newOrderId(), kind: 'reinforce', node: a.location, army, troops: +input.value }); } }]);
  },

  /** 在途：运送钱粮、使者、行军、拖延的号令——从哪到哪、约何时到、走了几成、有无变故 */
  openTransit(this: App) {
    if (this.hintStep === 7) this.advanceHint(8);   // 开局第八步：人物与在途，开其一即可
    const s = this.s!;
    const list = transitOf(s);
    const KIND: Record<TransitItem['kind'], [string, string]> = { convoy: ['transfer', '运送'], mission: ['envoy', '出使'], march: ['move', '行军'], delayed: ['hourglass', '号令'] };
    const body = list.length ? list.map(t => h('div', { class: 'transit' + (t.warn ? ' warn' : ''), 'data-kind': t.kind, onclick: t.node ? () => { this.closeModal(); this.map.flyTo(t.node!); this.selectNode(t.node!); } : undefined },
      h('div', { class: 'transit-h' }, ic(KIND[t.kind][0]), h('small', null, KIND[t.kind][1]), h('b', null, t.title), h('span', { class: 'eta' }, etaText(s, t.eta))),
      h('div', { class: 'transit-d' }, t.detail, t.sent !== undefined ? ` · ${shortDate(t.sent)}发` : ''),
      t.progress !== null ? h('div', { class: 'transit-bar' }, h('i', { style: { width: Math.round(t.progress * 100) + '%' } })) : null,
      t.warn ? h('div', { class: 'transit-w' }, ic('urgent'), t.warn) : null))
      : [h('div', { class: 'note' }, '眼下没有在途之事。远处调拨钱粮、遣使劝降、大军远行，都会列在这里。')];
    this.modal('hourglass', '在途', `${list.length} 件 · 点一件看目的地`, [h('div', { class: 'transit-list', id: 'transit-list' }, ...body)], [{ label: '知道了', icon: 'ok', onclick: () => {} }], 'wide');
  },
};
