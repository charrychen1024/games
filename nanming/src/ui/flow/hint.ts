/* 开局三步提示与回到都城 */
import type { GameState } from '../../core/types';
import { nodePt } from '../../render/map';
import { h, $, clear } from '../dom';
import gsap from 'gsap';
import { successSfx } from '../audio';
import { isReduced } from '../motion';
import { nodeName, citiesOf } from '../../core/state';
import type { App } from '../app';
import { HINT_KEY, ic } from '../common';
import { isPhone } from '../layout/tier';

export const hintFlow = {
  /* ================= 开局三步（目标追踪） ================= */
  showHint(this: App): void {
    const el = $('#hint');
    if (!this.s || this.hintStep >= 3) { el.classList.add('hidden'); this.map.view.beacon = null; return; }
    const cap = this.s.factions[this.s.player].capital;
    const steps: [string, string][] = [['city', `点你的都城：${nodeName(cap)}`], ['policy', '下一道命令'], ['next', '结束本月']];
    clear(el);
    el.className = 'hud';
    el.append(h('div', { class: 'q-h' }, ic('goal'), h('b', null, '开局三步'), h('button', { class: 'q-x', 'aria-label': '不再提示', 'data-tip': '不再提示', onclick: () => { this.hintStep = 9; try { localStorage.setItem(HINT_KEY, '9'); } catch { /* ignore */ } this.showHint(); this.renderTop(); } }, ic('close'))));
    steps.forEach(([icon, text], i) => el.append(h('div', { class: 'q-step' + (i < this.hintStep ? ' done' : i === this.hintStep ? ' now' : '') }, h('i', { class: 'q-box' }, i < this.hintStep ? ic('ok') : String(i + 1)), ic(icon), h('span', null, text))));
    // 触屏手势一句（规格 D3-3）：只在触屏输入时显示
    el.append(h('div', { class: 'q-gest touch-only', id: 'hint-gesture' }, ic('pointing'), h('span', null, '双指缩放 · 长按看说明')));
    el.classList.remove('hidden');
    // 手机：缩成一行小条，点按展开这一步的说明（规格 E2-13）
    el.onclick = e => { if (isPhone() && !(e.target as HTMLElement).closest('.q-x')) el.classList.toggle('open'); };
    this.map.view.beacon = this.hintStep === 0 ? cap : null;
    gsap.from('#hint .q-step.now', { x: -10, opacity: 0.3, duration: 0.4 });
  },

  /** 完成一步：打勾、下一步 */
  advanceHint(this: App, to: number): void {
    if (this.hintStep >= to || this.hintStep >= 9) return;
    this.hintStep = to;
    successSfx();
    if (to >= 3) {
      try { localStorage.setItem(HINT_KEY, '9'); } catch { /* ignore */ }
      const el = $('#hint');
      el.classList.remove('hidden');   // 月结时被收起过，完成反馈要先露出来（2026-12-05 UI 专项审查）
      el.style.opacity = '';
      this.map.view.beacon = null;
      clear(el).append(h('div', { class: 'q-done' }, ic('winner'), h('b', null, '上手了'), h('small', null, '接下来，天下由你')));
      gsap.fromTo(el, { scale: 1.15 }, { scale: 1, duration: 0.4, ease: 'back.out(2)' });
      setTimeout(() => gsap.to(el, { opacity: 0, duration: 0.5, onComplete: () => { el.classList.add('hidden'); el.style.opacity = ''; } }), 2600);
      this.hintStep = 9;
      return;
    }
    this.showHint();
    this.renderTop();
  },

  /** 本方的“家”：治所仍在手中就是治所，否则取兵最多的己方军队或城池所在 */
  homeNode(this: App, s0?: GameState): string | null {
    const s = s0 ?? this.s!;
    const f = s.factions[s.player];
    if (f && s.cities[f.capital]?.controller === s.player) return f.capital;
    const a = Object.values(s.armies).filter(x => x.faction === s.player).sort((x, y) => y.troops - x.troops)[0];
    if (a) return a.location;
    const c = citiesOf(s, s.player).sort((x, y) => y.garrison - x.garrison)[0];
    return c?.id ?? f?.capital ?? null;
  },

  /** 镜头不在本方一带时飞回去（已在画面中间一带就不动） */
  flyHome(this: App, force = false): boolean {
    const id = this.homeNode(); if (!id) return false;
    const [x, y] = nodePt(id);
    const m = this.map, d = Math.hypot((x - m.cam.x) * m.cam.z, (y - m.cam.y) * m.cam.z);
    if (!force && d < Math.min(m.w, m.h) * 0.3) return false;
    const z = Math.max(1.8, Math.min(2.4, m.cam.z));
    if (isReduced()) m.focus(id, z); else m.flyTo(id, z);
    return true;
  },
};
