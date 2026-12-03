/* 城中政令表单：方针、出兵、粜籴、劝饷、募兵、调拨、裁兵、撤离 */
import type { GameState, Policy } from '../../core/types';
import { h, clear, fmt, wan } from '../dom';
import { gameSelect, stepper, type SelOpt } from '../widgets';
import { portrait } from '../lazy';
import { cardHand, cardArt, type GameCard, type Chip } from '../cards';
import { NODE, neighbors } from '../../data/geography';
import { friendly, nodeName } from '../../core/state';
import { evacPlan } from '../../core/evacuate';
import { devStep, policyOutlook, advisePolicy, recruitSilverOf } from '../../core/develop';
import { POLICY_NAME, POLICY_HINT, cityForecast, levyGain, yearOutlook, reliefGrain, GRAIN_PER_SOLDIER, SILVER_PER_SOLDIER, SILVER_PER_FIELD_SOLDIER, RECRUIT_SILVER, DISBAND_SILVER, grainPrice, marketCap, tradeQuote, loanAmount } from '../../core/economy';
import { projectOrders, validateQueued, maxRecruit, recruitLeft } from '../../core/orders';
import { supplyRoute } from '../../core/route';
import type { App } from '../app';
import { POLICY_ICON, ic, face } from '../common';

export const cityForms = {
  formPolicy(this: App, node: string) {
    const s = this.s!, c = s.cities[node];
    const cur = (this.orders.find(o => o.kind === 'policy' && o.node === node) as any)?.policy ?? c.policy;
    const p = c.pop;
    const COL: Record<Policy, string> = { balanced: '#8c6a35', agri: '#5f8a3a', commerce: '#b0702a', fortify: '#6d6f75', relief: '#b5342a', edu: '#3f6f8f', levy: '#7d1a12' };
    const CH: Record<Policy, Chip[]> = {
      balanced: [{ icon: 'order', text: '按常例征收' }],
      agri: [{ icon: 'silver', text: `−${wan(p * 20)}/月`, tone: 'bad' }, { icon: 'agri', text: `农业 +${devStep(c.agri)}/月`, tone: 'good' }],
      commerce: [{ icon: 'silver', text: `−${wan(p * 15)}/月`, tone: 'bad' }, { icon: 'commerce', text: `商业 +${devStep(c.commerce)}/月`, tone: 'good' }],
      fortify: [{ icon: 'silver', text: `−${wan(p * 40 + 2000)}/月`, tone: 'bad' }, { icon: 'wall', text: '城防 +3/月', tone: 'good' }],
      relief: [{ icon: 'grain', text: `−${wan(reliefGrain(p))}/月`, tone: 'bad' }, { icon: 'minxin', text: '民心 +3/月', tone: 'good' }],
      edu: [{ icon: 'silver', text: `−${wan(p * 25)}/月`, tone: 'bad' }, { icon: 'edu', text: `文教 +${devStep(c.edu)}/月`, tone: 'good' }],
      levy: [{ icon: 'silver', text: `赋税 +${levyGain(c)}%`, tone: levyGain(c) > 0 ? 'good' : 'bad' }, { icon: 'minxin', text: '民心 −3/月', tone: 'bad' }, { icon: 'order', text: '吏治 −1/月', tone: 'bad' }],
    };
    // 每张卡写明：按已排的其他命令，选它之后本城本月粮、银结余各变成多少
    const others = this.orders.filter(o => !(o.kind === 'policy' && o.node === node));
    const ps = projectOrders(s, others), pc = ps.cities[node];
    const net = (k: Policy) => cityForecast({ ...ps, cities: { ...ps.cities, [node]: { ...pc, policy: k } } }, { ...pc, policy: k });
    const sg = (v: number) => `${v >= 0 ? '+' : '−'}${fmt(Math.abs(v))}`;
    const adv = advisePolicy(s, c);
    const cards: GameCard[] = (Object.keys(POLICY_NAME) as Policy[]).map((k, i) => { const f = net(k); return { id: k, title: POLICY_NAME[k], art: cardArt(POLICY_ICON[k], COL[k], i), chips: [...CH[k], { icon: 'grain', text: `本月结余 ${sg(f.grain.total)}`, tone: f.grain.total >= 0 ? 'good' : 'bad' }, { icon: 'silver', text: `本月结余 ${sg(f.silver.total)}`, tone: f.silver.total >= 0 ? 'good' : 'bad' }], note: (policyOutlook(s, c, k) ? policyOutlook(s, c, k) + '。' : '') + POLICY_HINT[k], on: k === cur, color: COL[k], badge: k === adv.policy ? '幕僚荐' : undefined }; });
    this.modal('policy', '方针', `${nodeName(node)} · 选一张，此后每月持续执行`, [h('div', { class: 'cnote', id: 'policy-advice' }, ic('appoint'), h('span', null, `幕僚建议“${POLICY_NAME[adv.policy]}”：${adv.why}。可不从。`)), cardHand(cards, k => { this.closeModal(); this.addOrder({ id: this.newOrderId(), kind: 'policy', node, policy: k as Policy }); }, { stampText: '令' })], [this.cancelBtn()], 'wide');
  },

  /** 出兵：从城中驻军抽人编成野战军，选一员将领统领 */
  formRaise(this: App, node: string, char?: string) {
    const s = this.s!, c = s.cities[node];
    if (c.garrison < 2000) { this.toast(`${nodeName(node)}驻军不足两千，出不了兵`, 'close'); return; }
    const list = this.freeChars().filter(x => !x.royal).sort((a, b) => b.ab.tong - a.ab.tong);
    if (!list.length) { this.toast('无将可用：所有将领都在统兵或出使', 'close'); return; }
    const fc = s.factions[s.player].color, pol = s.factions[s.player].polity;
    if (!char) {
      const cards: GameCard[] = list.map(x => ({ id: x.id, title: x.name, sub: x.title, art: portrait(x, fc, pol), portrait: true, badge: `统 ${x.ab.tong}`,
        chips: [{ icon: 'event', text: `谋 ${x.ab.mou}` }, { icon: 'morale', text: `忠 ${Math.round(x.att.loyalty)}`, tone: x.att.loyalty >= 60 ? 'good' : 'bad' }], note: `现在${nodeName(x.location)}` }));
      this.modal('army', '出兵 · 选将', `${nodeName(node)} · 驻军 ${wan(c.garrison)} · 统军越高，打仗越强`, [cardHand(cards, id => { this.closeModal(); setTimeout(() => this.formRaise(node, id), 0); }, { stampText: '将' })], [this.cancelBtn()], 'wide');
      return;
    }
    const ch = s.chars[char];
    const port = NODE[node].kind === 'port' || neighbors(node).some(n => n.route.kind === 'river' || n.route.kind === 'sea');
    let navy = false;
    const max = Math.floor((c.garrison - 1000) / 500) * 500;
    const n = stepper('raise-n', Math.min(max, Math.max(1000, Math.round(c.garrison / 2 / 500) * 500)), { step: 500, min: 1000, max, unit: '人', presets: [2000, 5000, 10000] });
    const kind = h('div', { class: 'grid-opts', style: { gridTemplateColumns: 'repeat(2, 1fr)' } });
    const paintKind = () => { clear(kind); for (const [k, icon, label, sub] of [[false, 'army', '陆军', '步骑火器'], [true, 'navy', '水师', port ? '战船，可走江海' : '此城不临江海']] as const) kind.append(h('button', { class: 'gopt' + (navy === k ? ' on' : ''), disabled: k && !port, 'data-navy': String(k), onclick: () => { navy = k; paintKind(); } }, ic(icon), h('b', null, label), h('small', null, sub))); };
    paintKind();
    this.modal('army', `出兵 · ${ch.name}统领`, `${nodeName(node)} · 驻军 ${wan(c.garrison)}，城中至少留一千`, [
      h('div', { class: 'raise-top' }, face(s, ch.id, 72, 'face round'), h('div', null, h('b', null, ch.name), h('small', null, `${ch.title} · 统 ${ch.ab.tong} 谋 ${ch.ab.mou}`))),
      h('div', { class: 'field' }, h('label', null, ic('troops'), '兵数'), n), kind,
    ], [this.cancelBtn(), { label: '出兵', icon: 'army', primary: true, id: 'raise-ok', onclick: () => this.addOrder({ id: this.newOrderId(), kind: 'raise', node, char, troops: n.value, navy }) ? undefined : false }]);
  },

  /** 粜籴：在本城市面买粮或卖粮 */
  formTrade(this: App, node: string) {
    // 报价按排令后的存粮存银（先调走粮再籴，价就按调走后的存量）
    const s = this.proj(), c = s.cities[node];
    if (s.sieges[node]) { this.toast(`${nodeName(node)}被围，市面断绝`, 'close'); return; }
    const cap = marketCap(s, c), used = c.tradeTurn === s.turn ? c.tradeN ?? 0 : 0, room = Math.max(0, cap - used);
    if (room < 100) { this.toast(`${nodeName(node)}本月市面已尽`, 'close'); return; }
    const silver = Math.max(0, c.silver), grain = Math.max(0, c.grain);
    const price = grainPrice(s, c);
    const maxBuy = Math.min(room, Math.floor(silver / (price * 1.25) / 100) * 100), maxSell = Math.min(room, Math.floor(grain / 100) * 100);
    let mode: 'buy' | 'sell' = maxBuy >= 100 ? 'buy' : 'sell';
    const input = h('input', { type: 'range', min: 100, step: 100, id: 'trade-n' }) as HTMLInputElement;
    const big = h('div', { class: 'big-num' }), costs = h('div', { class: 'costs' });
    const tabs = h('div', { class: 'tabs2' });
    const setMode = (m: 'buy' | 'sell') => {
      mode = m; const mx = m === 'buy' ? maxBuy : maxSell;
      input.max = String(Math.max(100, mx)); input.value = String(Math.min(mx, Math.max(100, Math.round(mx / 2 / 100) * 100))); input.disabled = mx < 100;
      clear(tabs).append(
        h('button', { class: 'tab2' + (m === 'buy' ? ' on' : ''), id: 'trade-buy', disabled: maxBuy < 100, onclick: () => setMode('buy') }, ic('grain'), '籴粮（花银买粮）'),
        h('button', { class: 'tab2' + (m === 'sell' ? ' on' : ''), id: 'trade-sell', disabled: maxSell < 100, onclick: () => setMode('sell') }, ic('silver'), '粜粮（卖粮得银）'));
      upd();
    };
    const upd = () => {
      const n = +input.value, q = tradeQuote(s, c, mode === 'buy' ? n : -n);
      big.textContent = `${mode === 'buy' ? '籴' : '粜'} ${fmt(n)} 石`;
      clear(costs).append(
        h('span', { class: 'cost ' + (mode === 'buy' ? 'bad' : 'good') }, ic('silver'), `${mode === 'buy' ? '−' : '+'}${fmt(q.silver)}`),
        h('span', { class: 'cost ' + (mode === 'buy' ? 'good' : 'bad') }, ic('grain'), `${mode === 'buy' ? '+' : '−'}${fmt(n)}`),
        h('span', { class: 'cost' }, ic('commerce'), `每石 ${q.unit.toFixed(2)} 两（市价 ${q.price.toFixed(2)}）`));
    };
    input.oninput = upd;
    this.modal('trade', '粜籴', `${nodeName(node)} · 市价每石 ${price.toFixed(2)} 两 · 本月市面尚容 ${fmt(room)} 石 · 量大则价不利`, [tabs, big, h('div', { class: 'field' }, input), costs],
      [this.cancelBtn(), { label: '成交', icon: 'ok', primary: true, id: 'trade-ok', onclick: () => { const n = +input.value; this.addOrder({ id: this.newOrderId(), kind: 'trade', node, grain: mode === 'buy' ? n : -n }); } }]);
    setMode(mode);
  },

  /** 劝捐助饷：立得一笔银，民心吏治受损，同城半年一次 */
  formLoan(this: App, node: string) {
    const s = this.proj(), c = s.cities[node];
    const err = validateQueued(this.s!, this.orders.filter(o => !(o.kind === 'loan' && o.node === node)), { id: 'x', kind: 'loan', node });
    if (err) { this.toast(err, 'close'); return; }
    const amt = loanAmount(s, c);
    this.modal('loan', '劝捐助饷', `${nodeName(node)} · 向城中绅商劝捐军饷`, [
      h('div', { class: 'big-num' }, `+${fmt(amt)} 两`),
      h('div', { class: 'costs' }, h('span', { class: 'cost good' }, ic('silver'), `+${fmt(amt)}`), h('span', { class: 'cost bad' }, ic('minxin'), '民心 −5'), h('span', { class: 'cost bad' }, ic('order'), '吏治 −2'), h('span', { class: 'cost' }, ic('hourglass'), '此城六个月内不能再劝')),
      h('div', { class: 'note' }, '府库告罄时的应急之法：人口越多、商业越盛、民心越稳，捐得越多。'),
    ], [this.cancelBtn(), { label: '劝捐', icon: 'ok', primary: true, id: 'loan-ok', onclick: () => { this.addOrder({ id: this.newOrderId(), kind: 'loan', node }); } }]);
  },

  formRecruit(this: App, node: string) {
    const s = this.s!;
    // 以排令后的局面为底：已排的募兵、劝捐、调拨、方针都算在内
    const ps = this.proj(), pc = ps.cities[node];
    const left = recruitLeft(ps, node);
    const unit = recruitSilverOf(pc, RECRUIT_SILVER);
    const max = Math.min(left, Math.floor(pc.silver / unit / 100) * 100);
    if (max < 100) { this.toast(left < 100 ? `${nodeName(node)}本月名额已满` : `${nodeName(node)}府库不足，募不到兵`, 'close'); return; }
    /** 再募 n 人之后的此城（与正式执行同一算法：募银、驻军、人口、民心） */
    const after = (n: number) => ({ ...pc, silver: pc.silver - n * unit, garrison: pc.garrison + n, pop: Math.round((pc.pop - n / 10000) * 100) / 100, minxin: Math.max(0, Math.round((pc.minxin - Math.round(n / 1500 * 10) / 10) * 10) / 10) });
    const stateWith = (n: number) => { const c2 = after(n); return { st: { ...ps, cities: { ...ps.cities, [node]: c2 } } as GameState, c2 }; };
    const fc = cityForecast(ps, pc);
    const ol0 = yearOutlook(ps, pc);
    const room = ol0.sustain;
    const input = h('input', { type: 'range', min: 100, max, step: 100, value: Math.min(max, Math.max(100, Math.min(1000, room || 1000))), id: 'recruit-n' }) as HTMLInputElement;
    const big = h('div', { class: 'big-num' });
    const costs = h('div', { class: 'costs' });
    const mark = h('div', { class: 'rq-mark' }, h('i'), h('small', null, `${ol0.months >= 12 ? '长期可养' : `余 ${ol0.months} 月可养`} ${fmt(room)}`));
    const proj = h('div', { class: 'rq-proj', id: 'recruit-proj' });
    const sg = (v: number) => `${v >= 0 ? '+' : '−'}${fmt(Math.abs(v))}`;
    const line = (icon: string, k: string, net0: number, net1: number, short: number | null, low: number, unit: string) =>
      h('div', { class: 'rq-row' + (net1 < 0 ? ' neg' : '') }, ic(icon), h('span', null, k),
        h('b', null, `${sg(net0)} → ${sg(net1)}`), h('small', { class: short ? 'warn' : '' }, short ? `${ol0.months >= 12 ? '一年内' : `剧本余 ${ol0.months} 月内`}第 ${short} 月起供给不足` : `${ol0.months >= 12 ? '一年内' : `剧本余 ${ol0.months} 月内`}最低约 ${wan(low)}`), h('em', null, unit));
    const upd = () => {
      const n = +input.value;
      const over = n > room;
      big.textContent = `${fmt(n)} 人`; big.classList.toggle('over', over);
      const { st, c2 } = stateWith(n);
      const f1 = cityForecast(st, c2), ol = yearOutlook(st, c2);
      clear(costs).append(
        h('span', { class: 'cost bad' }, ic('silver'), `募银 −${fmt(n * unit)}${unit < RECRUIT_SILVER ? '（商贾辐辏）' : ''}`),
        h('span', { class: 'cost bad' }, ic('pop'), `−${(n / 10000).toFixed(2)} 万口`),
        h('span', { class: 'cost bad' }, ic('minxin'), `民心 −${(n / 1500).toFixed(1)}`),
        h('span', { class: 'cost good' }, ic('troops'), `驻军 +${fmt(n)}`));
      clear(proj).append(h('div', { class: 'rq-h' }, `募后本城本月结余（已含其他已排命令；之后每人每月口粮 ${GRAIN_PER_SOLDIER} 石、饷银 ${SILVER_PER_SOLDIER} 两）`),
        line('grain', '粮', fc.grain.total, f1.grain.total, ol.shortGrain, ol.minGrain, '石'),
        line('silver', '银', fc.silver.total, f1.silver.total, ol.shortSilver, ol.minSilver, '两'),
        ...(over ? [h('div', { class: 'rq-warn' }, ic('urgent'), room > 0 ? `超出本城${ol0.months >= 12 ? '全年' : `剧本余下 ${ol0.months} 月`}结余可供养之数 ${fmt(n - room)} 人：要靠存粮存银、别城调拨，或编军出征后改由别城作粮台` : `本城${ol0.months >= 12 ? '全年' : `剧本余下 ${ol0.months} 月`}已无结余：所募之兵要靠存粮存银、别城调拨，或出征后由别城供养`)] : []));
    };
    input.oninput = upd; upd();
    const pctMark = Math.max(0, Math.min(100, (room - 100) / Math.max(1, max - 100) * 100));
    mark.style.left = pctMark + '%';
    mark.classList.toggle('hidden', room < 100 || room >= max);
    this.modal('recruit', '募兵', `${nodeName(node)} · 本月还可募 ${fmt(left)}（上限 ${fmt(maxRecruit(s.cities[node], s))}）· ${ol0.months >= 12 ? '长期可养约' : `剧本余 ${ol0.months} 月可养约`} ${fmt(room)}`, [big, h('div', { class: 'field rq-field' }, input, mark), costs, proj],
      [this.cancelBtn(), { label: '募兵', icon: 'ok', primary: true, id: 'recruit-ok', onclick: () => { this.addOrder({ id: this.newOrderId(), kind: 'recruit', node, troops: +input.value }); } }]);
  },

  formTransfer(this: App, from: string, to?: string) {
    const s = this.s!;
    const own = Object.values(s.cities).filter(c => c.controller === s.player);
    // 路程按实际可走的粮道算（绕开敌城、敌军、被围与停战之城），与月结同一条路
    const targetsOf = (f: string) => Object.values(s.cities).filter(c => c.id !== f && friendly(s, s.player, c.controller))
      .map(c => ({ c, leg: supplyRoute(s, s.player, f, c.id) }))
      .sort((a, b) => (a.leg.reason ? 999 : a.leg.days) - (b.leg.reason ? 999 : b.leg.days));
    const avail = (id: string, k: 'grain' | 'silver') => Math.max(0, s.cities[id][k] - this.pendingSpend(id, k));
    const toOpts = (f: string): SelOpt[] => targetsOf(f).map(({ c, leg }) => ({ value: c.id, label: nodeName(c.id), color: s.factions[c.controller].color,
      sub: s.factions[c.controller].short + (leg.reason ? ' · 不通' : ` · ${leg.days} 日`), tag: s.sieges[c.id] ? '被围' : undefined }));
    const status = h('div', { class: 'route-status', id: 'tr-status' });
    const grain = stepper('tr-grain', 10000, { step: 1000, max: avail(from, 'grain'), unit: '石', presets: [0, 5000, 10000, 50000], onChange: () => updStatus() });
    const silver = stepper('tr-silver', 0, { step: 1000, max: avail(from, 'silver'), unit: '两', presets: [0, 5000, 10000, 50000] });
    const toSel = gameSelect('tr-to', toOpts(from), to ?? '', () => updStatus());
    const fromSel = gameSelect('tr-from', own.map(c => ({ value: c.id, label: nodeName(c.id), sub: `粮 ${wan(c.grain)} · 银 ${wan(c.silver)}`, color: s.factions[c.controller].color })), from, v => {
      toSel.setOptions(toOpts(v)); grain.setMax(avail(v, 'grain')); silver.setMax(avail(v, 'silver')); updStatus();
    });
    const updStatus = () => {
      const leg = supplyRoute(s, s.player, fromSel.value, toSel.value);
      const months = Math.max(1, Math.ceil(leg.days / 30));
      const g = grain.value, lost = g - Math.round(g * leg.keep);
      const when = months > 1 ? `约 ${months} 个月后运到（每月重查前路；断道转投就近本城，散失三成，无城可投则散失）` : '本月送到';
      clear(status).append(ic(leg.reason ? 'close' : 'ok'), leg.reason ?? `路程 ${leg.days} 日，${when}${lost > 0 ? `；途耗粮约 ${fmt(lost)} 石（实到 ${fmt(g - lost)} 石），银不耗` : ''}`);
      status.className = 'route-status ' + (leg.reason ? 'bad' : 'good');
    };
    updStatus();
    this.modal('transfer', '调拨钱粮', '沿粮道运送 · 陆运最耗，水运省 · 路远的在途数月', [
      h('div', { class: 'tr-route' }, fromSel, h('div', { class: 'tr-arrow' }, ic('transfer')), toSel), status,
      h('div', { class: 'tr-amt' }, h('div', null, h('label', null, ic('grain'), '粮'), grain), h('div', null, h('label', null, ic('silver'), '银'), silver)),
    ], [this.cancelBtn(), { label: '调拨', icon: 'ok', primary: true, id: 'tr-ok', onclick: () => {
      if (!grain.value && !silver.value) { this.toast('粮、银至少调一样', 'close'); return false; }
      return this.addOrder({ id: this.newOrderId(), kind: 'transfer', from: fromSel.value, to: toSel.value, grain: grain.value, silver: silver.value }) ? undefined : false;
    } }]);
  },

  /** 裁兵：驻军或某军（army）若干人。写明每月省多少、遣散要花多少，府库不够时有多少人会流为盗匪 */
  formDisband(this: App, node: string, army?: string) {
    const ps = this.proj(), pc = ps.cities[node];
    const a = army ? ps.armies[army] : undefined;
    const have = a ? a.troops : pc.garrison - 500;
    if (have < 100) { this.toast(`${nodeName(node)}城中至少留 500 人，无可再裁`, 'close'); return; }
    const step = 100;
    const input = h('input', { type: 'range', min: step, max: have, step, value: Math.min(have, Math.max(step, Math.round(have / 4 / step) * step)), id: 'disband-n' }) as HTMLInputElement;
    const big = h('div', { class: 'big-num' });
    const costs = h('div', { class: 'costs' });
    const note = h('div', { class: 'rq-proj', id: 'disband-note' });
    const upd = () => {
      const n = +input.value;
      const owed = a ? Math.round((a.arrears ?? 0) * n / Math.max(1, a.troops)) : 0;
      const due = Math.round(n * DISBAND_SILVER) + owed;
      const paid = Math.min(due, Math.max(0, Math.floor(pc.silver)));
      const lost = due ? Math.round(n * (1 - paid / due) / 100) * 100 : 0;
      big.textContent = `${fmt(n)} 人${a && n >= a.troops ? '（全军遣散）' : ''}`;
      clear(costs).append(
        h('span', { class: 'cost bad' }, ic('silver'), `遣散银 −${fmt(paid)}${owed ? `（含欠饷 ${fmt(owed)}）` : ''}`),
        h('span', { class: 'cost good' }, ic('grain'), `每月省粮 ${fmt(Math.round(n * GRAIN_PER_SOLDIER))} 石`),
        h('span', { class: 'cost good' }, ic('silver'), `每月省饷 ${fmt(Math.round(n * (a ? SILVER_PER_FIELD_SOLDIER : SILVER_PER_SOLDIER)))} 两`),
        lost >= 300 ? h('span', { class: 'cost bad' }, ic('urgent'), `约 ${fmt(lost)} 人无资归乡，流为盗匪（民心、吏治下降）`) : h('span', { class: 'cost good' }, ic('pop'), '散兵归农，人口回升'));
      clear(note).append(h('div', { class: 'rq-h' }, `${nodeName(node)}府库存银 ${fmt(Math.floor(pc.silver))} 两 · 每人遣散银 ${DISBAND_SILVER} 两${a ? '，另结清所欠之饷' : ''}`));
    };
    input.oninput = upd; upd();
    this.modal('disband', a ? `裁兵 · ${a.name}` : '裁撤驻军', a ? `${a.name}现有 ${fmt(a.troops)} 人，驻${nodeName(node)}` : `${nodeName(node)}驻军 ${fmt(pc.garrison)} 人（至少留 500）`, [big, h('div', { class: 'field' }, input), costs, note],
      [this.cancelBtn(), { label: '裁兵', icon: 'ok', primary: true, id: 'disband-ok', onclick: () => { this.addOrder({ id: this.newOrderId(), kind: 'disband', node, ...(army ? { army } : {}), troops: +input.value }); } }]);
  },

  /** 撤离：选退往何城、百姓随迁否、焦土否；写明带走、留下、毁掉各几何，敌得什么 */
  formEvacuate(this: App, node: string, to?: string, people = false, scorch = false) {
    const s = this.s!, ps = this.proj(), c = ps.cities[node];
    const dests = Object.values(ps.cities).filter(x => x.controller === s.player && x.id !== node)
      .map(x => ({ x, p: evacPlan(ps, s.player, node, x.id, {}) })).filter(o => !o.p.error).sort((a, b) => a.p.days - b.p.days);
    if (!dests.length) { this.toast('无路可退：本方别无可通之城', 'close'); return; }
    const dest = to && dests.some(d => d.x.id === to) ? to : dests[0].x.id;
    const p = evacPlan(ps, s.player, node, dest, { people, scorch });
    const again = (t: string, pe: boolean, sc: boolean) => { this.closeModal(); setTimeout(() => this.formEvacuate(node, t, pe, sc), 0); };
    const pick = h('div', { class: 'grid-opts', id: 'evac-dests', style: { gridTemplateColumns: 'repeat(3, 1fr)' } }, ...dests.slice(0, 6).map(d =>
      h('button', { class: 'gopt' + (d.x.id === dest ? ' on' : ''), 'data-to': d.x.id, onclick: () => again(d.x.id, people, scorch) }, ic('city'), h('b', null, nodeName(d.x.id)), h('small', null, `${d.p.days} 日 · 驻 ${wan(d.x.garrison)}`))));
    const tog = (on: boolean, id: string, icon: string, label: string, tip: string, fn: () => void, disabled?: string) =>
      h('button', { class: 'segb' + (on ? ' on' : ''), id, disabled: !!disabled, 'data-tip': disabled ?? tip, onclick: fn }, ic(icon), label, disabled ? h('small', { class: 'tdi' }, disabled) : null);
    const opts = h('div', { class: 'seg', style: { margin: '8px 0' } },
      tog(people, 'evac-people', 'pop', '百姓随迁', '三成户口随军迁往，到后落籍（目的城民心 −3）；多带些粮', () => again(dest, !people, scorch), p.besieged ? '被围突围，百姓带不走' : undefined),
      tog(scorch, 'evac-scorch', 'fire', '焦土', '带不走的仓粮府库付之一炬、城防拆毁三成，敌得空城；本城民心 −20、户口 −5%', () => again(dest, people, !scorch)));
    const W = (n: number) => fmt(Math.round(n));
    const took = h('div', { class: 'costs', id: 'evac-take' },
      h('span', { class: 'cost good' }, ic('troops'), `兵 ${W(p.troops)}${p.besieged ? '（突围折三成）' : ''}`),
      h('span', { class: 'cost good' }, ic('silver'), `银 ${W(p.silver)}${p.besieged ? '（只带出一半）' : ''}`),
      h('span', { class: 'cost good' }, ic('grain'), p.besieged ? '粮带不走' : `粮 ${W(p.grain)}（挑夫所能）`),
      p.pop ? h('span', { class: 'cost good' }, ic('pop'), `百姓 ${p.pop} 万口`) : null);
    const left = h('div', { class: 'costs', id: 'evac-left' },
      p.burnt ? h('span', { class: 'cost bad' }, ic('fire'), `焚毁 粮 ${W(p.burnt.grain)}、银 ${W(p.burnt.silver)}，城防 −${p.burnt.wall}`) : null,
      !p.burnt && (p.leftGrain || p.leftSilver) ? h('span', { class: 'cost bad' }, ic('urgent'), `留给敌人 粮 ${W(p.leftGrain)}、银 ${W(p.leftSilver)}`) : null,
      h('span', { class: 'cost' }, ic('city'), `户口 ${Math.round((c.pop - p.pop) * 10) / 10} 万、每月赋税田粮归敌`));
    this.modal('exit', p.besieged ? `突围 · ${nodeName(node)}` : `撤离 · ${nodeName(node)}`, `驻军 ${fmt(c.garrison)} · 府库 ${wan(c.silver)} · 仓粮 ${wan(c.grain)} · 月末施行`, [
      h('div', { class: 'sec-title' }, ic('move'), '退往'), pick, opts,
      h('div', { class: 'sec-title' }, ic('ok'), `带走 · 路程 ${p.days} 日${p.months > 1 ? `，约 ${p.months} 月到` : '，本月到'}`), took,
      h('div', { class: 'sec-title' }, ic('close'), '留下'), left,
      h('div', { class: 'note' }, '撤后此城成空城，仍归本方，敌至即入。在途兵民钱粮列在“在途”表；目的城若先失，就近转投本方别城（散失三成）。')],
      [this.cancelBtn(), { label: p.besieged ? '突围' : '撤离', icon: 'exit', primary: true, id: 'evac-ok', onclick: () => { this.addOrder({ id: this.newOrderId(), kind: 'evacuate', node, to: dest, ...(people ? { people } : {}), ...(scorch ? { scorch } : {}) }); } }], 'wide');
  },
};
