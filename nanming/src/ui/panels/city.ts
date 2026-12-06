/* 城池面板：概况、钱粮来由、驻军 */
import type { Policy, LedgerEntry, Character } from '../../core/types';
import { h, $, clear, fmt, wan, signed } from '../dom';
import gsap from 'gsap';
import { paper } from '../audio';
import { portrait } from '../lazy';
import { traitsOf, TRAITS, govEffects } from '../../core/people';
import { shortDate } from '../../core/calendar';
import { POLITIES } from '../../data/factions';
import { isReduced } from '../motion';
import { NODE } from '../../data/geography';
import { friendly, hostile, roughTroops, charName, topOf, mineCause } from '../../core/state';
import { popTip, devTip, reached, MILESTONE_NAME, type DevKey } from '../../core/develop';
import { POLICY_NAME, POLICY_HINT, upkeepOf, monthlyIncome, cityForecast, yearOutlook, grainPrice, marketCap } from '../../core/economy';
import { siegeAwe, siegeRatioText } from '../../core/military';
import type { App } from '../app';
import { FIELD_NAME, FIELD_ICON, POLICY_ICON, ic, meter, mcol, shade } from '../common';
import { cmdAttr } from '../input/commands';
import { detail, tierFold } from '../layout/tierFold';
import { isPhone } from '../layout/tier';

