/* 入幕只在标题页取用舆图。翻幕由玩家控制，重看沿用原先的引导记录。 */
import gsap from 'gsap';
import { PROLOGUE, LOOP_STEPS, inputLine } from '../../data/prologue';
import { h, $ } from '../dom';
import { click } from '../audio';
import { PICK, ic } from '../common';
import { isolate } from '../layout/isolate';
import { isReduced } from '../motion';
import { markPrologue } from '../onboard';
import throne from '../../assets/prologue-throne.webp?url';
import city from '../../assets/prologue-city.webp?url';
import siege from '../../assets/prologue-siege.webp?url';
import type { App } from '../app';

const ILLUSTRATIONS = { throne, city, siege };

export function showPrologue(app: App, { replay = false } = {}): Promise<void> {
  return new Promise(resolve => {
    const reduced = isReduced();
    const map = app.map;
    const restoreCamera = { ...map.cam };
    const liveMap = !app.s;
    let i = 0, done = false;

    const page = h('span', { class: 'pl-page' });
    const marks = PROLOGUE.map(() => h('i'));
    const context = h('div', { class: 'pl-context' });
    const title = h('h2', { id: 'pl-title' });
    const body = h('p', { class: 'pl-body', id: 'pl-content' });
    const cue = h('p', { class: 'pl-cue' });
    const copy = h('div', { class: 'pl-copy', 'aria-live': 'polite' }, context, title, body, cue);
    const writing = h('div', { class: 'pl-writing' }, copy);
    const visual = h('div', { class: 'pl-visual' });
    const skip = h('button', { class: 'pl-skip', id: 'pl-skip', type: 'button', onclick: () => finish('skipped') },
      replay ? '返回玩法' : '跳过入幕', ic('exit'));
    const back = h('button', { class: 'pl-back', id: 'pl-back', type: 'button', onclick: () => goBack() }, ic('next'), '上一幕');
    const nextLabel = h('b');
    const next = h('button', { class: 'pl-next', id: 'pl-next', type: 'button', onclick: () => advance() }, nextLabel, ic('next'));
    const panel = h('div', { class: 'pl-panel', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'pl-title', 'aria-describedby': 'pl-content' },
      h('header', { class: 'pl-header' }, h('div', { class: 'pl-progress' }, page, h('div', { class: 'pl-marks', 'aria-hidden': 'true' }, ...marks)), skip),
      writing, visual,
      h('footer', { class: 'pl-footer' }, back, next));
    const el = h('div', { id: 'prologue' }, panel);

    const paint = () => {
      const act = PROLOGUE[i];
      const atlas = act.art === 'factions' || act.art === 'realm';
      const wasAtlas = el.hasAttribute('data-atlas');
      el.dataset.act = act.id;
      el.toggleAttribute('data-atlas', atlas && liveMap);
      page.textContent = `入幕 ${i + 1} / ${PROLOGUE.length}`;
      marks.forEach((m, k) => { m.dataset.state = k === i ? 'current' : k < i ? 'read' : 'upcoming'; });
      context.textContent = act.context;
      title.textContent = act.title;
      body.textContent = act.text;
      cue.textContent = act.cue ?? '';
      writing.scrollTop = 0;
      nextLabel.textContent = i < PROLOGUE.length - 1 ? '继续' : replay ? '返回玩法' : '选择势力';
      if (i === 0 && document.activeElement === back) next.focus({ preventScroll: true });
      back.hidden = i === 0;

      visual.replaceChildren();
      if (typeof act.art === 'object') {
        visual.append(h('figure', { class: 'pl-ink' },
          h('img', { src: ILLUSTRATIONS[act.art.image], alt: '', decoding: 'async' }), h('figcaption', null, act.art.caption)));
      } else if (act.art === 'month') {
        const steps = LOOP_STEPS.map(s => h('li', null,
          h('span', { class: 'pl-step-icon', 'aria-hidden': 'true' }, ic(s.icon)), h('div', null, h('b', null, s.label), h('small', null, s.detail))));
        visual.append(h('ol', { class: 'pl-loop', 'aria-label': '一月的操作顺序' }, ...steps),
          h('div', { class: 'pl-input' }, ic('map'), inputLine(document.documentElement.dataset.input === 'touch')));
      } else if (act.art === 'factions') {
        visual.append(h('ul', { class: 'pl-factions', 'aria-label': '五家可选势力' }, ...PICK.map(f => h('li', null,
          h('i', { style: { backgroundColor: map.view.state?.factions[f.id]?.color } }), f.name))));
      } else {
        visual.append(h('ol', { class: 'pl-path', 'aria-label': '统一天下的路线' },
          h('li', null, ic('city'), '发展城池'), h('li', null, ic('war'), '攻城略地'), h('li', null, ic('goal'), '统一天下')));
      }
      if (liveMap) {
        map.view.overview = atlas;
        if (wasAtlas !== atlas) map.resize();
        if (atlas) map.focus('wuchang');
      }
      if (!reduced) {
        gsap.killTweensOf([copy, visual]);
        gsap.fromTo([copy, visual], { opacity: 0.35 }, { opacity: 1, duration: 0.32, ease: 'power2.out', clearProps: 'opacity' });
      }
    };
    const advance = () => {
      if (done) return;
      click();
      if (i === PROLOGUE.length - 1) finish('seen');
      else { i++; paint(); }
    };
    const goBack = () => {
      if (i === 0 || done) return;
      click();
      i--;
      paint();
    };
    const finish = (kind: 'seen' | 'skipped') => {
      if (done) return;
      done = true;
      if (kind === 'skipped') click();
      if (!replay) markPrologue(kind);
      const gone = () => {
        window.removeEventListener('keydown', onKey, true);
        el.remove();
        undo();
        if (liveMap) {
          map.view.overview = false;
          map.resize();
          Object.assign(map.cam, restoreCamera);
          map.clamp();
        }
        resolve();
      };
      if (reduced) gone(); else gsap.to(el, { opacity: 0, duration: 0.2, onComplete: gone });
    };
    const onKey = (e: KeyboardEvent) => {
      if (el.inert) return;
      if (e.key === 'Tab') {
        const buttons = [skip, ...(back.hidden ? [] : [back]), next];
        const at = buttons.findIndex(b => b === document.activeElement);
        const nextIndex = at < 0 ? 0 : (at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
        e.preventDefault();
        buttons[nextIndex].focus();
      } else if (e.key === 'Escape' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') finish('skipped');
        else if (e.key === 'ArrowLeft') goBack();
        else if (i < PROLOGUE.length - 1) advance();
      }
    };
    $('#app').append(el);
    const undo = isolate([...$('#app').children], [el, ...['#modal', '#toast', '#rotate', '#tooltip'].map(q => $(q)).filter(Boolean)]);
    window.addEventListener('keydown', onKey, true);
    if (liveMap) clearInterval(app.titleTimer);
    paint();
    next.focus({ preventScroll: true });
  });
}
