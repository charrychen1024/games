/* 军队面板、军队栏与军令环 */
import type { Army, Order } from '../../core/types';
import { forageShare } from '../../core/economy';
import { h, $, clear, fmt, wan } from '../dom';
import gsap from 'gsap';
import { click } from '../audio';
import { portrait } from '../lazy';
import { friendly, hostile, roughTroops, nodeName } from '../../core/state';
import { describeOrder, armyOrderText } from '../../core/orders';
import { daysLeft } from '../../core/military';
import { supplyRoute } from '../../core/route';
import type { App } from '../app';
import { ic, face, meter, mcol, pct } from '../common';
import { cmdAttr } from '../input/commands';
import { detail, tierFold } from '../layout/tierFold';

/** 军队栏开合（null 为按屏宽自动） */
let armyFold: boolean | null = null;

export const armyPanel = {
  /* ================= 军队卡 ================= */
  renderArmy(this: App, id: string) {
    const s = this.s!;
    const a = s.armies[id];
    if (!a) { this.closePanel(); return; }
    const f = s.factions[a.faction];
    const cmd = s.chars[a.commander];
    const mine = a.faction === s.player;
    const vassal = f.overlord === s.player;
    const visible = mine || vassal || friendly(s, s.player, a.faction);
    this.renderDock(null);
    const panel = this.panelShell(f.color, a.name, f.name, cmd ? '' : 'army', 'army-name');
    // 主将放在右上角：头像、职分、姓名（与城池面板的主官同式）
    if (cmd) panel.querySelector('.banner')!.classList.add('city-banner');
    if (cmd) panel.querySelector('.banner')!.append(h('div', { class: 'gov-top named', id: 'army-cmd', onclick: () => this.openChar(cmd.id), 'data-tip': `${cmd.name} · ${cmd.title} · 统 ${cmd.ab.tong} · 谋 ${cmd.ab.mou} · 点看人物档案` },
      h('img', { src: portrait(cmd, f.color, f.polity), alt: cmd.name }),
      h('small', null, '主将'), h('b', null, cmd.name)));
    panel.classList.remove('hidden');
    const sec = h('div', { class: 'sec' });
    panel.append(sec);
    sec.append(h('div', { class: 'tiles', style: { marginTop: '8px' } },
      this.tile('troops', '兵力', visible ? wan(a.troops) : roughTroops(a.troops)),
      this.tile('morale', '士气', visible ? String(Math.round(a.morale)) : '不详', { meter: visible ? a.morale : undefined }),
      this.tile('supply', '粮台', visible ? nodeName(a.supply) : '不详', visible && s.cities[a.supply] && s.cities[a.supply].controller !== a.faction ? { unit: `${s.factions[s.cities[a.supply].controller]?.short ?? '友方'}供饷` } : {}),
    ));
    // 兵种构成归详情（规格 E3-1）：本月下令看兵力、士气、粮道与军令
    if (visible) sec.append(detail(h('div', { class: 'tiles', style: { marginTop: '6px', gridTemplateColumns: 'repeat(4,1fr)' } },
      this.tile('inf', '步', pct(a.mix.inf)), this.tile('cav', '骑', pct(a.mix.cav)), this.tile('gun', '火器', pct(a.mix.gun)), this.tile('navy', '水师', pct(a.mix.navy)))));
    sec.append(h('div', { class: 'rows', style: { marginTop: '6px' } },
      h('div', { class: 'row' }, ic('target'), h('span', { class: 't' }, visible && a.progress > 0 && a.path.length ? `${nodeName(a.location)} → ${nodeName(a.path[0])}` : nodeName(a.location)), h('b', null, '所在')),
      // 敌军的军令与日程不得而知
      h('div', { class: 'row' }, ic('move'), h('span', { class: 't' }, visible ? armyOrderText(a.order) : a.progress > 0 ? '行军中，去向不明' : '驻扎'), h('b', null, visible && a.path.length ? `${daysLeft(a)} 日` : '')),
      // 粮道：粮台不在军中时，写转运天数与途耗；断了直说断在哪里
      visible && a.location !== a.supply && s.cities[a.supply] ? (() => {
        const leg = supplyRoute(s, a.faction, a.supply, a.location);
        return h('div', { class: 'row' + (leg.reason ? ' mine' : ''), id: 'army-supplyline', 'data-tip': leg.reason ? '粮台运不到军中：改设粮台、打通粮道，或移军就粮' : '粮台到军中的转运：陆运最耗，水运省；途耗已算在粮台每月支粮里' },
          ic('transfer'), h('span', { class: 't' }, leg.reason ? `粮道断：${leg.at ? nodeName(leg.at) + '不通' : leg.reason}` : `粮道 ${nodeName(a.supply)}→军中 · ${leg.days} 日`),
          h('b', { class: leg.reason ? 'down' : '' }, leg.reason ? '断' : `途耗 ${Math.round((1 - leg.keep) * 100)}%`));
      })() : null,
      a.hunger ? h('div', { class: 'row mine' }, ic('grain'), h('span', { class: 't' }, '断粮'), h('b', { class: 'down' }, `${a.hunger} 月`)) : null,
      visible && (a.unpaid || a.arrears) ? h('div', { class: 'row mine', id: 'army-arrears' }, ic('silver'), h('span', { class: 't' }, `积欠 ${fmt(a.arrears ?? 0)} 两 · 欠饷逾一成 ${a.unpaid ?? 0} 月${(a.unpaid ?? 0) >= 4 ? ' · 本月再重欠有逃散之险' : ''}`), h('b', { class: 'down' }, `士气上限 −${Math.min(24, (a.unpaid ?? 0) * 3)}`)) : null));
    for (const pend of this.orders.filter(o => (o.kind === 'army' || o.kind === 'command' || o.kind === 'supply' || o.kind === 'conduct') && o.army === id))
      sec.append(h('div', { class: 'row mine', style: { marginTop: '6px' } }, ic(pend.kind === 'supply' ? 'grain' : 'appoint'), h('span', { class: 't' }, describeOrder(s, pend)), h('b', null, '已下令')));
    const A = (aid: string, icon: string, label: string, onclick: () => void, primary = false) => h('button', { class: 'act' + (primary ? ' primary' : ''), id: aid, onclick }, ic(icon), label);
    if (mine) {
      sec.append(h('div', { class: 'sec-title' }, ic('war'), '军令'));
      const acts = h('div', { class: 'acts' },
        A('act-move', 'move', '行军', () => this.beginTarget(id, `点选${a.name}要去的城`, n => this.issueMarch(id, n, 'move'))),
        A('act-attack', 'attack', '进攻', () => this.beginTarget(id, `点选${a.name}要攻的城或敌军`, n => this.issueMarch(id, n, 'attack'), foe => this.issueIntercept(id, foe))),
        A('act-hold', 'hold', '驻扎', () => this.addOrder({ id: this.newOrderId(), kind: 'army', army: id, order: { kind: 'hold' } })),
      );
      const here = s.cities[a.location];
      if (a.progress === 0 && here && hostile(s, s.player, here.controller)) {
        acts.append(A('act-assault', 'storm', '攻城', () => this.addOrder({ id: this.newOrderId(), kind: 'army', army: id, order: { kind: 'siege', target: a.location, assault: true } }), true),
          A('act-blockade', 'blockade', '围困', () => this.addOrder({ id: this.newOrderId(), kind: 'army', army: id, order: { kind: 'siege', target: a.location, assault: false } })));
      } else if (a.progress === 0 && here && here.controller === s.player) acts.append(A('act-reinforce', 'reinforce', '拨兵', () => this.formReinforce(id)), A('act-disband-army', 'troops', '裁兵', () => this.formDisband(a.location, id)));
      acts.append(A('act-supply', 'grain', '粮台', () => this.beginTarget(id, `点选${a.name}改由哪座城支粮（本方之城；驻在友方城时也可由该城就地支应）`, n => {
        if (!this.addOrder({ id: this.newOrderId(), kind: 'supply', army: id, node: n })) return;
        const c = this.s!.cities[n];
        if (c && c.controller !== a.faction) this.toast(`${a.name}由${nodeName(n)}就地支应，粮饷出自${this.s!.factions[c.controller]?.name ?? '友方'}府库；离开此城即改回本方之城`, 'grain');
      }, undefined, 'supply')));
      sec.append(acts);
      sec.append(this.conductPanel(a));
    } else if (vassal) {
      sec.append(h('div', { class: 'sec-title' }, ic('urgent'), `号令 · 服从 ${f.loyalty}`));
      sec.append(meter(f.loyalty ?? 50, mcol(f.loyalty ?? 50)));
      sec.append(h('div', { class: 'acts', style: { marginTop: '8px' } },
        A('act-command-move', 'move', '开赴', () => this.beginTarget(id, `点选要${f.short}部去的城`, n => this.issueMarch(id, n, 'move'))),
        A('act-command-attack', 'attack', '进攻', () => this.beginTarget(id, `点选要${f.short}部攻的城或敌军`, n => this.issueMarch(id, n, 'attack'), foe => this.issueIntercept(id, foe))),
        A('act-command-hold', 'hold', '驻守', () => this.formCommand(id, { kind: 'hold' })),
        A('act-reward', 'reward', '犒赏', () => this.formReward(a.faction)),
      ));
    }
    tierFold(sec, 'army');
  },

  unitRow(this: App, id: string): HTMLElement {
    const s = this.s!;
    const a = s.armies[id];
    const f = s.factions[a.faction];
    const mine = this.isMineOrVassal(a.faction);
    return h('div', { class: 'unit', 'data-army': id, onclick: () => this.selectArmy(id) },
      face(s, a.commander, 36, 'face round'),
      // 他方之军只见其在、不见其令（与军队详情同一可见范围）
      h('div', { class: 'nm' }, h('b', null, a.name), h('small', null, `${f.short} · ${mine || friendly(s, a.faction, s.player) ? armyOrderText(a.order) : a.progress > 0 ? '行军中' : '驻扎'}`)),
      h('span', { class: 'chipnum' }, mine ? wan(a.troops) : roughTroops(a.troops)));
  },

  /* ================= 军队栏与军令环 ================= */
  renderArmyBar(this: App) {
    const bar = $('#armybar');
    if (!this.s) { bar.classList.add('hidden'); return; }
    const s = this.s;
    clear(bar).classList.remove('hidden');
    const mine = Object.values(s.armies).filter(a => a.faction === s.player);
    const vas = Object.values(s.armies).filter(a => s.factions[a.faction]?.overlord === s.player);
    const chip = (a: typeof mine[number]) => {
      const pend = this.orders.find(o => (o.kind === 'army' || o.kind === 'command') && o.army === a.id);
      const st = pend ? '已下令' : a.path.length ? `行军 · 余 ${Math.max(1, daysLeft(a))} 日` : a.order.kind === 'siege' ? (a.order.assault ? '攻城' : '围城') : '驻扎';
      return h('button', { class: 'achip' + (this.map.view.selectedArmy === a.id ? ' on' : '') + (pend ? ' pend' : '') + (a.faction !== s.player ? ' vas' : ''), 'data-army': a.id, 'data-tip': `${a.name} · ${nodeName(a.location)}`,
        onclick: () => { click(); this.selectArmy(a.id); this.map.flyTo(a.location, Math.max(this.map.cam.z, 2)); } },
      face(s, a.commander, 34), h('div', { class: 'ac-t' }, h('b', null, a.name.replace(/本部$|部$/, '')), h('small', null, st)), h('span', { class: 'ac-n' }, wan(a.troops)));
    };
    // 平板：军队栏可折叠为一枚带数量角标的按钮（规格 D1-5）；未手动开合时，窄于 1200 默认折起。按钮只在平板档位显示
    const folded = armyFold ?? window.innerWidth < 1200;
    bar.classList.toggle('fold', folded);
    bar.append(h('button', { class: 'ab-fold ibtn' + (folded ? '' : ' on'), id: 'armybar-fold', type: 'button', 'aria-expanded': String(!folded), 'aria-label': folded ? '展开军队栏' : '收起军队栏',
      onclick: () => { click(); armyFold = !folded; this.renderArmyBar(); } }, ic(folded ? 'army' : 'close'), folded ? h('span', { class: 'badge' }, String(mine.length + vas.length)) : null));
    bar.append(h('div', { class: 'ab-h' }, ic('army'), `我军 ${mine.length}`));
    for (const a of mine) bar.append(chip(a));
    if (vas.length) { bar.append(h('div', { class: 'ab-h' }, ic('urgent'), `诸镇 ${vas.length}`)); for (const a of vas) bar.append(chip(a)); }
    if (!mine.length && !vas.length) bar.append(h('div', { class: 'ab-none' }, '尚无野战军：点一座城，用“出兵”从驻军编成新军'));
  },

  /** 军队栏开合（手机上由单一弹层管理收起，规格 E1-1） */
  foldArmyBar(this: App, fold: boolean) {
    if (armyFold === fold && $('#armybar').classList.contains('fold') === fold) return;
    armyFold = fold; this.renderArmyBar();
  },

  showRing(this: App, id: string) {
    const s = this.s!, a = s.armies[id];
    const ring = $('#ring');
    if (!a || !this.isMineOrVassal(a.faction) || this.resolving) { this.hideRing(); return; }
    const vassal = a.faction !== s.player;
    const here = s.cities[a.location];
    const B = (bid: string, icon: string, label: string, key: string, fn: () => void, attrs?: Record<string, string>) => h('button', { class: 'rbtn', id: bid, 'data-tip': `${label}${key ? `（${key}）` : ''}`, ...attrs, onclick: (e: Event) => { e.stopPropagation(); click(); fn(); } }, ic(icon), h('span', null, label));
    const btns: HTMLElement[] = [
      B('ring-march', 'move', vassal ? '开赴' : '出征', 'M', () => this.targetCb ? this.endTarget() : this.beginTarget(id, `点选${a.name}要去的城或要截击的敌军`, n => this.issueMarch(id, n), foe => this.issueIntercept(id, foe)), cmdAttr('march')),
      B('ring-hold', 'hold', '驻扎', 'H', () => vassal ? this.formCommand(id, { kind: 'hold' }) : this.addOrder({ id: this.newOrderId(), kind: 'army', army: id, order: { kind: 'hold' } }), cmdAttr('hold')),
    ];
    if (!vassal && a.progress === 0 && here && hostile(s, s.player, here.controller)) {
      btns.push(B('ring-storm', 'storm', '攻城', '', () => this.addOrder({ id: this.newOrderId(), kind: 'army', army: id, order: { kind: 'siege', target: a.location, assault: true } })));
      btns.push(B('ring-block', 'blockade', '围困', '', () => this.addOrder({ id: this.newOrderId(), kind: 'army', army: id, order: { kind: 'siege', target: a.location, assault: false } })));
    } else if (!vassal && a.progress === 0 && here?.controller === s.player) btns.push(B('ring-reinforce', 'reinforce', '拨兵', '', () => this.formReinforce(id)));
    if (vassal) btns.push(B('ring-reward', 'reward', '犒赏', '', () => this.formReward(a.faction)));
    clear(ring).append(...btns);
    const n = btns.length, R = 58;
    btns.forEach((b, i) => { const ang = -Math.PI / 2 + (i - (n - 1) / 2) * 0.85; b.style.left = Math.cos(ang) * R + 'px'; b.style.top = Math.sin(ang) * R + 'px'; });
    ring.classList.remove('hidden');
    ring.dataset.army = id;
    this.placeRing();
    gsap.fromTo('#ring .rbtn', { scale: 0, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.25, stagger: 0.04, ease: 'back.out(2)' });
  },

  hideRing(this: App) { const r = $('#ring'); r.classList.add('hidden'); delete r.dataset.army; },

  placeRing(this: App) {
    const ring = $('#ring');
    const id = ring.dataset.army;
    if (!id || ring.classList.contains('hidden')) return;
    if (this.map.view.targeting || !this.s?.armies[id]) { ring.style.opacity = '0'; ring.style.pointerEvents = 'none'; return; }
    ring.style.opacity = ''; ring.style.pointerEvents = '';
    const st = this.map.stacks.find(x => x.armies.includes(id));
    if (!st) return;
    ring.style.transform = `translate(${st.sx}px, ${st.sy}px)`;
  },

  selectArmy(this: App, id: string) {
    if (this.hintStep === 4) this.advanceHint(5);   // 开局第五步：查看军队（2026-12-06 扩到八步）
    this.map.view.selectedArmy = id;
    this.map.view.selected = this.s!.armies[id]?.location ?? null;
    this.renderArmy(id);
    this.showRing(id);
    this.renderArmyBar();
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
        h('button', { class: 'segb' + (v === val ? ' on' : ''), id: `conduct-${k}-${String(val)}`, 'data-tip': tip, onclick: () => set(k, val) }, ic(icon), name))),
        // 触屏：所选一项的得失直接写出（规格 D3-1），其余长按看
        h('small', { class: 'tdi conduct-tip' }, opts.find(o => o[0] === v)?.[3] ?? ''));
    return h('div', { class: 'conduct', id: 'army-conduct' },
      h('div', { class: 'sec-title' }, ic('policy'), '军略', h('small', null, ' · 不占政令，下月起照行')),
      row('行军', [['steady', 'hold', '稳进', '每日行程七成五；沿途休整，每走一日士气 +0.3（至多 80）'], [null, 'move', '常行', '常例'], ['forced', 'charge', '急行', '每日行程一倍半，先敌而至；每走一日士气 −0.6、掉队千分之一点五']], 'pace', cur.pace),
      row('战法', [[null, 'event', '应变', '临阵应变，由部将按敌情指挥'], ['rush', 'charge', '强攻', '各营战力 +10%、全军压上不轻退；阵脚稍易动摇。撞上坚守营垒之敌则吃亏（营垒更坚），也易中诱敌之计。与坚守营垒不可并用'],
        ['lure', 'ambush', '诱敌', `佯败诱敌入伏：谋略不逊于敌便有成算（主将谋 ${s.chars[a.commander]?.ab.mou ?? '?'}），敌若强攻更易中计；敌将谋略高出十点以上则被识破，反致阵脚松动`],
        ['night', 'night', '夜袭', '为攻方时乘夜劫营：谋略、骑兵多、雾天成算高，雨天低；得手敌军士气体力大挫，失手己方疲惫。敌坚守营垒则多半有备']], 'tactic', cur.tactic),
      row('降卒', [[null, 'troops', '常例', '野战不收降卒；破城收残卒两成'], ['absorb', 'recruit', '收编', '野战得胜收败兵一成余至四分之一、破城收残卒三成五，并入本军；新附之卒士气低，拉低全军士气'],
        ['release', 'minxin', '释归', '降卒一概放还乡里：所在城民心上升，仁义之名一年内各城劝降 +8%']], 'captives', cur.captives),
      row('粮秣', [[null, 'grain', '粮台', `由粮台支粮饷（本家常例 ${fs}% 取于地方）`], ['forage', 'agri', '就粮', `取于地方增至 ${Math.min(90, fs + 35)}%，省粮台；分兵征敛行军慢一成五，所在城民心多降`],
        ['plunder', 'storm', '抄掠', `${inFoe ? '' : '（须在敌城下才抄掠，否则同就粮）'}在敌城：粮饷全取于敌，掳银解回粮台，士气 +4；敌城户口、民心大坏；纵掠之名一年内各城更不肯降`]], 'forage', cur.forage),
      row('营垒', [[false, 'move', '不扎营', '随时可动'], [true, 'wall', '坚守营垒', '驻扎不动时，敌来攻则据营而守：所受伤损八成、阵脚更稳，部将不轻出；行军之月不生效。与强攻不可并用']], 'camp', cur.camp));
  },
};
