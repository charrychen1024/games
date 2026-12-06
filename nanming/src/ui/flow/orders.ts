/* 排令：行军与选目标、加令撤令、预估局势、令旗栏 */
import type { GameState, Order, NodeId } from '../../core/types';
import { h, $, clear } from '../dom';
import { inputKind } from '../input/bind';
import { clearTargetPreview } from '../input/mapInput';
import gsap from 'gsap';
import { click, stampSfx, orderSfx } from '../audio';
import { portrait } from '../lazy';
import { cardArt } from '../cards';
import { isReduced } from '../motion';
import { hostile, nodeName } from '../../core/state';
import { POLICY_NAME } from '../../core/economy';
import { projectOrders, validateQueued, cascadeInvalid, orderBudget, orderCost, ordersUsed, describeOrder } from '../../core/orders';
import { polityOf } from '../../core/regime';
import { marchRoute } from '../../core/military';
import { supplyRoute } from '../../core/route';
import type { App } from '../app';
import { isPhone } from '../layout/tier';
import { POLICY_ICON, ORDER_ICON, ic, sameTarget } from '../common';
import { cmdAttr } from '../input/commands';

export const orderFlow = {
  /** 出征：敌城即进攻，友城即开赴，未交战则问是否宣战 */
  issueMarch(this: App, armyId: string, node: string, force?: 'move' | 'attack') {
    const s = this.s!, a = s.armies[armyId];
    if (!a) return;
    const vassal = a.faction !== s.player;
    const mi = this.marchInfo(armyId, node);
    if (!mi.path) { this.toast(mi.why ?? '无路可达', 'close'); return; }
    if (node === a.location && a.progress === 0 && mi.rel !== 'war') {
      if (vassal) { this.formCommand(armyId, { kind: 'hold' }); return; }
      this.addOrder({ id: this.newOrderId(), kind: 'army', army: armyId, order: { kind: 'hold' } }); return; }
    const send = (attack: boolean) => {
      const order = node === a.location && attack ? { kind: 'siege' as const, target: node, assault: true } : { kind: 'move' as const, target: node, attack };
      if (vassal) this.formCommand(armyId, order); else this.addOrder({ id: this.newOrderId(), kind: 'army', army: armyId, order });
    };
    if (mi.rel === 'war') { send(force !== 'move'); return; }
    if (mi.rel === 'friend' || force === 'move') { send(false); return; }
    const tgt = s.cities[node].controller, top = s.factions[tgt]?.overlord && !s.factions[s.factions[tgt].overlord!]?.defunct ? s.factions[tgt].overlord! : tgt;
    const tf = s.factions[top];
    this.sceneNext = { kind: 'war', opts: { a: this.party(s.player), b: this.party(top), seed: s.turn } };
    this.modal('war', `向${tf.short}宣战？`, `${nodeName(node)}属${s.factions[tgt].name}，两家尚未交兵`, [
      h('div', { class: 'war-ask' }, h('div', { class: 'wa-seal', style: { background: s.factions[s.player].color } }, polityOf(s, s.factions[s.player].polity).mark || s.factions[s.player].short), h('i', null, ic('war')), h('div', { class: 'wa-seal', style: { background: tf.color } }, polityOf(s, tf.polity).mark || tf.short)),
      h('div', { class: 'note', style: { textAlign: 'center' } }, `宣战后${tf.name}全境与你为敌，军队行至${nodeName(node)}即攻城。行程 ${mi.days} 日${mi.days > 30 ? `（约 ${Math.ceil(mi.days / 30)} 个月）` : ''}。`),
    ], [
      this.cancelBtn(),
      { label: '只开赴，不进攻', icon: 'move', onclick: () => { send(false); } },
      { label: '宣战并进攻', icon: 'war', primary: true, id: 'war-ok', onclick: () => { this.addOrder({ id: this.newOrderId(), kind: 'war', target: top }); send(true); } },
    ]);
  },

  /** 进入选目标：屏幕上方一条提示带“取消”；点空地、右键、Esc、再点一次出征都可取消 */
  beginTarget(this: App, army: string, text: string, cb: (node: NodeId) => void, onArmy?: (foe: string) => void, mode: 'march' | 'supply' = 'march') {
    clearTargetPreview();   // 换成另一种目标命令时，上一次的预览不算数（2026-12-05 复核）
    this.targetMode = mode;
    this.map.view.targeting = { army, path: null };
    this.targetCb = cb;
    this.targetArmy = onArmy ?? null;
    ($('#map') as HTMLCanvasElement).classList.add('targeting');
    // 手机：选目标要看整张地图，先收起半屏的抽屉（规格 E1-1）
    if (isPhone()) { $('#panel').classList.add('hidden'); $('#cmddock').classList.add('hidden'); this.hideRing(); }
    document.getElementById('targetbar')?.remove();
    const bar = h('div', { id: 'targetbar', class: 'hud' }, ic('target'), h('span', null, text),
      h('small', null, inputKind() === 'touch' ? '点空地或「取消」也可取消' : '点空地、右键或 Esc 也可取消'),
      h('button', { id: 'target-cancel', ...cmdAttr('cancel'), onclick: (e: Event) => { e.stopPropagation(); click(); this.endTarget(); } }, ic('close'), '取消'));
    $('#app').append(bar);
    gsap.fromTo(bar, { y: -12, opacity: 0 }, { y: 0, opacity: 1, duration: isReduced() ? 0.01 : 0.2 });
  },

  endTarget(this: App) {
    clearTargetPreview();
    this.map.view.targeting = null;
    this.targetCb = null;
    this.targetArmy = null;
    ($('#map') as HTMLCanvasElement).classList.remove('targeting');
    document.getElementById('targetbar')?.remove();
  },

  /** 截击敌军：开赴其所在之地；两军同处即野战 */
  issueIntercept(this: App, armyId: string, foeId: string) {
    const s = this.s!, a = s.armies[armyId], foe = s.armies[foeId];
    if (!a || !foe) return;
    if (!hostile(s, a.faction, foe.faction)) { this.toast(`与${s.factions[foe.faction].short}未交战，不能截击；可点其城宣战`, 'close'); return; }
    const mi = this.marchInfo(armyId, foe.location);
    if (!mi.path) { this.toast('无路可达', 'close'); return; }
    if (foe.location === a.location) { this.toast(`${foe.name}就在此地，月末两军相遇即交战`, 'war'); return; }
    const c = s.cities[foe.location];
    const attackCity = !!c && hostile(s, a.faction, c.controller);
    const order = { kind: 'move' as const, target: foe.location, attack: attackCity };
    if (a.faction !== s.player) this.formCommand(armyId, order); else this.addOrder({ id: this.newOrderId(), kind: 'army', army: armyId, order });
    this.toast(`${a.name}开赴${nodeName(foe.location)}截击${foe.name}${foe.progress > 0 || foe.path.length ? '（敌在行军，未必遇上）' : ''}`, 'war');
  },

  proj(this: App): GameState {
    const s = this.s!;
    const key = s.turn + '|' + s.nextId + '|' + this.orders.map(o => o.id).join(',');
    if (this.projS && this.projKey === key && this.projBase === s) return this.projS;
    this.projS = projectOrders(s, this.orders); this.projKey = key; this.projBase = s;
    return this.projS;
  },

  /** 已排命令在此城动用（正）或调入（负）的钱粮 */
  pendingSpend(this: App, node: string, field: 'grain' | 'silver'): number {
    const c = this.s!.cities[node], p = this.proj().cities[node];
    return c && p ? c[field] - p[field] : 0;
  },

  newOrderId(this: App) { return `o${this.s!.turn}-${++this.seq}`; },

  addOrder(this: App, o: Order) {
    const s = this.s!;
    if (this.resolving) { this.toast('本月结算中，命令留待下月', 'hourglass', 'alert'); return false; }
    const rest = this.orders.filter(x => !(x.kind === o.kind && sameTarget(x, o)));
    // 按已排命令执行之后的局面校验：同城两笔募兵共用名额，先劝捐后募兵按劝捐后的府库
    const err = validateQueued(s, rest, o);
    if (err) { this.toast(err, 'close'); return false; }
    const bud = orderBudget(s, s.player);
    if (ordersUsed(rest) + orderCost(o) > bud.total) {
      this.warnBudget();
      return false;
    }
    this.orders = rest;
    this.orders.push(o);
    click();
    this.toast(describeOrder(s, o), ORDER_ICON[o.kind]);
    this.renderOrders(); this.renderTop(); this.refreshPanel(); this.renderArmyBar();
    if (this.hintStep <= 1) this.advanceHint(2);
    // 开局第六步：给军队下一道令（出征）
    else if (this.hintStep === 5 && o.kind === 'army') this.advanceHint(6);
    this.orderFx(o);
    return true;
  },

  /** 下令的反馈：在地图上落印、粮车出发、目标处涟漪；命令条从上方落入 */
  orderFx(this: App, o: Order) {
    const s = this.s!;
    const m = this.map;
    const fac = s.factions[s.player];
    const stamp = (node: string | undefined, text: string, color = '#c8352a') => { if (node && s.cities[node]) m.addFx({ kind: 'stamp', node, text, color, dur: 1200 }); };
    stampSfx(); orderSfx(o.kind);
    switch (o.kind) {
      case 'policy': m.addFx({ kind: 'card', node: o.node, img: cardArt(POLICY_ICON[o.policy], '#8c6a35', 0), text: POLICY_NAME[o.policy], dur: 2000 }); stamp(o.node, '政'); break;
      case 'recruit': m.addFx({ kind: 'march', node: o.node, color: fac.color, dur: 1800 }); m.addFx({ kind: 'float', node: o.node, text: `+${o.troops} 兵`, color: '#bfe6b7', dur: 1500, delay: 500 }); break;
      case 'appoint': { const c = s.chars[o.char]; m.addFx({ kind: 'card', node: o.node, img: portrait(c, fac.color, fac.polity), text: c.name, dur: 2000 }); stamp(o.node, '任'); break; }
      case 'transfer': { const leg = supplyRoute(s, s.player, o.from, o.to); if (!leg.reason) m.addFx({ kind: 'convoy', node: o.from, path: [o.from, ...leg.path], text: o.grain ? 'grain' : 'silver', dur: 1600 + Math.min(1600, leg.path.length * 150) }); stamp(o.from, '调'); break; }
      case 'army': case 'command': {
        const a = s.armies[o.army];
        stamp(a?.location, o.kind === 'command' ? '令' : '军');
        if (o.order.kind !== 'hold') m.addFx({ kind: 'ripple', node: o.order.target, color: o.order.kind === 'move' && !o.order.attack ? '#f0cf86' : '#e0503f', dur: 1400, delay: 250 });
        break;
      }
      case 'reinforce': stamp(o.node, '兵'); break;
      case 'envoy': m.addFx({ kind: 'treaty', node: s.factions[o.target]?.capital, color: fac.color, color2: s.factions[o.target]?.color, text: '使', dur: 2200 }); break;
      case 'persuade': stamp(o.node, '降', '#2f6f8f'); break;
      case 'reward': stamp(s.factions[o.vassal]?.capital, '赏', '#b0702a'); break;
      case 'independence': stamp(fac.capital, '立'); break;
      case 'war': stamp(s.factions[o.target]?.capital, '战', '#8f2015'); break;
      case 'raise': stamp(o.node, '兵'); m.addFx({ kind: 'float', node: o.node, text: `出兵 ${o.troops}`, color: '#f0cf86', dur: 1500, delay: 200 }); break;
    }
    const chip = $('#orders').lastElementChild as HTMLElement | null;
    if (chip) gsap.from(chip, { y: -60, scale: 1.4, opacity: 0, duration: 0.45, ease: 'back.out(1.8)' });
    const btn = $('#btn-next');
    if (btn) gsap.fromTo(btn, { scale: 1.08 }, { scale: 1, duration: 0.35, ease: 'power2.out' });
  },

  /** 撤销本月所排之令（月末才施行，此前皆可撤）。后面的命令若靠这一道才成立，列出来一并撤去 */
  removeOrder(this: App, id: string) {
    const s = this.s!;
    const target = this.orders.find(o => o.id === id);
    const deps = cascadeInvalid(s, this.orders, id);
    const drop = (ids: string[]) => { this.orders = this.orders.filter(o => !ids.includes(o.id)); this.renderOrders(); this.renderTop(); this.refreshPanel(); this.renderArmyBar(); };
    if (!deps.length || !target) { drop([id]); return; }
    this.modal('close', '撤销连带', `撤去“${describeOrder(s, target)}”`, [
      h('div', { class: 'note', id: 'undo-deps' }, '以下命令靠这一道才成立，撤去后不再可行，将一并撤销：'),
      h('div', { class: 'rows' }, ...deps.map(d => h('div', { class: 'row mine' }, ic(ORDER_ICON[d.order.kind]), h('span', { class: 't' }, describeOrder(s, d.order)), h('b', { class: 'down' }, d.why))))],
      [{ label: `一并撤销（${deps.length + 1} 道）`, icon: 'close', primary: true, id: 'undo-ok', onclick: () => drop([id, ...deps.map(d => d.order.id)]) }, { label: '不撤', icon: 'ok', onclick: () => {} }]);
  },

  /** 政令用尽：醒目的红色警示（在一切弹窗之上），顶栏政令数与政令台的令点一齐跳动 */
  warnBudget(this: App) {
    const bud = orderBudget(this.s!, this.s!.player);
    this.toast(`本月政令已用尽（${bud.total} 道）· 可撤下一道再下 · 调动军队不占政令`, 'close', 'alert');
    gsap.fromTo('#pill-orders', { scale: 1.35 }, { scale: 1, duration: 0.6, ease: 'elastic.out(1, 0.4)' });
    if (!isReduced()) gsap.fromTo('#cmddock .dk-pips', { x: -6 }, { x: 0, duration: 0.5, ease: 'elastic.out(1.2, 0.3)' });
  },

  renderOrders(this: App) {
    const box = clear($('#orders'));
    if (!this.s || !this.orders.length) return;
    box.append(h('span', { class: 'ord-label', 'data-tip': '所排之令都在月末结算时依次施行；结算之前随时可撤，撤去一道时，靠它才成立的命令会一并撤去。结算之后已成定局，不能再撤。' }, `本月命令 ${this.orders.length} · 月末施行`));
    for (const o of this.orders) {
      box.append(h('div', { class: 'order hud', title: describeOrder(this.s, o) }, ic(ORDER_ICON[o.kind]), h('span', null, describeOrder(this.s, o)),
        h('button', { title: '撤销', onclick: () => this.removeOrder(o.id) }, ic('close'))));
    }
  },

  updatePlanned(this: App) {
    const s = this.s!;
    const planned: { army: string; path: string[] }[] = [];
    for (const o of this.orders) {
      const ord = o.kind === 'army' || o.kind === 'command' ? o.order : null;
      const id = o.kind === 'army' || o.kind === 'command' ? o.army : null;
      if (!ord || !id || ord.kind === 'hold') continue;
      const a = s.armies[id];
      const { path } = marchRoute(s, a, ord.target);
      if (path) planned.push({ army: id, path });
    }
    this.map.view.planned = planned;
  },
};
