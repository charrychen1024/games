/* 军务表单：号令下属、加派、军略、在途 */
import type { Order, ArmyOrder, Army } from '../../core/types';
import { h, clear, fmt } from '../dom';
import { shortDate } from '../../core/calendar';
import { hostile, nodeName, treasuryOf } from '../../core/state';
import { transitOf, etaText, type TransitItem } from '../../core/transit';
import { forageShare } from '../../core/economy';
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

  /** 军略：行军快慢、粮秣取给、营垒。不占政令次数，下月起照行 */
  conductPanel(this: App, a: Army) {
    const s = this.s!;
    const pend = this.orders.filter(o => o.kind === 'conduct' && o.army === a.id) as Extract<Order, { kind: 'conduct' }>[];
    type K = 'pace' | 'forage' | 'camp' | 'tactic' | 'captives';
    const cur: Record<K, unknown> = { pace: a.pace ?? null, forage: a.forage ?? null, camp: !!a.camp, tactic: a.tactic ?? null, captives: a.captives ?? null };
    for (const o of pend) for (const k of Object.keys(cur) as K[]) if ((o as any)[k] !== undefined) cur[k] = (o as any)[k];
    const set = (k: K, v: unknown) => {
      this.orders = this.orders.filter(o => !(o.kind === 'conduct' && o.army === a.id && (o as any)[k] !== undefined));
      const now = k === 'camp' ? !!a.camp : (a as any)[k] ?? null;
      if (now !== v) this.addOrder({ id: this.newOrderId(), kind: 'conduct', army: a.id, [k]: v } as Order);
      else { this.renderAll(); }
    };
    const fs = Math.round(forageShare(s, a.faction) * 100);
    const here = s.cities[a.location];
    const inFoe = !!here && hostile(s, a.faction, here.controller);
    const row = (label: string, opts: [unknown, string, string, string][], k: K, v: unknown) =>
      h('div', { class: 'conduct-row' }, h('span', { class: 'k' }, label), h('div', { class: 'seg' }, ...opts.map(([val, icon, name, tip]) =>
        h('button', { class: 'segb' + (v === val ? ' on' : ''), id: `conduct-${k}-${String(val)}`, 'data-tip': tip, onclick: () => set(k, val) }, ic(icon), name))));
    return h('div', { class: 'conduct', id: 'army-conduct' },
      h('div', { class: 'sec-title' }, ic('policy'), '军略', h('small', null, ' · 不占政令，下月起照行')),
      row('行军', [['steady', 'hold', '稳进', '每日行程七成五；沿途休整，每走一日士气 +0.3（至多 80）'], [null, 'move', '常行', '常例'], ['forced', 'charge', '急行', '每日行程一倍半，先敌而至；每走一日士气 −0.6、掉队千分之一点五']], 'pace', cur.pace),
      row('战法', [[null, 'event', '应变', '临阵应变，由部将按敌情指挥'], ['rush', 'charge', '强攻', '各营战力 +10%、全军压上不轻退；阵脚稍易动摇。撞上坚守营垒之敌则吃亏（营垒更坚），也易中诱敌之计'],
        ['lure', 'ambush', '诱敌', `佯败诱敌入伏：谋略不逊于敌便有成算（主将谋 ${s.chars[a.commander]?.ab.mou ?? '?'}），敌若强攻更易中计；敌将谋略高出十点以上则被识破，反致阵脚松动`],
        ['night', 'night', '夜袭', '为攻方时乘夜劫营：谋略、骑兵多、雾天成算高，雨天低；得手敌军士气体力大挫，失手己方疲惫。敌坚守营垒则多半有备']], 'tactic', cur.tactic),
      row('降卒', [[null, 'troops', '常例', '野战不收降卒；破城收残卒两成'], ['absorb', 'recruit', '收编', '野战得胜收败兵一成余至四分之一、破城收残卒三成五，并入本军；新附之卒士气低，拉低全军士气'],
        ['release', 'minxin', '释归', '降卒一概放还乡里：所在城民心上升，仁义之名一年内各城劝降 +8%']], 'captives', cur.captives),
      row('粮秣', [[null, 'grain', '粮台', `由粮台支粮饷（本家常例 ${fs}% 取于地方）`], ['forage', 'agri', '就粮', `取于地方增至 ${Math.min(90, fs + 35)}%，省粮台；分兵征敛行军慢一成五，所在城民心多降`],
        ['plunder', 'storm', '抄掠', `${inFoe ? '' : '（须在敌城下才抄掠，否则同就粮）'}在敌城：粮饷全取于敌，掳银解回粮台，士气 +4；敌城户口、民心大坏；纵掠之名一年内各城更不肯降`]], 'forage', cur.forage),
      row('营垒', [[false, 'move', '不扎营', '随时可动'], [true, 'wall', '坚守营垒', '驻扎不动时，敌来攻则据营而守：所受伤损八成、阵脚更稳，部将不轻出；行军之月不生效']], 'camp', cur.camp));
  },

  /** 在途：运送钱粮、使者、行军、拖延的号令——从哪到哪、约何时到、走了几成、有无变故 */
  openTransit(this: App) {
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
