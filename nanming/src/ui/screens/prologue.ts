/* 首次入幕三段（方案第六节）：甲申之变 → 天下分立 → 你的目标与一月循环。
 * 手动继续，不自动翻页；全程可跳过；看完与跳过都记为已看过。背景只用现有地图做低成本定位与静态高亮，
 * 减少动态效果时直接切换、不飞镜。从「玩法」重看时不动对局、不改“已看过”。按需加载，不进首屏包。 */
import { h, $ } from '../dom';
import gsap from 'gsap';
import { click } from '../audio';
import { PROLOGUE, LOOP_STEPS, inputLine } from '../../data/prologue';
import { PICK, ic } from '../common';
import { isolate } from '../layout/isolate';
import { isReduced } from '../motion';
import { markPrologue } from '../onboard';
import type { App } from '../app';

const CN = ['一', '二', '三'];

export function showPrologue(app: App, opts: { replay?: boolean } = {}): Promise<void> {
  return new Promise(resolve => {
    const replay = !!opts.replay;
    const touch = document.documentElement.dataset.input === 'touch';
    const reduced = isReduced();
    const onMap = !app.s;   // 只在标题页（没有对局）才动背景镜头
    let i = 0, done = false, hlTimer = 0;
    const page = h('span', { class: 'pl-page' });
    const skip = h('button', { class: 'pl-skip', id: 'pl-skip', type: 'button', onclick: () => finish('skipped') }, ic('exit'), '跳过背景');
    const title = h('h2', { id: 'pl-title' });
    const body = h('p', { class: 'pl-body' });
    const extra = h('div', { class: 'pl-extra' });
    const nextLabel = h('b');
    const next = h('button', { class: 'pl-next', id: 'pl-next', type: 'button', onclick: () => advance() }, nextLabel, ic('next')) as HTMLButtonElement;
    const card = h('div', { class: 'pl-card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'pl-title' },
      h('div', { class: 'pl-h' }, page, replay ? null : skip), title, body, extra, h('div', { class: 'pl-f' }, next));
    const el = h('div', { id: 'prologue' }, card);

    const backdrop = (k: number) => {
      if (!onMap) return;
      clearInterval(hlTimer); hlTimer = 0;
      const m = app.map;
      m.view.highlight = null;
      m.view.beacon = k === 0 ? 'beijing' : null;
      if (k === 0) m.focus('nanjing', 1.0);
      else if (k === 1) {
        m.focus('wuchang', 1.0);
        // 五家开局区域轮着亮一下；简化演出时静止
        if (!reduced) { let j = 0; m.view.highlight = PICK[0].id; hlTimer = window.setInterval(() => { j = (j + 1) % PICK.length; m.view.highlight = PICK[j].id; }, 2400); }
      } else m.focus('nanjing', 1.15);
    };

    const paint = () => {
      const c = PROLOGUE[i];
      page.textContent = `${CN[i]}／三`;
      title.replaceChildren(c.title, c.sub ? h('small', null, c.sub) : '');
      body.textContent = c.text;
      extra.replaceChildren();
      if (i === 2) {
        const loop = h('div', { class: 'pl-loop', 'aria-label': '每月：读军情、下命令、结束本月，再核对结果与原因' });
        LOOP_STEPS.forEach((s, k) => { if (k) loop.append(h('i', { class: 'pl-arrow' }, '→')); loop.append(h('span', { class: 'pl-step' }, ic(s.icon), s.label)); });
        extra.append(loop, h('div', { class: 'pl-back' }, ic('why'), '核对结果与原因'), h('div', { class: 'pl-input' }, ic(touch ? 'pointing' : 'map'), inputLine(touch)));
      }
      nextLabel.textContent = i < PROLOGUE.length - 1 ? '继续' : replay ? '返回玩法' : '择一方';
      backdrop(i);
      requestAnimationFrame(() => next.focus({ preventScroll: true }));
      if (!reduced) gsap.fromTo(card, { opacity: 0.3, y: 8 }, { opacity: 1, y: 0, duration: 0.28, ease: 'power2.out', clearProps: 'transform' });
    };
    const advance = () => { click(); if (i < PROLOGUE.length - 1) { i++; paint(); } else finish('seen'); };
    const finish = (kind: 'seen' | 'skipped') => {
      if (done) return;
      done = true;
      if (kind === 'skipped') click();
      if (!replay) markPrologue(kind);
      clearInterval(hlTimer);
      window.removeEventListener('keydown', onKey, true);
      undo();
      if (onMap) { app.map.view.highlight = null; app.map.view.beacon = null; }
      const gone = () => { el.remove(); resolve(); };
      if (reduced) gone(); else gsap.to(el, { opacity: 0, duration: 0.25, onComplete: gone });
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        const f = [...el.querySelectorAll<HTMLElement>('button:not([disabled])')];
        if (!f.length) return;
        e.preventDefault();
        const at = f.indexOf(document.activeElement as HTMLElement);
        f[(at < 0 ? 0 : at + (e.shiftKey ? -1 : 1) + f.length) % f.length]?.focus();
        return;
      }
      if (e.key === 'Escape') { e.preventDefault(); finish(replay ? 'seen' : 'skipped'); return; }
      if ((e.key === 'Enter' || e.key === ' ') && !(e.target as HTMLElement | null)?.closest?.('button')) { e.preventDefault(); advance(); }
    };
    $('#app').append(el);
    const undo = isolate([...$('#app').children], [el, ...['#modal', '#toast', '#rotate', '#tooltip'].map(q => $(q)).filter(Boolean)] as Element[]);
    window.addEventListener('keydown', onKey, true);
    if (onMap) clearInterval(app.titleTimer);
    paint();
  });
}