export const cityPanel = {
  refreshPanel(this: App) {
    this.updatePlanned();
    if ($('#panel').classList.contains('hidden')) return;
    if (this.map.view.selectedArmy && this.s!.armies[this.map.view.selectedArmy]) this.renderArmy(this.map.view.selectedArmy);
    else if (this.map.view.selected) this.renderCity(this.map.view.selected);
  },

  panelShell(this: App, color: string, title: string, sub: string, bigIcon: string, titleId: string): HTMLElement {
    const panel = clear($('#panel'));
    const wasHidden = panel.classList.contains('hidden');
    requestAnimationFrame(() => {
      if (wasHidden) { paper(); gsap.fromTo('#panel', { x: 50, opacity: 0 }, { x: 0, opacity: 1, duration: 0.35, ease: 'power3.out' }); }
      // 同一帧里重画两次时，两段入场动画会叠在一起：用 fromTo 写明终值，免得停在半透明
      gsap.fromTo('#panel .banner h2', { opacity: 0, x: -14 }, { opacity: 1, x: 0, duration: 0.3, ease: 'power2.out', clearProps: 'opacity,transform' });
      gsap.fromTo('#panel .tile, #panel .act, #panel .unit, #panel .row', { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.25, stagger: 0.012, ease: 'power2.out', clearProps: 'opacity,transform' });
    });
    panel.className = 'hud';
    panel.append(h('div', { class: 'banner', style: { background: `linear-gradient(135deg, ${color}, ${shade(color, -0.5)})` } },
      bigIcon ? ic(bigIcon, 'ic bigicon') : null,
      h('button', { class: 'close', title: '关闭（Esc）', ...cmdAttr('cancel'), onclick: () => this.closePanel() }, ic('close')),
      h('h2', { id: titleId }, title), h('div', { class: 'sub' }, sub)));
    return panel;
  },

  /** 围城威慑：兵力之比与它带来的效果（民心、逃散、劝降、开战士气、未战先降） */
  aweRow(this: App, node: string, known: boolean): HTMLElement {
    const aw = siegeAwe(this.s!, node);
    const chips: HTMLElement[] = [];
    const chip = (icon: string, t: string) => chips.push(h('span', { class: 'aw-chip' }, ic(icon), t));
    if (aw.minxin) chip('minxin', `民心 −${aw.minxin}/月`);
    if (aw.desert) chip('troops', `守军逃散 ${Math.round(aw.desert * 100)}%/月`);
    if (aw.persuade) chip('persuade', `劝降 +${Math.round(aw.persuade * 100)}%`);
    if (aw.morale) chip('morale', `开战守军士气 −${aw.morale}`);
    if (aw.early) chip('persuade', `未战先降之机 ${Math.round(aw.early * 100)}%/月`);
    return h('div', { class: 'awe', id: 'siege-awe' },
      // 敌军围我：敌兵只知约数，比值也只写约数
      h('b', null, known ? `城外对城内兵力约 ${siegeRatioText(aw.ratio, !this.isMineOrVassal(this.s!.sieges[node]?.attacker ?? ''))}` : '兵力之比不详'),
      known ? (aw.ratio >= 1.5 || aw.persuade ? h('span', { class: 'aw-chips' }, ...chips) : h('small', null, '城外兵力不足以震慑守军（多过守军一倍半起渐显）')) : null);
  },

  tile(this: App, icon: string, k: string, v: string, opts: { id?: string; d?: number; meter?: number; unit?: string; raw?: number; key?: string; fmt?: (n: number) => string } = {}): HTMLElement {
    const num = h('span', { class: 'num' }, v);
    const mt = opts.meter !== undefined ? meter(opts.meter, mcol(opts.meter)) : null;
    if (opts.raw !== undefined && opts.key) {
      const prev = this.lastNums[opts.key], raw = opts.raw, fmt = opts.fmt ?? wan;
      this.lastNums[opts.key] = raw;
      if (prev !== undefined && Math.abs(prev - raw) >= 0.5) {
        const o = { v: prev };
        num.textContent = fmt(prev);
        gsap.to(o, { v: raw, duration: isReduced() ? 0.01 : 1.1, ease: 'power2.out', onUpdate: () => { num.textContent = fmt(o.v); }, onComplete: () => { num.textContent = v; } });
        gsap.fromTo(num, { color: raw > prev ? '#9fe08f' : '#ff9a8a' }, { color: '', duration: 1.6, ease: 'power1.in', clearProps: 'color' });
        if (mt && opts.meter !== undefined) { const bar = mt.querySelector('i') as HTMLElement | null; if (bar) gsap.fromTo(bar, { width: Math.max(0, Math.min(100, prev)) + '%' }, { width: Math.max(0, Math.min(100, opts.meter)) + '%', duration: isReduced() ? 0.01 : 1.1, ease: 'power2.out' }); }
      }
    }
    return h('div', { class: 'tile' },
      h('div', { class: 'k' }, ic(icon), k),
      h('div', { class: 'v', id: opts.id }, num, opts.unit ? h('small', null, ' ' + opts.unit) : null),
      mt,
      opts.d ? h('div', { class: 'd ' + (opts.d > 0 ? 'up' : 'down') }, (opts.d > 0 ? '▲ ' : '▼ ') + signed(Math.abs(opts.d))) : null);
  },

  renderCity(this: App, id: string) {
    const s = this.s!;
    const c = s.cities[id], n = NODE[id];
    const ctrl = s.factions[c.controller];
    const pol = POLITIES[ctrl.polity];
    const known = this.known(id);
    const mine = c.controller === s.player;
    const vassal = !mine && ctrl.overlord === s.player;
    const panel = this.panelShell(ctrl.color, n.name, n.title ?? '', '', 'city-name');
    const banner = panel.querySelector('.banner')!;
    banner.classList.add('city-banner');
    // 城名旁一枚朱印标出据点类别（原先右上角的淡色大图标），点开有说明
    const KIND: Record<string, [string, string]> = { city: ['城', '府州县城：赋税田粮为主'], port: ['港', '港口：有海贸，可编练水师、走海路'], pass: ['关', '关隘：易守难攻，扼守要道'], ferry: ['渡', '渡口：扼守江河渡口'], region: ['区', '粗略的大区'], outland: ['外', '域外'] };
    const [kch, ktip] = KIND[n.kind] ?? KIND.city;
    banner.querySelector('h2')!.append(h('span', { class: 'kind-seal', id: 'city-kind', 'data-tip': ktip }, kch));
    const gov = c.governor ? s.chars[c.governor] : undefined;
    banner.append(h('div', { class: 'tags' },
      h('span', { class: 'tag', id: 'city-controller', title: '实际控制者' }, ic('city'), ctrl.name),
      h('span', { class: 'tag', id: 'city-polity', title: '所奉政权' }, ic('factions'), pol.mark ? `奉${pol.name}` : '无所奉'),
      vassal ? h('span', { class: 'tag', title: '下属对朝廷的服从' }, ic('morale'), `服从 ${ctrl.loyalty}`) : null));
    // 主官／守将：有主官画主官；无主官画驻军主将；都没有则是不具名的地方官或守将（不编造人名）
    {
      const govOk = gov && gov.status === 'active' && gov.faction === c.controller ? gov : undefined;
      const army = Object.values(s.armies).filter(a => a.location === id && a.faction === c.controller && a.progress === 0).sort((x, y) => y.troops - x.troops)[0];
      const cmdr = !govOk && army ? s.chars[army.commander] : undefined;
      const person = govOk ?? (cmdr && cmdr.status === 'active' ? cmdr : undefined);
      const mil = n.kind === 'pass' || n.kind === 'ferry';
      const anonTitle = ctrl.id === 'local' ? (mil ? '土豪守将' : '地方士绅') : mil ? '守将' : n.kind === 'port' ? '守备' : NODE[id]?.major ? '知府' : '知县';
      const who = person ?? ({ id: 'anon:' + id, name: '佚名', faction: c.controller, title: anonTitle, ab: { tong: mil ? 60 : 35, zheng: mil ? 30 : 55, mou: 40, wai: 40, wang: 40 }, att: { loyalty: 50, surrender: 50, hawk: 0 }, attLog: [], location: id, status: 'active', bio: '' } as Character);
      const role = govOk ? '主官' : person ? '驻军主将' : '地方' + (mil ? '守将' : '主官');
      // 主官放在右上角：头像、职分、姓名
      const ge = govEffects(s, c);
      const effTip = govOk ? `吏治趋向 ${Math.min(95, ge.orderTarget!)}、民心趋向 ${Math.min(95, ge.minxinTarget!)}（每月一点）${ge.wallRepair ? `，每月修城 +${ge.wallRepair}` : ''}；赋税 ${ge.silverMul >= 1 ? '+' : '−'}${Math.abs(Math.round((ge.silverMul - 1) * 100))}%、田粮 ${ge.grainMul >= 1 ? '+' : '−'}${Math.abs(Math.round((ge.grainMul - 1) * 100))}%${traitsOf(govOk).length ? '；长于' + traitsOf(govOk).map(t => TRAITS[t].name).join('、') : ''}` : '';
      banner.append(h('div', { class: 'gov-top' + (person ? ' named' : ''), id: 'city-gov', onclick: person ? () => this.openChar(person.id) : undefined, 'data-tip': person ? `${who.name} · ${who.title}${effTip ? ' · ' + effTip : ''} · 点看人物档案` : '此城未委任主官：赋税田粮按平庸之才计，吏治民心无人整饬。可“任命”或“招贤”' },
        h('img', { src: portrait(who, ctrl.color, ctrl.polity), alt: who.name }),
        h('small', null, role), h('b', null, person ? who.name : '佚名')));
    }
    panel.classList.remove('hidden');
    // 围城
    const sg = s.sieges[id];
    if (sg) {
      const att = sg.armies.map(a => s.armies[a]).filter(Boolean);
      const total = att.reduce((m, a) => m + a.troops, 0);
      const months = Math.max(0, Math.floor(c.grain / Math.max(1, upkeepOf(s, c).grain)));
      panel.append(h('div', { class: 'alert', id: 'siege-box' },
        h('div', { class: 'head' }, ic('siege'), `被围 · 第 ${sg.months} 月`),
        h('div', { class: 'vs' },
          h('div', { class: 'side' }, h('b', null, this.isMineOrVassal(sg.attacker) ? wan(total) : roughTroops(total)), h('small', null, `城外 ${s.factions[sg.attacker].short} · ${att.map(a => charName(s, a.commander)).join('、')}`)),
          h('div', { class: 'x' }, '围'),
          h('div', { class: 'side' }, h('b', null, known ? wan(c.garrison) : roughTroops(c.garrison)), h('small', null, known ? `城内守军 · 粮够 ${months} 月` : '城内守军'))),
        this.aweRow(id, known || this.isMineOrVassal(sg.attacker)),
      ));
    }
    const here = Object.values(s.armies).filter(a => a.location === id && a.progress === 0);
    if (known) {
      const tabs = h('div', { class: 'tabs' });
      const tb = (k: 'main' | 'ledger' | 'army', icon: string, label: string) => h('button', { class: 'tab' + (this.cityTab === k ? ' on' : ''), id: 'tab-' + k, onclick: () => { this.cityTab = k; this.renderCity(id); } }, ic(icon), label);
      tabs.append(tb('main', 'city', '概况'), tb('ledger', 'why', '钱粮来由'), tb('army', 'army', `军队 ${here.length}`));
      panel.append(tabs);
    } else this.cityTab = 'main';
    const last = s.turn - 1;
    const delta = (f: LedgerEntry['field']) => s.ledger.filter(e => e.turn === last && e.node === id && e.field === f).reduce((m, e) => m + e.delta, 0);
    const sec = h('div', { class: 'sec' });
    panel.append(sec);
    if (this.cityTab === 'main') {
      // 看板：三项家底（兵、粮、银，含每月进出）→ 三枚城况轮盘（城防、民心、吏治）→ 三条经营刻度（农、商、文）→ 方针与市价徽记
      // 按已排命令执行之后的局面预估；与不下令时不同则一并写出
      const ps = this.proj(), pc = ps.cities[id];
      const fc = known ? cityForecast(ps, pc) : null;
      const fc0 = known && this.orders.length ? cityForecast(s, c) : null;
      const gNet = fc ? fc.grain.total : 0, sNet = fc ? fc.silver.total : 0;
      // 所奉朝廷或盟友之城：写明为什么不能下政令
      if (!mine && !vassal && friendly(s, s.player, c.controller)) {
        const lord = s.factions[s.player].overlord === c.controller || topOf(s, s.player) === topOf(s, c.controller);
        const myHere = here.filter(a => a.faction === s.player).length;
        sec.append(h('div', { class: 'cnote', id: 'city-note' }, ic(lord ? 'crown' : 'envoy'),
          h('span', null, `此城属${ctrl.name}${lord ? '（你所奉的朝廷一方）' : '（友方）'}，方针、募兵等政令由其自定，你不能代下。${myHere ? `你有 ${myHere} 支军队驻在这里，可照常调动，也可以此城为粮台。` : ''}`)));
      }
      sec.append(h('div', { class: 'cres' },
        this.resCounter('troops', '驻军', known ? wan(c.garrison) : roughTroops(c.garrison), known ? delta('garrison') : 0, '上月', { id: 'city-garrison', ...(known ? { raw: c.garrison, key: id + ':garrison' } : {}) }),
        this.resCounter('grain', '仓粮', known ? wan(c.grain - this.pendingSpend(id, 'grain')) : '不详', gNet, '每月', { id: 'city-grain', ...(known ? { raw: c.grain - this.pendingSpend(id, 'grain'), key: id + ':grain', open: () => { this.cityFc = this.cityFc === 'grain' ? null : 'grain'; this.renderCity(id); }, on: this.cityFc === 'grain' } : {}) }),
        this.resCounter('silver', '府库', known ? wan(c.silver - this.pendingSpend(id, 'silver')) : '不详', sNet, '每月', { id: 'city-silver', ...(known ? { raw: c.silver - this.pendingSpend(id, 'silver'), key: id + ':silver', open: () => { this.cityFc = this.cityFc === 'silver' ? null : 'silver'; this.renderCity(id); }, on: this.cityFc === 'silver' } : {}) })));
      if (fc && this.cityFc) {
        const which = this.cityFc, f = fc[which], stock = which === 'grain' ? pc.grain : pc.silver, unit = which === 'grain' ? '石' : '两';

        const base = fc0 ? fc0[which].total : f.total;
        const ol = yearOutlook(ps, pc);
        const short = which === 'grain' ? ol.shortGrain : ol.shortSilver, low = which === 'grain' ? ol.minGrain : ol.minSilver;
        const KIND_IC: Record<string, string> = { income: which === 'grain' ? 'agri' : 'commerce', garrison: 'troops', army: 'army', policy: 'policy', remit: 'transfer', siege: 'siege' };
        sec.append(h('div', { class: 'cfc', id: 'city-forecast' },
          h('div', { class: 'cfc-h' }, ic(which), h('b', null, `本月预计 · ${which === 'grain' ? '仓粮' : '府库'}`), h('span', { class: f.total >= 0 ? 'up' : 'down' }, `${f.total >= 0 ? '+' : '−'}${fmt(Math.abs(f.total))} ${unit}`)),
          f.unmet > 0 ? h('div', { class: 'cfc-q' }, ic('urgent'), `到发放时预计缺${which === 'grain' ? '粮' : '饷'} ${fmt(f.unmet)} ${unit}`) : null,
          fc.auto ? h('div', { class: 'cfc-q', id: 'city-auto-market' }, ic('grain'),
            [fc.emergency && `发粮前急籴 ${fmt(fc.emergency.grain)} 石，费银 ${fmt(-fc.emergency.silver)} 两`,
             fc.market && `月底${fc.market.grain > 0 ? '市籴' : '市粜'} ${fmt(Math.abs(fc.market.grain))} 石，${fc.market.silver >= 0 ? '得银' : '费银'} ${fmt(Math.abs(fc.market.silver))} 两`].filter(Boolean).join('。')) : null,
          base !== f.total ? h('div', { class: 'cfc-q' }, ic('appoint'), `按已排命令：本月由 ${base >= 0 ? '+' : '−'}${fmt(Math.abs(base))} 变为 ${f.total >= 0 ? '+' : '−'}${fmt(Math.abs(f.total))}`) : null,
          ...[...f.items].sort((a, b) => b.v - a.v).map(i => h('div', { class: 'cfc-r ' + (i.v >= 0 ? 'up' : 'down') }, ic(KIND_IC[i.kind] ?? 'info'), h('span', null, i.label), h('b', null, `${i.v >= 0 ? '+' : '−'}${wan(Math.abs(i.v))}`))),
          h('div', { class: 'cfc-f' },
            h('span', null, ic('calendar'), `本月结算后预计余 ${fmt(stock + f.total)} ${unit}`),
            h('span', { class: short ? 'warn' : '' }, ic('calendar'), short ? `${ol.months >= 12 ? '一年展望（随季节）' : `剧本余 ${ol.months} 月展望`}：第 ${short} 个月供给不足，须外援或减兵` : `${ol.months >= 12 ? '一年展望（随季节）' : `剧本余 ${ol.months} 月展望`}：最低约 ${fmt(low)} ${unit}，预计能按时支给`),
            detail(h('small', null, '按现有部署、城权和方针逐月推算，含在途运输及市面粜籴。后续军令、战事和事件会改变收支。')))));
      }
      sec.append(h('div', { class: 'crings' },
        this.ring('wall', '城防', c.wall, String(Math.round(c.wall))),
        this.ring('minxin', '民心', known ? c.minxin : -1, known ? String(Math.round(c.minxin)) : c.minxin > 60 ? '稳' : c.minxin > 40 ? '浮' : '散'),
        this.ring('order', '吏治', known ? c.order : -1, known ? String(Math.round(c.order)) : '?')));
      if (known) {
        const pips = (key: DevKey, k: string) => { const v = c[key], top = reached(c, key);
          return h('div', { class: 'cpip' + (top ? ' top' : ''), id: 'city-dev-' + key, 'data-tip': devTip(s, c, key) }, ic(key), h('span', { class: 'k' }, k),
            h('div', { class: 'pips' }, ...Array.from({ length: 10 }, (_, i) => h('i', { class: (v >= (i + 1) * 10 ? 'on' : v > i * 10 ? 'half' : '') + (i === 6 ? ' ms' : '') }))), h('b', null, String(Math.round(v))),
            top ? h('em', { class: 'ms-tag' }, MILESTONE_NAME[key]) : null); };
        sec.append(detail(h('div', { class: 'cpips' }, pips('agri', '农'), pips('commerce', '商'), pips('edu', '文'))));
        const pol = ((this.orders.find(o => o.kind === 'policy' && o.node === id) as any)?.policy ?? c.policy) as Policy;
        sec.append(h('div', { class: 'cchips' },
          h('span', { class: 'cseal', 'data-tip': POLICY_HINT[pol] }, ic(POLICY_ICON[pol]), h('small', null, '方针'), h('b', null, POLICY_NAME[pol])),
          detail(h('span', { class: 'cchip', id: 'city-pop', 'data-tip': popTip(s, c) }, ic('pop'), h('b', null, String(Math.round(c.pop))), h('small', null, '万口'))),
          detail(h('span', { class: 'cchip', id: 'city-price', 'data-tip': `粮价随地区、季节、战事与本城存粮浮动；粮贱时籴、粮贵时粜。市面每月可容 ${wan(marketCap(s, c))} 石` }, ic('commerce'), h('b', null, grainPrice(s, c).toFixed(2)), h('small', null, '两/石'))),
          c.trade ? detail(h('span', { class: 'cchip' }, ic('port'), h('b', null, `×${c.trade}`), h('small', null, '海贸'))) : null));
      } else {
        sec.append(h('div', { class: 'cfog' }, ic('info'), '非我方之城 · 钱粮虚实难知'));
        if (hostile(s, s.player, c.controller)) {
          // 取此城可得：按其户口与农商粗估（虚实难知，只取约数）
          const inc = monthlyIncome(s, c);
          const r = (n: number, k: number) => Math.round(n / k) * k;
          sec.append(h('div', { class: 'cprize', id: 'city-prize' },
            h('div', { class: 'sec-title' }, ic('storm'), '取此城可得（约数）'),
            h('div', { class: 'costs' },
              h('span', { class: 'cost good' }, ic('pop'), `户口约 ${r(c.pop, 5) || 1} 万`),
              h('span', { class: 'cost good' }, ic('silver'), `每月赋税约 ${wan(r(inc.silver + inc.trade, 500))} 两`),
              h('span', { class: 'cost good' }, ic('grain'), `每月田粮约 ${wan(r(inc.grain, 500))} 石`),
              h('span', { class: 'cost' }, ic('silver'), '府库仓粮所存，入城即得')),
            detail(h('div', { class: 'note' }, '攻破后，得城一方参战余兵最多的一军分兵驻守，按该军的“降卒”军略处置残卒。城中民心 −15、城防 −10。守将献城则守军随城归附，民心 −5。敌若弃城，会带走守军与半数府库；若已焦土，则只得空城。'))));
        }
      }
      // 城下军队另有“军队”页签，考据是背景：都归详情（规格 E3-1）
      if (here.length) {
        sec.append(detail(h('div', { class: 'sec-title' }, ic('army'), `城下军队 ${here.length}`)));
        for (const a of here.slice(0, 4)) sec.append(detail(this.unitRow(a.id)));
      }
      if (c.uncertain) sec.append(detail(h('div', { class: 'note' }, '考据 · ', c.uncertain)));
      tierFold(sec, 'city');
    } else if (this.cityTab === 'ledger') {
      sec.append(this.ledgerView(id, last));
      this.noteLedgerRead(id);   // 无有效首令时的第四步：读到都城账目即可继续（方案 8.1）
    } else {
      sec.append(h('div', { class: 'sec-title' }, ic('army'), '城下军队'));
      if (!here.length) sec.append(h('div', { class: 'note' }, '无'));
      for (const a of here) sec.append(this.unitRow(a.id));
    }
    this.renderDock(id);
  },

  ledgerView(this: App, id: string, turn: number): HTMLElement {
    if (isPhone()) return this.ledgerPhone(id, turn);
    const s = this.s!;
    const box = h('div', { class: 'rows', id: 'ledger', style: { marginTop: '10px' } });
    const entries = s.ledger.filter(e => e.turn === turn && e.node === id);
    if (!entries.length) { box.append(h('div', { class: 'note' }, '结束本月后，这里逐项列出每一笔变化。')); return box; }
    box.append(h('div', { class: 'note' }, `${shortDate(turn)} · 红框 = 你的命令`));
    for (const f of ['grain', 'silver', 'garrison', 'minxin', 'wall', 'pop'] as const) {
      const list = entries.filter(e => e.field === f);
      if (!list.length) continue;
      const net = list.reduce((m, e) => m + e.delta, 0);
      box.append(h('div', { class: 'row head' }, ic(FIELD_ICON[f]), h('span', { class: 't' }, FIELD_NAME[f]), h('b', { class: net >= 0 ? 'up' : 'down' }, signed(net))));
      const merged = new Map<string, { delta: number; e: LedgerEntry; n: number }>();
      for (const e of list) {
        // 各城起运、解饷合并为一行
        const grouped = e.src.kind === 'remit' && e.delta > 0;
        const k = grouped ? 'remit-in' : e.text + '|' + (e.src.ref ?? '');
        const m = merged.get(k);
        if (m) { m.delta += e.delta; m.n++; } else merged.set(k, { delta: e.delta, e: grouped ? { ...e, text: '各城起运、解饷' } : e, n: 1 });
      }
      for (const { delta, e, n } of [...merged.values()].sort((a, b) => a.delta - b.delta)) {
        const isOrder = mineCause(s, e.src);
        if (n > 1) e.text = `${e.text}（${n} 城）`;
        box.append(h('div', { class: 'row' + (isOrder ? ' mine' : ''), title: e.text }, ic(isOrder ? 'appoint' : e.src.kind === 'event' ? 'event' : e.src.kind === 'battle' || e.src.kind === 'siege' ? 'war' : delta >= 0 ? 'agri' : 'troops'),
          h('span', { class: 't' }, isOrder ? `${e.text} · 你的命令` : e.text), h('b', { class: delta >= 0 ? 'up' : 'down' }, signed(delta))));
      }
    }
    const orders = s.ledger.filter(e => e.node === id && mineCause(s, e.src) && e.turn < turn && e.turn >= turn - 6);
    if (orders.length) {
      box.append(h('div', { class: 'row head' }, ic('hourglass'), h('span', { class: 't' }, '此前的命令'), h('b', null, '')));
      const seen = new Set<string>();
      for (const e of orders.reverse()) { const k = e.src.ref + e.text; if (seen.has(k)) continue; seen.add(k); box.append(h('div', { class: 'row mine' }, ic('appoint'), h('span', { class: 't' }, `${shortDate(e.turn)} ${e.text} · 你的命令`), h('b', null, `${FIELD_NAME[e.field]} ${signed(e.delta)}`))); }
    }
    return box;
  },

  /** 手机的钱粮来由（规格 E3-4）：按月分组折叠，默认只展开本月；每条一行（图标、数值、来源），点按展开它的源头 */
  ledgerPhone(this: App, id: string, turn: number): HTMLElement {
    const s = this.s!;
    const box = h('div', { class: 'rows lg-ph', id: 'ledger' });
    const months = [...new Set(s.ledger.filter(e => e.node === id && e.turn <= turn && e.turn >= turn - 5).map(e => e.turn))].sort((a, b) => b - a);
    if (!months.length) { box.append(h('div', { class: 'note' }, '结束本月后，这里逐项列出每一笔变化。')); return box; }
    const SRC: Record<string, string> = { order: '你的命令', policy: '方针', event: '史事', battle: '战事', siege: '围城', upkeep: '军饷口粮', income: '赋税田粮', remit: '起运解饷', disaster: '灾异', diplomacy: '交涉' };
    for (const t of months) {
      const list = s.ledger.filter(e => e.node === id && e.turn === t && (e.field === 'grain' || e.field === 'silver' || e.field === 'garrison'));
      if (!list.length) continue;
      const net = (f: string) => list.filter(e => e.field === f).reduce((m, e) => m + e.delta, 0);
      const grp = h('div', { class: 'lg-m' + (t === turn ? ' open' : '') });
      const head = h('button', { class: 'row head lg-mh', type: 'button', 'aria-expanded': String(t === turn), onclick: () => { const o = grp.classList.toggle('open'); head.setAttribute('aria-expanded', String(o)); } },
        ic('calendar'), h('span', { class: 't' }, shortDate(t)),
        ...(['grain', 'silver'] as const).map(f => h('b', { class: net(f) >= 0 ? 'up' : 'down' }, ic(f), signed(net(f)))));
      const body = h('div', { class: 'lg-mb' });
      for (const e of [...list].sort((a, b) => a.delta - b.delta)) {
        const mine = mineCause(s, e.src);
        const who = e.src.kind === 'order' && !mine ? `${s.factions[e.src.faction!]?.name ?? '他方'}的调度` : SRC[e.src.kind] ?? '常例';
        const why = h('div', { class: 'lg-why hidden' }, ic(mine ? 'appoint' : 'why'), mine ? `源自 ${shortDate(e.src.turn ?? e.turn)} 你的命令：${e.text}` : `${who}：${e.text}`);
        body.append(h('button', { class: 'row lg-r' + (mine ? ' mine' : ''), type: 'button', onclick: () => why.classList.toggle('hidden') },
          ic(FIELD_ICON[e.field]), h('b', { class: e.delta >= 0 ? 'up' : 'down' }, signed(e.delta)), h('span', { class: 't' }, mine ? '你的命令' : who)), why);
      }
      grp.append(head, body);
      box.append(grp);
    }
    return box;
  },

  /** 城况轮盘：圆环表数值，中间是图标 */
  ring(this: App, icon: string, k: string, v: number, label: string): HTMLElement {
    const pct = Math.max(0, Math.min(100, v));
    const col = v < 0 ? 'var(--faint)' : mcol(v);
    return h('div', { class: 'cring', 'data-tip': `${k} ${label}` },
      h('div', { class: 'cr-disc', style: { background: `conic-gradient(${col} ${v < 0 ? 0 : pct * 3.6}deg, rgba(255,255,255,0.08) 0)` } }, h('div', { class: 'cr-in' }, ic(icon))),
      h('b', null, label), h('small', null, k));
  },

  gauge(this: App, score: number, factors: string[], label: string, marks = ['抗命', '打折扣', '拖延', '照办']): HTMLElement {
    const v = Math.max(0, Math.min(100, score));
    return h('div', { class: 'gauge' },
      h('div', { class: 'gh' }, h('span', null, label), h('b', null, String(Math.round(score)))),
      h('div', { class: 'bar' }, h('i', { style: { left: v + '%' } })),
      h('div', { class: 'marks' }, ...marks.map(m => h('span', null, m))),
      h('div', { class: 'factors' }, ...factors.map(f => h('span', { class: 'factor ' + (/\+\d/.test(f) ? 'pos' : /[−-]\d/.test(f) ? 'neg' : '') }, f))));
  },
};
