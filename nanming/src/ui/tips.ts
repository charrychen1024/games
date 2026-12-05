/* 悬停提示：data-tip 说明与地图上城池、军队的小卡 */
import { h, $, clear, wan } from './dom';
import { POLITIES } from '../data/factions';
import { NODE, marchPlan, routeBetween } from '../data/geography';
import { friendly, hostile, troopsText, roughTroops, nodeName, charName } from '../core/state';
import { GRAIN_PER_SOLDIER, SILVER_PER_FIELD_SOLDIER, forageShare, supplyChoiceError, supplyLegOf } from '../core/economy';
import { armyOrderText } from '../core/orders';
import { marchRoute, paceOf } from '../core/military';
import { routeNotes } from '../core/route';
import type { App } from './app';
import { ic, touchTip } from './common';
import { createGesture, LONG_MS, type Gesture, type Intent } from './input/gesture';
import { inputKind } from './input/bind';

/** 确认操作的说法：鼠标“左键”，触屏“再点一次”（规格 A2-5） */
const act = () => (inputKind() === 'touch' ? '再点一次' : '左键');

export const tips = {
  /** 提示气泡：统一用游戏样式，不用浏览器自带的 title 小黄条 */
  bindTips(this: App) {
    const tip = h('div', { id: 'gtip', class: 'hidden' });
    document.body.append(tip);
    let cur: HTMLElement | null = null;
    const show = (el: HTMLElement) => {
      cur = el;
      tip.textContent = inputKind() === 'touch' ? touchTip(el.dataset.tip!) : el.dataset.tip!;
      tip.classList.remove('hidden');
      const r = el.getBoundingClientRect(), w = tip.offsetWidth, hh = tip.offsetHeight;
      let x = r.left + r.width / 2 - w / 2, y = r.bottom + 8;
      if (y + hh > window.innerHeight - 6) y = r.top - hh - 8;
      x = Math.max(6, Math.min(window.innerWidth - w - 6, x));
      tip.style.left = x + 'px'; tip.style.top = y + 'px';
    };
    const tipEl = (t: EventTarget | null) => {
      const el = (t as HTMLElement)?.closest?.('[data-tip], [title]') as HTMLElement | null;
      if (el && el.hasAttribute('title')) { el.dataset.tip = el.getAttribute('title')!; el.removeAttribute('title'); }
      return el && el.dataset.tip && el.id !== 'map' ? el : null;
    };
    // 鼠标：悬停即显示（触屏的 pointerover 不算悬停）
    document.addEventListener('pointerover', e => {
      if (e.pointerType !== 'mouse') return;
      const el = tipEl(e.target);
      if (!el) { tip.classList.add('hidden'); cur = null; return; }
      if (el !== cur) show(el);
    });
    // 触屏（规格 A2-4）：长按显示，松手后保留，直到点按别处；长按之后的那一下点击不算点按钮
    let press: { g: Gesture; el: HTMLElement; id: number; timer: number } | null = null;
    let eatClick = false;
    const end = () => { if (press) clearTimeout(press.timer); press = null; };
    document.addEventListener('pointerdown', e => {
      tip.classList.add('hidden'); cur = null; end(); eatClick = false;
      if (e.pointerType === 'mouse') return;
      this.hideTip();   // 地图上长按出的小卡：点按别处收起
      const el = tipEl(e.target);
      if (!el) return;
      const g = createGesture();
      const fire = (xs: Intent[]) => { if (press && xs.some(x => x.type === 'longPress')) { show(press.el); eatClick = true; end(); } };
      g.feed({ type: 'down', id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), kind: 'touch' });
      press = { g, el, id: e.pointerId, timer: window.setTimeout(() => fire(g.tick(performance.now())), LONG_MS + 5) };
    }, true);
    document.addEventListener('pointermove', e => { if (press && e.pointerId === press.id) { press.g.feed({ type: 'move', id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), kind: 'touch' }); if (press.g.due === null) end(); } }, true);
    document.addEventListener('pointerup', end, true);
    document.addEventListener('pointercancel', end, true);
    document.addEventListener('click', e => { if (eatClick) { eatClick = false; e.preventDefault(); e.stopPropagation(); } }, true);
  },

  showTip(this: App, p: { kind: 'node' | 'army'; id: string } | null, x: number, y: number) {
    const tip = $('#tooltip');
    if (!p || !this.s) { this.hideTip(); return; }
    const s = this.s;
    clear(tip);
    tip.className = 'hud';
    const row = (icon: string, val: string) => h('div', { class: 'tt-r' }, ic(icon), h('b', null, val));
    if (p.kind === 'node') {
      const c = s.cities[p.id], n = NODE[p.id];
      const f = s.factions[c.controller];
      const known = this.known(p.id);
      tip.append(h('div', { class: 'tt-h' }, h('span', { style: { width: '12px', height: '12px', borderRadius: '50%', background: f.color, display: 'inline-block', border: '1.5px solid #fff' } }), n.name),
        row('factions', `${f.short} · 奉${POLITIES[f.polity].name}`),
        row('troops', known ? troopsText(c.garrison) : roughTroops(c.garrison)),
        row('wall', `城防 ${Math.round(c.wall)}`));
      if (s.sieges[p.id]) tip.append(row('siege', `被围 · 第 ${s.sieges[p.id].months} 月`));
      if (this.map.view.targeting && this.targetMode === 'supply') {
        // 改粮台：此城能否支粮、每月支多少、出自谁家府库
        const a = s.armies[this.map.view.targeting.army];
        const err = supplyChoiceError(s, a, p.id);
        const k = 1 - forageShare(s, a.faction);
        const leg = err ? null : supplyLegOf(s, { faction: a.faction, location: a.location, supply: p.id });
        const g = Math.round(a.troops * GRAIN_PER_SOLDIER * k / (leg?.keep || 1)), v = Math.round(a.troops * SILVER_PER_FIELD_SOLDIER * k);
        tip.className = 'hud march';
        clear(tip).append(h('div', { class: 'tt-h' }, h('span', { style: { width: '12px', height: '12px', borderRadius: '50%', background: f.color, display: 'inline-block', border: '1.5px solid #fff' } }), n.name, h('small', null, c.controller === a.faction ? '本方' : f.short)));
        if (err) tip.append(h('div', { class: 'mc-warn' }, ic('close'), err));
        else {
          tip.append(h('div', { class: 'tt-r' }, ic('grain'), h('b', null, `每月支粮 ${wan(g)} 石`)), h('div', { class: 'tt-r' }, ic('silver'), h('b', null, `饷银 ${wan(v)} 两`)));
          if (leg?.days) tip.append(h('div', { class: 'tt-r' }, ic('transfer'), `转运 ${leg.days} 日到军中，途耗约 ${Math.round((1 - leg.keep) * 100)}%（已算在支粮内）`));
          tip.append(h('div', { class: c.controller === a.faction ? 'tt-r' : 'mc-warn' }, ic('factions'), c.controller === a.faction ? `出自本方${n.name}府库（现存粮 ${wan(c.grain)} 石、银 ${wan(c.silver)} 两）` : `出自${f.name}府库：驻在此城才由其就地支应`));
          tip.append(h('div', { class: 'mc-act' }, p.id === a.supply ? '现为粮台' : `${act()}：设为粮台`));
        }
      } else if (this.map.view.targeting) {
        const mi = this.marchInfo(this.map.view.targeting.army, p.id);
        tip.className = 'hud march';
        clear(tip).append(h('div', { class: 'tt-h' }, h('span', { style: { width: '12px', height: '12px', borderRadius: '50%', background: f.color, display: 'inline-block', border: '1.5px solid #fff' } }), n.name, h('small', null, `${f.short}${mi.rel === 'war' ? ' · 敌' : mi.rel === 'friend' ? ' · 友' : ' · 未交战'}`)));
        if (!mi.path) tip.append(h('div', { class: 'mc-warn' }, ic('close'), mi.why ?? '无路可达'));
        else {
          if (mi.blocked.length) {
            // 途中有敌城挡路：行军到第一座敌城即停，先写这一程
            const a = s.armies[this.map.view.targeting.army];
            const stop = mi.blocked[0];
            const d = marchPlan(a.location, mi.path.slice(0, mi.path.indexOf(stop) + 1), a.progress, paceOf(a)).pop()?.day ?? 0;
            tip.append(h('div', { class: 'mc-days' }, h('b', null, String(d)), ' 日', h('span', null, `至${nodeName(stop)}即停`)));
            tip.append(h('div', { class: 'mc-warn' }, ic('siege'), `${nodeName(stop)}有敌把守，须先攻下${mi.blocked.length > 1 ? `（沿途另有${mi.blocked.slice(1).map(nodeName).join('、')}）` : ''}；道路畅通时全程 ${mi.days} 日${mi.days > 30 ? `（约 ${Math.ceil(mi.days / 30)} 个月）` : ''}`));
          } else {
            tip.append(h('div', { class: 'mc-days' }, h('b', null, String(mi.days)), ' 日', h('span', null, mi.days > 30 ? `约 ${Math.ceil(mi.days / 30)} 个月` : '本月可到')));
            if (mi.days > 30 && mi.reach) tip.append(h('div', { class: 'tt-r' }, ic('calendar'), h('b', null, `本月行至${nodeName(mi.reach)}`)));
          }
          if (mi.via.length) tip.append(h('div', { class: 'mc-warn' }, ic('factions'), `借道${mi.via.map(v => `${nodeName(v)}（${s.factions[s.cities[v].controller]?.short ?? ''}）`).join('、')}：未交战之地，过境不停`));
          if (mi.land) tip.append(h('div', { class: 'mc-warn' }, ic('navy'), `须在${nodeName(mi.land)}舍舟登岸，水师改为步卒`));
          if (mi.rel === 'neutral') tip.append(h('div', { class: 'mc-warn' }, ic('war'), `与${s.factions[c.controller].short}未交战，进攻须宣战`));
          tip.append(h('div', { class: 'mc-act' }, `${act()}：${mi.rel === 'war' ? '进攻' : mi.rel === 'friend' ? '开赴' : '宣战或开赴'}`));
        }
      }
    } else {
      const a = s.armies[p.id];
      const mine = this.isMineOrVassal(a.faction);
      // 敌军的去向与日程不得而知，只见其所在
      const seen = mine || friendly(s, s.player, a.faction);
      tip.append(h('div', { class: 'tt-h' }, a.name), row('person', charName(s, a.commander)), row('troops', mine ? troopsText(a.troops) : roughTroops(a.troops)), row('move', seen ? armyOrderText(a.order) : a.progress > 0 ? '行军中，去向不明' : '驻扎'));
      if (this.map.view.targeting && this.targetArmy && !mine) {
        tip.append(h('div', { class: 'mc-act' }, hostile(s, s.player, a.faction) ? `${act()}：开赴${nodeName(a.location)}截击` : '未交战，不能截击'));
      }
    }
    tip.classList.remove('hidden');
    tip.style.left = Math.min(window.innerWidth - 270, x + 16) + 'px';
    tip.style.top = Math.min(window.innerHeight - 140, y + 16) + 'px';
  },

  hideTip(this: App) { $('#tooltip').classList.add('hidden'); },

  /** 行军估算：天数、本月走到哪、途经敌城、与目标的关系 */
  marchInfo(this: App, armyId: string, node: string): { path: string[] | null; days: number; reach: string | null; blocked: string[]; via: string[]; why?: string; rel: 'war' | 'friend' | 'neutral'; land?: string | null } {
    const s = this.s!, a = s.armies[armyId];
    const { path, error } = marchRoute(s, a, node);
    const ctrl = s.cities[node].controller;
    const rel = hostile(s, a.faction, ctrl) ? 'war' : friendly(s, a.faction, ctrl) ? 'friend' : 'neutral';
    if (!path) return { path, days: 0, reach: null, blocked: [], via: [], rel, why: error };
    const plan = marchPlan(a.location, path, a.progress, paceOf(a));
    const reach = [...plan].reverse().find(x => x.day <= 30)?.node ?? null;
    // 途经敌城：到城下即停（与月结同一规矩）；中立之城借道
    const { stops: blocked, via } = routeNotes(s, a.faction, path);
    // 水师途经陆路：要舍舟登岸
    let land: string | null = null;
    if (a.mix.navy > 0) { let c = a.location; for (const p of path) { if (routeBetween(c, p)?.kind === 'land') { land = c; break; } c = p; } }
    return { path, days: plan.length ? plan[plan.length - 1].day : 0, reach, blocked, via, rel, land };
  },
};
