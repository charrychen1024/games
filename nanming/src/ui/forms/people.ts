/* 用人表单：招贤、任命、劝降、处置俘虏 */
import type { Order, Character } from '../../core/types';
import { h, fmt } from '../dom';
import { portrait } from '../portrait';
import { cardHand, cardArt, type GameCard, type Chip } from '../cards';
import { traitsOf, TRAITS, govEffects, governorOf, prisonerOdds, ransomOf, ransomError, SEEK_SILVER, SEEK_COOLDOWN } from '../../core/people';
import { nodeName, charName } from '../../core/state';
import { monthlyIncome } from '../../core/economy';
import { validateQueued, envoyMonths, persuadeChance } from '../../core/orders';
import type { App } from '../app';
import { ic } from '../common';

export const peopleForms = {
  freeChars(this: App): Character[] {
    const s = this.s!;
    const busy = new Set([...Object.values(s.armies).map(a => a.commander), ...s.missions.map(m => (m.order as any).char)]);
    for (const o of this.orders) if ('char' in o) busy.add((o as any).char);
    return Object.values(s.chars).filter(c => c.faction === s.player && c.status === 'active' && !busy.has(c.id) && c.id !== s.factions[s.player].leader);
  },

  charPicker(this: App, list: Character[], key: 'zheng' | 'wai', onPick: (id: string) => void, extra?: (c: Character) => string): HTMLElement {
    const box = h('div', { class: 'list' });
    for (const c of list) box.append(h('button', { class: 'opt', 'data-char': c.id, onclick: () => onPick(c.id) },
      h('div', { class: 'coin', style: { background: '#7d1a12' } }, c.name.slice(0, 1)),
      h('div', { style: { flex: '1' } }, h('b', null, c.name), h('small', null, `${c.title} · 在${nodeName(c.location)}`)),
      h('span', { class: 'chipnum' }, extra ? extra(c) : `${key === 'zheng' ? '政' : '外'} ${c.ab[key]}`)));
    return box;
  },

  /** 特长小签：名称与说明 */
  traitChips(this: App, c: Character): HTMLElement | null {
    const ts = traitsOf(c);
    if (!ts.length) return null;
    return h('div', { class: 'traits' }, ...ts.map(t => h('span', { class: 'trait ' + TRAITS[t].tone, 'data-tip': TRAITS[t].desc }, ic(TRAITS[t].icon), TRAITS[t].name)));
  },

  formSeek(this: App, node: string) {
    const s = this.s!;
    const err = validateQueued(s, this.orders.filter(o => !(o.kind === 'seek' && o.node === node)), { id: 'x', kind: 'seek', node });
    if (err) { this.toast(err, 'close'); return; }
    const c = s.cities[node];
    const vacant = !governorOf(s, c);
    const edu = c.edu;
    const odds = Math.round((0.06 + Math.max(0, edu - 50) / 400) * 100);
    this.modal('seek', '招贤', `${nodeName(node)} · 延请本地的举人、乡绅、营将出仕`, [
      h('div', { class: 'big-num' }, ic('chars'), ' 一人应招'),
      h('div', { class: 'costs' }, h('span', { class: 'cost bad' }, ic('silver'), `−${fmt(SEEK_SILVER)} 两`), h('span', { class: 'cost' }, ic('edu'), `文教 ${Math.round(edu)}`), h('span', { class: 'cost good' }, ic('star'), `出众者约 ${odds}%`), h('span', { class: 'cost' }, ic('hourglass'), `此城 ${SEEK_COOLDOWN} 个月内不能再招`)),
      h('div', { class: 'note' }, `应招者多是寻常之才（能力四五十），文教越高越多能吏，偶有出众者并带特长。${vacant ? '本城现无主官，来者暂署主官，吏治、民心从此逐月向其所能靠拢。' : '本城已有主官，来者可另行任命到缺官的城。'}`),
    ], [this.cancelBtn(), { label: '招贤', icon: 'ok', primary: true, id: 'seek-ok', onclick: () => { this.addOrder({ id: this.newOrderId(), kind: 'seek', node }); } }]);
  },

  formAppoint(this: App, node: string) {
    const s = this.s!;
    const list = this.freeChars().filter(c => s.cities[node].governor !== c.id).sort((a, b) => b.ab.zheng - a.ab.zheng);
    if (!list.length) { this.toast('无人可用', 'close'); return; }
    const postOf = (id: string) => Object.values(s.cities).find(c => c.governor === id)?.id;
    const fc = s.factions[s.player].color, pol = s.factions[s.player].polity;
    // 收入写成相对现任的实数差：赋税（两）与田粮（石）每月各增减多少；调离别城的，写那城少了多少
    const incomeWith = (city: string, gov: string | undefined) => { const c0 = s.cities[city]; const t = { ...s, cities: { ...s.cities, [city]: { ...c0, governor: gov } } }; const i = monthlyIncome(t, t.cities[city]); return { sv: i.silver, gr: i.grain }; };
    const now = incomeWith(node, s.cities[node].governor);
    const sg = (v: number) => `${v >= 0 ? '+' : '−'}${fmt(Math.abs(v))}`;
    const c0 = s.cities[node];
    /** 吏治、民心会趋向何处（与本城现值相比） */
    const driftChip = (g: Character): Chip => { const e = govEffects({ ...s, chars: { ...s.chars, [g.id]: { ...g, faction: c0.controller, status: 'active' } }, cities: { ...s.cities, [node]: { ...c0, governor: g.id } } }, { ...c0, governor: g.id });
      const o = Math.min(95, e.orderTarget ?? 0), m = Math.min(95, e.minxinTarget ?? 0);
      return { icon: 'order', text: `吏治→${o} 民心→${m}`, tone: o >= c0.order && m >= c0.minxin ? 'good' : o < c0.order - 5 && m < c0.minxin - 5 ? 'bad' : 'plain' }; };
    const cards: GameCard[] = list.map(c => { const p = postOf(c.id); const w = incomeWith(node, c.id); const dS = w.sv - now.sv, dG = w.gr - now.gr;
      const lost = p ? (() => { const a0 = incomeWith(p, c.id), a1 = incomeWith(p, undefined); return { sv: a1.sv - a0.sv, gr: a1.gr - a0.gr }; })() : null;
      return { id: c.id, title: c.name, sub: c.title, art: portrait(c, fc, pol), portrait: true, badge: `政 ${c.ab.zheng}`,
      chips: [{ icon: 'silver', text: `赋税 ${sg(dS)}/月`, tone: dS >= 0 ? 'good' : 'bad' }, { icon: 'grain', text: `田粮 ${sg(dG)}/月`, tone: dG >= 0 ? 'good' : 'bad' }, driftChip(c),
        ...traitsOf(c).map(t => ({ icon: TRAITS[t].icon, text: TRAITS[t].name, tone: TRAITS[t].tone })), { icon: 'morale', text: `忠 ${Math.round(c.att.loyalty)}`, tone: c.att.loyalty >= 60 ? 'good' : 'bad' }],
      note: p ? `调离${nodeName(p)}：那城每月赋税 ${sg(lost!.sv)}、田粮 ${sg(lost!.gr)}` : `现在${nodeName(c.location)}` }; });
    this.modal('appoint', '任命主官', `${nodeName(node)} · 与现任${s.cities[node].governor ? charName(s, s.cities[node].governor) : '（佚名）'}相比，本城每月收入的增减`, [cardHand(cards, id => { this.closeModal(); this.addOrder({ id: this.newOrderId(), kind: 'appoint', node, char: id }); }, { stampText: '任' })], [this.cancelBtn()], 'wide');
  },

  formPersuade(this: App, node: string) {
    const s = this.s!;
    const list = this.freeChars().sort((a, b) => b.ab.wai - a.ab.wai);
    if (!list.length) { this.toast('无人可出使', 'close'); return; }
    const fc = s.factions[s.player].color, pol = s.factions[s.player].polity;
    // 成算只给大概（五分一档）；回报月份按使者所在地到此城的路程；不成时约两成被扣
    const months = (id: string) => envoyMonths(s, id, node);
    const c0 = s.cities[node], gov = c0.governor ? s.chars[c0.governor] : undefined, of = s.factions[c0.controller];
    const head = gov && of && of.leader === gov.id && !of.admin && c0.controller !== 'local';
    const cards: GameCard[] = list.map(c => { const r = persuadeChance(s, s.player, c.id, node); const m = months(c.id); return { id: c.id, title: c.name, sub: c.title, art: portrait(c, fc, pol), portrait: true, badge: `约${Math.round(r.p * 20) * 5}%`,
      chips: [{ icon: 'envoy', text: `外交 ${c.ab.wai}`, tone: c.ab.wai >= 60 ? 'good' : 'plain' }, { icon: 'hourglass', text: m <= 1 ? '下月回报' : `约 ${m} 月后回报`, tone: m > 1 ? 'bad' : 'plain' }], note: r.factors.slice(0, 2).join(' · ') }; });
    this.sceneNext = { kind: 'parley', opts: { a: this.party(s.player), b: this.party(c0.controller), seed: s.turn } };
    this.modal('persuade', '遣使劝降', `${nodeName(node)} · 右上角是大约的成算 · 使者在途不能另派，不成时约两成被扣${head ? ` · 守将是${of!.name}之主：劝成则诸将或随之整镇改奉，或只得此城` : ''}`, [cardHand(cards, id => { this.closeModal(); this.addOrder({ id: this.newOrderId(), kind: 'persuade', char: id, node }); }, { stampText: '使' })], [this.cancelBtn()], 'wide');
  },

  /** 处置俘虏：四种处置各写后果、成算与依据；月末施行，占一道政令 */
  formPrisoner(this: App, id: string) {
    const s = this.s!, c = s.chars[id];
    const queued = this.orders.find(o => o.kind === 'prisoner' && o.char === id) as Extract<Order, { kind: 'prisoner' }> | undefined;
    const odds = prisonerOdds(s, s.player, id);
    const old = s.factions[c.faction];
    const price = ransomOf(c), rErr = ransomError(s, id);
    const pc = Math.round(odds.p * 100);
    const COL = { recruit: '#3f6f8f', ransom: '#b0702a', release: '#5f8a3a', execute: '#7d1a12' } as const;
    const ICON = { recruit: 'persuade', ransom: 'silver', release: 'minxin', execute: 'war' } as const;
    const cards: GameCard[] = ([
      ['recruit', '劝降', [{ icon: 'persuade', text: `成算约 ${pc}%`, tone: pc >= 30 ? 'good' : 'bad' }, { icon: 'chars', text: '成则改投、可任用' }], `不成则降意 +5，下月可再劝。依据：${odds.factors.join('；')}`],
      ['ransom', '索赎', rErr ? [{ icon: 'close', text: rErr, tone: 'bad' }] : [{ icon: 'silver', text: `+${fmt(price)} 两`, tone: 'good' }, { icon: 'chars', text: `放回${old?.short ?? '旧主'}` }], `向${old?.name ?? '旧主'}索银赎人，银入本方治所府库；才高者价高。此人回去后仍为敌用。`],
      ['release', '释放', [{ icon: 'minxin', text: '各城民心 +1', tone: 'good' }, { icon: 'war', text: '其人主战 −10', tone: 'good' }], `以礼遣归${old?.name ?? '旧主'}，得宽厚之名；此人对我方敌意减轻，日后或可招抚。`],
      ['execute', '处斩', [{ icon: 'war', text: `${old?.short ?? '旧主'}上下主战 +5`, tone: 'bad' }, { icon: 'morale', text: '本方主战之臣忠诚 +1' }], '永绝后患；但其旧主上下同仇，更难议和、招抚。'],
    ] as const).map(([k, title, chips, note], i) => ({ id: k, title, art: cardArt(ICON[k], COL[k], i), chips: [...chips] as Chip[], note, on: queued?.act === k, color: COL[k], disabled: k === 'ransom' && rErr ? rErr : undefined }));
    this.modal('prisoner', `处置 · ${c.name}`, `${c.title} · 原属${old?.name ?? '—'} · 月末施行，占一道政令`, [
      h('div', { class: 'cnote', id: 'prisoner-note' }, ic('info'), h('span', null, queued ? `已定“${({ recruit: '劝降', release: '释放', execute: '处斩', ransom: '索赎' } as const)[queued.act]}”，月末结算时施行。可另选一张改换，或撤销。` : '选一张。处置在月末结算时施行，结果见当月军情；结算之前可以改换或撤销。')),
      cardHand(cards, k => {
        if (k === 'ransom' && rErr) { this.toast(rErr, 'close'); return; }
        this.closeModal();
        this.orders = this.orders.filter(o => !(o.kind === 'prisoner' && o.char === id));
        this.addOrder({ id: this.newOrderId(), kind: 'prisoner', char: id, act: k as 'recruit' | 'release' | 'execute' | 'ransom' });
        this.openChars('prisoners');
      }, { stampText: '定' })],
      [...(queued ? [{ label: '撤销处置', icon: 'close', id: 'prisoner-undo', onclick: () => { this.removeOrder(queued.id); setTimeout(() => this.openChars('prisoners'), 0); } }] : []), { label: '再想想', icon: 'hourglass', onclick: () => { setTimeout(() => this.openChars('prisoners'), 0); } }], 'wide');
  },
};
