/* 政令台：选中城池后底部的一排政令 */
import type { Order } from '../../core/types';
import { h, $, clear, wan } from '../dom';
import gsap from 'gsap';
import { click } from '../audio';
import { governorOf, SEEK_SILVER } from '../../core/people';
import { isReduced } from '../motion';
import { NODE } from '../../data/geography';
import { friendly, hostile } from '../../core/state';
import { orderBudget, ordersUsed, recruitLeft } from '../../core/orders';
import type { App } from '../app';
import { ic } from '../common';
import { cmdAttr } from '../input/commands';
import { fadeEdges } from '../layout/fade';

export const dock = {
  /** 政令台：选中城池时浮在地图下方，与右侧看板分开。按 1—7 也可下令 */
  renderDock(this: App, id: string | null) {
    const dock = $('#cmddock');
    clear(dock);
    const s = this.s;
    if (!s || !id || !s.cities[id] || this.resolving || s.ended) { dock.classList.add('hidden'); return; }
    const c = s.cities[id];
    const ctrl = s.factions[c.controller];
    const mine = c.controller === s.player, vassal = !mine && ctrl.overlord === s.player;
    const has = (k: Order['kind']) => this.orders.some(o => o.kind === k && ((o as any).node === id || (o as any).from === id));
    /** sub：决策信息（可募多少、花多少、代价），平板上直接写在按钮下（规格 D3-1） */
    type Cmd = { id: string; icon: string; label: string; tip: string; fn: () => void; done?: boolean; primary?: boolean; free?: boolean; sub?: string };
    const cmds: Cmd[] = [];
    if (mine) cmds.push(
      { id: 'act-policy', icon: 'policy', label: '方针', tip: '定下本城逐月照行的方针', fn: () => this.formPolicy(id), done: has('policy') },
      { id: 'act-recruit', icon: 'recruit', label: '募兵', tip: `本月最多再募 ${wan(recruitLeft(s, id))} 人`, fn: () => this.formRecruit(id), done: has('recruit'), sub: wan(recruitLeft(s, id)) },
      { id: 'act-disband', icon: 'troops', label: '裁兵', tip: '裁撤驻军，省口粮饷银（每人遣散银半两，给不足则散兵为盗）', fn: () => this.formDisband(id), done: this.orders.some(o => o.kind === 'disband' && o.node === id && !o.army) },
      { id: 'act-raise', icon: 'army', label: '出兵', tip: '抽驻军编成一军，择将统领', fn: () => this.formRaise(id), done: this.orders.some(o => o.kind === 'raise' && o.node === id), primary: c.garrison >= 3000 },
      { id: 'act-transfer', icon: 'transfer', label: '调拨', tip: '把钱粮运往别城', fn: () => this.formTransfer(id), done: has('transfer') },
      { id: 'act-evacuate', icon: 'exit', label: s.sieges[id] ? '突围' : '撤离', tip: s.sieges[id] ? '弃城突围：守军七成、府库一半退往本方另一城' : '弃此城而走：兵、银、粮（可连百姓）退往本方另一城，可焦土', fn: () => this.formEvacuate(id), done: has('evacuate') },
      { id: 'act-trade', icon: 'grain', label: '粜籴', tip: '买粮卖粮', fn: () => this.formTrade(id), done: has('trade') },
      { id: 'act-loan', icon: 'silver', label: '劝饷', tip: '向绅商劝捐银两（伤民心）', fn: () => this.formLoan(id), done: has('loan'), sub: '民心降' },
      { id: 'act-appoint', icon: 'appoint', label: '任命', tip: '派人主政此城', fn: () => this.formAppoint(id), done: has('appoint') },
      { id: 'act-seek', icon: 'chars', label: '招贤', tip: `花 ${SEEK_SILVER} 两延请本地人物；本城无主官则暂署`, fn: () => this.formSeek(id), done: has('seek'), primary: !governorOf(s, c), sub: `${SEEK_SILVER}两` });
    else if (vassal) cmds.push(
      { id: 'act-reward', icon: 'reward', label: '犒赏', tip: `犒赏${ctrl.short}部，提高服从`, fn: () => this.formReward(c.controller) },
      { id: 'act-supply', icon: 'transfer', label: '拨粮', tip: '从治所拨钱粮给此城', fn: () => this.formTransfer(s.factions[s.player].capital, id) });
    else if (!friendly(s, s.player, c.controller)) {
      // 城下我军：一键合兵攻城或围困（各军各下一道攻城令，同月同城即合成一战）
      const gate = Object.values(s.armies).filter(a => a.faction === s.player && a.location === id && a.progress === 0);
      if (gate.length && hostile(s, s.player, c.controller)) {
        const n = gate.reduce((m, a) => m + a.troops, 0);
        const set = (assault: boolean) => { for (const a of gate) this.addOrder({ id: this.newOrderId(), kind: 'army', army: a.id, order: { kind: 'siege', target: id, assault } }); this.refreshPanel(); };
        const sieging = (assault: boolean) => gate.every(a => this.orders.some(o => o.kind === 'army' && o.army === a.id && o.order.kind === 'siege' && o.order.assault === assault));
        const vas = Object.values(s.armies).filter(a => a.location === id && a.progress === 0 && s.factions[a.faction]?.overlord === s.player).length;
        const who = gate.length > 1 ? `${gate.length} 支合兵 ${wan(n)}` : `${gate[0].name} ${wan(n)}`;
        cmds.push(
          { id: 'act-storm', icon: 'storm', label: gate.length > 1 ? '合兵攻城' : '攻城', tip: `${who}，本月一齐攻城（合成一战）。也可在各军面板分别下令：攻者入战，围者留在城外不折损、照样震慑守军${vas ? `；城下另有下属 ${vas} 支，须另行号令` : ''}`, fn: () => set(true), done: sieging(true), primary: true, free: true, sub: wan(n) },
          { id: 'act-blockade', icon: 'blockade', label: gate.length > 1 ? '合兵围困' : '围困', tip: `${who}，围而不攻：断其粮道，以兵势威慑——兵力越压倒，守军逃散越多、越可能未战先降`, fn: () => set(false), done: sieging(false), free: true });
      }
      cmds.push({ id: 'act-persuade', icon: 'persuade', label: '劝降', tip: '遣使入城说降守将', fn: () => this.formPersuade(id), done: s.missions.some(m => (m.order as any).node === id) || this.orders.some(o => o.kind === 'persuade' && o.node === id), primary: !cmds.length });
    }
    if (!cmds.length) { dock.classList.add('hidden'); return; }
    const bud = orderBudget(s, s.player), used = ordersUsed(this.orders);
    dock.classList.remove('hidden');
    dock.append(h('div', { class: 'dk-seal', style: { '--fc': ctrl.color } as any },
      h('b', null, NODE[id].name), h('small', null, mine ? '政令' : vassal ? '下属' : '交涉'),
      h('div', { class: 'dk-pips', 'data-tip': `本月政令 ${used}/${bud.total}` }, ...Array.from({ length: bud.total }, (_, i) => h('i', { class: i < used ? 'used' : '' })))));
    const row = h('div', { class: 'dk-row' });
    // 政令用尽：要占政令的按钮变暗、标“令尽”，点了只提醒，不再打开选择窗（已下过的可改，调兵不占政令）
    const full = used >= bud.total;
    cmds.forEach((m, i) => { const spent = full && !m.done && !m.free; row.append(h('button', { class: 'dk-btn' + (m.done ? ' done' : '') + (m.primary && !spent ? ' primary' : '') + (spent ? ' spent' : ''), id: m.id, 'data-tip': spent ? `本月政令已用尽（${used}/${bud.total}）· ${m.tip}` : m.tip, 'data-key': i < 9 ? String(i + 1) : '', ...(i < 9 ? cmdAttr('dock', String(i + 1)) : {}), onclick: () => { if (spent) { this.warnBudget(); return; } click(); m.fn(); } },
      h('span', { class: 'dk-medal' }, ic(m.icon), m.done ? h('span', { class: 'dk-ok' }, ic('ok')) : spent ? h('span', { class: 'dk-spent' }, '令尽') : null), h('b', null, m.label), m.sub ? h('small', { class: 'dk-sub' }, m.sub) : null, i < 9 ? h('kbd', null, String(i + 1)) : null)); });
    dock.append(row);
    fadeEdges(row);
    if (!isReduced() && dock.dataset.city !== id) gsap.fromTo(row.children, { y: 24, opacity: 0 }, { y: 0, opacity: 1, duration: 0.3, stagger: 0.03, ease: 'back.out(1.7)' });
    dock.dataset.city = id;
  },
};
