/* 标题、择一方、开局过场 */
import { h, $, clear, wan } from '../dom';
import gsap from 'gsap';
import { click, isMuted, setMuted, setScene, introSfx, hoverPluck } from '../audio';
import { eraYear, monthName, lunarOf } from '../../core/calendar';
import { POLITIES } from '../../data/factions';
import { nodeName, citiesOf } from '../../core/state';
import { loadFrom } from '../../core/save';
import { yangzhouSiegeState } from '../../data/presets';
import { createGame } from '../../data/scenario1644';
import { polityOf } from '../../core/regime';
import { portrait, loadArt } from '../lazy';

/** 头像用懒加载的画师模块：标题页不把它压进首屏包。模块就绪后回填 src。 */
function faceImg(c: Parameters<typeof portrait>[0], color: string, polity: string, cls: string): HTMLElement {
  const img = h('img', { class: cls, src: portrait(c, color, polity), alt: c.name }) as HTMLImageElement;
  if (!img.src || img.src.startsWith('data:image/gif')) void loadArt().then(() => { img.src = portrait(c, color, polity); });
  return img;
}
import type { App } from '../app';
import { PICK, ic } from '../common';
import { onUpdateReady, applyUpdate } from '../pwa';
import { movedTo } from '../version';
import { loadBar, assetsReady, saveNote, bootReleased } from './loading';
import { prologueSeen, hasAnySave } from '../onboard';
import { showFsButton, isFullscreen } from '../fullscreen';
import { oldRun, keepOldRunSettled } from '../flow/newGame';
import { isolate } from '../layout/isolate';
import { isReduced } from '../motion';

let offUpdate: (() => void) | null = null;
/** 选势力页打开时背景（标题页等）设为 inert；关掉时还原（2026-12-04 独立审查问题 3） */
let unPick: (() => void) | null = null;
/** 前景层之外、仍须可交互的元素：弹窗（开新局的旧局卡）、提示、旋转遮罩 */
export const KEEP_LIVE = ['#modal', '#toast', '#rotate', '#tooltip'];

/** 关掉选势力页并撤掉它设的背景隔离与捕获监听。
 *  从「整理存档 → 读取」直接进对局时也要走这里，否则整屏 inert、点不动（2026-12-06 代码审查 2.2）。 */
export function closePick(): void {
  unPick?.(); unPick = null;
  document.querySelector('#pick')?.remove();
}

export const titleScreen = {
  showTitle(this: App) {
    const t = $('#title');
    t.classList.remove('gone');
    clear(t);
    unPick?.(); unPick = null;
    $('#pick')?.remove(); $('#intro')?.remove();
    this.s = null;
    this.runId++; this.resolving = false;
    gsap.killTweensOf('#title'); t.style.opacity = '';
    this.endTarget();
    this.map.view.state = createGame('hongguang', 1);
    this.map.view.selected = null; this.map.view.highlight = null; this.map.view.beacon = null;
    this.map.focus('wuchang', 1.1);
    for (const id of ['#panel', '#report', '#hint', '#legend', '#menu', '#armybar', '#ring']) $(id)?.classList.add('hidden');
    clear($('#orders'));
    clear($('#topbar')).className = '';
    setScene('title');
    // 背景地图缓缓巡游
    const tour = ['nanjing', 'yangzhou', 'beijing', 'xian', 'chengdu', 'wuchang', 'fuzhou', 'guangzhou', 'kunming'];
    let ti = 0;
    clearInterval(this.titleTimer);
    this.map.flyTo(tour[0], 1.5);
    // 简化演出时不巡游（镜头不动），只停在南京
    if (!isReduced()) this.titleTimer = window.setInterval(() => { if (this.s) { clearInterval(this.titleTimer); return; } ti = (ti + 1) % tour.length; this.map.flyTo(tour[ti], 1.3 + (ti % 3) * 0.25); }, 4200);
    const auto = loadFrom(this.kv, 'auto');
    const sample = loadFrom(this.kv, 'sample');
    // 样稿入口只供开发与自动测试：网址带 ?sample 才出现
    const dev = new URLSearchParams(location.search).has('sample');
    const moved = movedTo();
    const embers = h('div', { class: 'embers' });
    for (let k = 0; k < 28; k++) embers.append(h('i', { style: { left: (Math.random() * 100) + '%', animationDelay: (Math.random() * 8) + 's', animationDuration: (6 + Math.random() * 6) + 's', transform: `scale(${0.5 + Math.random()})` } }));
    // 已加载过（如从对局返回标题）就直接可点，不闪灰；第一屏已超时放行过也不再重等一轮（2026-12-06 代码审查 2.4）
    const ready = assetsReady(this.map) || bootReleased();
    const round = (id: string, icon: string, tip: string, onclick: () => void) => h('button', { class: 'tbtn', id, 'data-tip': tip, 'aria-label': tip, onclick: () => { click(); onclick(); } }, ic(icon));
    t.append(embers, h('div', { class: 'title-in' },
      h('div', { class: 'logo' }, h('div', { class: 't' }, h('span', { class: 'ch' }, '南'), h('span', { class: 'ch red' }, '明')), h('div', { class: 'seal' }, '甲申以后'), h('div', { class: 'years' }, '一六四四 — 一六六二')),
      h('div', { class: 'title-actions' },
        h('button', { class: 'big-start', id: 'btn-new', disabled: !ready, ...(ready ? {} : { 'aria-busy': 'true' }), onclick: () => { click(); this.startNew(); } }, h('span', { class: 'glow' }), h('b', null, '开 始')),
        auto ? h('button', { class: 'cont', id: 'btn-continue', disabled: !ready, ...(ready ? {} : { 'aria-busy': 'true' }), onclick: () => { click(); this.start(auto.state, false); } }, ic('play'), h('div', null, h('b', null, '继续'), h('small', null, auto.label))) : null,
        sample && dev ? h('button', { class: 'linkish', id: 'btn-continue-sample', onclick: () => { click(); this.start(sample.state, false); } }, `继续样稿 · ${sample.label}`) : null,
        h('div', { class: 'title-icons' },
          round('btn-load', 'load', '读档', () => this.openSaves(true)),
          round('btn-about', 'help', '玩法', () => this.openAbout()),
          round('btn-import', 'transfer', '导入存档', () => this.pickImport()),
          round('btn-settings-t', 'admin', '设置', () => this.openSettings()),
          round('btn-sound-t', isMuted() ? 'mute' : 'sound', '声音', () => { setMuted(!isMuted()); this.showTitle(); }),
          // 网页全屏（2026-12-06 玩家提议）：支持的浏览器才露；iPhone Safari 走“添加到主屏幕”
          showFsButton() ? h('button', { class: 'tbtn', id: 'btn-full-t', 'data-tip': '全屏', 'aria-label': '全屏', onclick: () => { click(); void this.toggleFull().then(() => {
            const b = $('#btn-full-t'); if (!b) return;
            const on = isFullscreen(), label = on ? '退出全屏' : '全屏';
            clear(b).append(ic(on ? 'shrink' : 'expand')); b.setAttribute('aria-label', label); b.dataset.tip = label;
          }); } }, ic('expand')) : null),
        // 正常流程里资源已在第一屏等完，这里不再放加载卡（2026-12-06 主创要求）。
        // 只有异常路径（资源尚未到齐就画了标题页）才兜底显示进度并置灰按钮。
        ready ? null : loadBar(this.map, () => {
          for (const id of ['btn-new', 'btn-continue', 'btn-continue-sample']) {
            const b = document.getElementById(id) as HTMLButtonElement | null;
            if (b) { b.disabled = false; b.removeAttribute('aria-busy'); }
          }
        }, auto ? [saveNote(auto.label)] : [])),
      moved ? h('div', { class: 'moved hud', id: 'moved' }, ic('map'), h('div', { class: 'err-t' }, h('b', null, '本站已迁往新网址'), h('a', { href: moved, id: 'moved-link', target: '_blank', rel: 'noopener' }, moved)),
        h('button', { class: 'mini', id: 'moved-export', onclick: () => { click(); this.exportAllSaves(); } }, ic('transfer'), '一键导出存档'),
        h('small', null, '到新站标题页点“导入存档”即可接着玩')) : null,
      h('div', { class: 'credit' }, '一尾小石斑 作', dev ? ' · ' : null, dev ? h('button', { class: 'linkish', id: 'btn-sample', onclick: () => this.start(yangzhouSiegeState(), false, 'yangzhou') }, '地图样稿：扬州被围') : null),
    ));
    // 新版本已在后台下好：只在标题页提示，刷新即换，不在对局中途强制刷新（C3-4）
    offUpdate?.();
    offUpdate = onUpdateReady(() => {
      if ($('#update-ready') || !t.querySelector('.title-in')) return;
      t.append(h('div', { class: 'update-ready hud', id: 'update-ready', role: 'status' }, ic('star'), h('b', null, '有新版本'),
        h('button', { class: 'mini', id: 'update-apply', onclick: () => { click(); applyUpdate(); } }, ic('next'), '刷新即可')));
    });
    // 第一屏已经等过加载（首次打开约 3 秒），别再让人看一遍长入场：只淡入。
    // 再次打开（资源已缓存，第一屏一闪而过）仍走完整入场。
    if (isReduced() || performance.now() > 1500) { gsap.from('#title .title-in', { opacity: 0, duration: 0.25 }); return; }
    const tl = gsap.timeline({ defaults: { clearProps: 'transform,filter' } });
    // 入场收紧到约 1.4 秒（2026-12-06）：原来 2.5 秒里「开始」一直在缩放，玩家看着按钮却点不稳
    tl.from('#title .ch', { opacity: 0, y: 30, scale: 1.3, filter: 'blur(10px)', duration: 0.5, stagger: 0.12, ease: 'power3.out' })
      .from('#title .seal', { opacity: 0, scale: 2, rotate: -20, duration: 0.3, ease: 'back.out(2.5)' }, '-=0.15')
      .from('#title .years', { opacity: 0, y: 8, duration: 0.3 }, '-=0.1')
      .from('#title .big-start', { opacity: 0, scale: 0.75, duration: 0.35, ease: 'back.out(1.8)' }, '-=0.15')
      .from('#title .cont, #title .tbtn, #title .credit', { opacity: 0, y: 10, duration: 0.25, stagger: 0.04 }, '-=0.2');
  },

  /** 开始：首次玩家先看三段入幕（方案第六节），老玩家、有存档的人直接择一方。序章按需加载，不进首屏包 */
  startNew(this: App) {
    if ($('#prologue') || $('#pick')) return;   // 连点两下不叠两层
    if (prologueSeen(hasAnySave(this.kv))) { this.showPick(); return; }
    void import('./prologue').then(m => m.showPrologue(this)).then(
      () => { if (!this.s && !$('#pick') && !$('#title').classList.contains('gone')) this.showPick(); },
      () => this.showPick());   // 序章模块取不到（断网更新等）也不挡开局
  },

  /* ================= 择一方 ================= */
  showPick(this: App) {
    const st = createGame('hongguang', 1);
    this.map.view.state = st;
    clearInterval(this.titleTimer);
    setScene('pick');
    gsap.to('#title .title-in', { opacity: 0, y: -20, duration: 0.3 });
    let chosen = '';
    const goLabel = h('span', { class: 'lbl' }, '开 局');
    const go = h('button', { class: 'pick-go', id: 'pick-go', disabled: true, onclick: () => { if (chosen) begin(chosen); } }, ic('next'), goLabel) as HTMLButtonElement;
    const launch = (id: string) => { unPick?.(); unPick = null; el.remove(); $('#title').classList.add('gone'); this.start(createGame(id, Date.now() % 100000), true); };
    // 已有正篇自动档：先问保留、覆盖还是取消（2026-12-04 独立审查问题 2）；没有旧档一步直达
    const begin = (id: string) => {
      click();
      const old = oldRun(this.kv);
      if (!old) { launch(id); return; }
      const keep = old.free;
      this.modal('save', '已有一局在进行', '开新局会换掉自动存档', [
        h('div', { class: 'oldrun', id: 'oldrun' },
          h('div', { class: 'or-seal', style: { background: old.color } }, old.short),
          h('div', { class: 'or-t' }, h('b', { id: 'oldrun-name' }, old.faction), h('span', { id: 'oldrun-date' }, old.date)),
          h('div', { class: 'or-n' }, h('b', null, String(old.months)), h('small', null, '月'))),
        h('div', { class: 'save-note' + (keep ? ' ok' : ' warn') }, ic(keep ? 'save' : 'info'), keep ? `保留：旧局移入存档 ${keep}，新局用自动存档` : '三个存档栏已满：先在读档里腾出一栏，才能保留')],
      [{ label: keep ? `保留旧局，新局另存` : '存档栏已满', icon: 'save', primary: !!keep, id: 'newgame-keep', disabled: !keep, onclick: () => {
          if (!keep) return false;
          const button = $('#newgame-keep') as HTMLButtonElement | null;
          if (button?.disabled) return false;
          if (button) button.disabled = true;
          void keepOldRunSettled(this.kv, keep).then(good => {
            if (!good) { if (button) button.disabled = false; this.saveFailed(`存档 ${keep}`); return; }
            this.closeModal();
            this.toast(`旧局已存入存档 ${keep}`, 'save');
            launch(id);
            if (!this.kv.volatile) void import('../persist').then(m => m.requestPersist(this.kv)).catch(() => {});
          });
          return false;
        } },
        ...(!keep ? [{ label: '整理存档', icon: 'load', id: 'newgame-manage', onclick: () => { this.openSaves(true); return false; } }] : []),
        { label: '覆盖', icon: 'close', id: 'newgame-over', onclick: () => { setTimeout(() => launch(id), 0); } },
        { label: '取消', icon: 'exit', id: 'newgame-cancel', onclick: () => {} }]);
    };
    const cards = h('div', { class: 'pick-cards' });
    for (const info of PICK) {
      const f = st.factions[info.id];
      const pol = POLITIES[f.polity];
      const leader = st.chars[f.leader];
      const n = citiesOf(st, info.id).length;
      const troops = citiesOf(st, info.id).reduce((m, c) => m + c.garrison, 0) + Object.values(st.armies).filter(a => a.faction === info.id).reduce((m, a) => m + a.troops, 0);
      // 择一方卡片：素净的墨底金边，不按势力上色（2026-11-26 玩家要求复原）
      const card = h('button', { class: 'pcard', id: 'pick-' + info.id,
        onclick: () => { click(); chosen = info.id; cards.querySelectorAll('.pcard').forEach(c => c.classList.toggle('on', c === card)); go.disabled = false; goLabel.textContent = `以${f.short}开局`; },
        // 双击即开局只给鼠标：触屏轮播里连点两张卡会落在同一处，被浏览器当成双击（规格 E2-10）
        ondblclick: () => { if (document.documentElement.dataset.input !== 'touch') begin(info.id); },
        onmouseenter: () => { hoverPluck(PICK.indexOf(info)); this.map.view.highlight = info.id; this.map.flyTo(f.capital, info.z); } },
      h('div', { class: 'pseal' }, h('i', null, pol.mark || f.short)),
      // 主创底线：出现人物处必须有头像卡，不能只有名字（2026-12-05 审查）
      h('div', { class: 'pname' }, info.name),
      h('div', { class: 'plead' }, leader ? faceImg(leader, f.color, f.polity, 'pface') : null, `${leader?.name ?? ''} · ${nodeName(f.capital)}`),
      h('div', { class: 'pstars', 'aria-label': `难度 ${info.stars}/5，星越多越难` }, ...Array.from({ length: 5 }, (_, i) => h('i', { class: i < info.stars ? 'on' : '' }))),
      h('div', { class: 'pline' }, info.line),
      h('div', { class: 'pstat' }, h('span', null, ic('city'), `${n} 城`), h('span', null, ic('troops'), wan(troops))));
      cards.append(card);
    }
    const el = h('div', { id: 'pick' },
      h('div', { class: 'pick-h' }, h('h1', null, '择 一 方'), h('small', null, '甲申年五月 · 星越多越难，初次可先选低难度 · 星级由电脑代玩测得，仅供参考')),
      cards,
      h('div', { class: 'pick-f' }, h('button', { class: 'pick-back', id: 'pick-back', onclick: () => { el.remove(); this.map.view.highlight = null; this.showTitle(); requestAnimationFrame(() => ($('#btn-new') as HTMLElement | null)?.focus({ preventScroll: true })); } }, ic('exit'), '返回'), go));
    const app = $('#app');
    app.append(el);
    // 背景标题页不可交互，焦点落在第一张卡；Tab 在本页内轮转（2026-12-04 独立审查问题 3）
    unPick?.();
    const undo = isolate([...app.children], [el, ...KEEP_LIVE.map(q => $(q)).filter(Boolean)] as Element[]);
    // WebKit 默认不把 Tab 当作按钮导航，首卡之后会把焦点丢到 body；在捕获阶段逐键显式循环，
    // 不能只靠容器里的边界监听。旧局弹窗、旋转遮罩打开时交给各层自己的焦点处理。
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || document.documentElement.dataset.rotate || !$('#modal').classList.contains('hidden')) return;
      const f = [...el.querySelectorAll<HTMLElement>('button:not([disabled])')];
      if (!f.length) return;
      e.preventDefault();
      const i = f.indexOf(document.activeElement as HTMLElement);
      const next = i < 0 ? (e.shiftKey ? f.length - 1 : 0) : (i + (e.shiftKey ? -1 : 1) + f.length) % f.length;
      f[next]?.focus();
    };
    window.addEventListener('keydown', onKey, true);
    unPick = () => { window.removeEventListener('keydown', onKey, true); undo(); };
    requestAnimationFrame(() => (cards.firstElementChild as HTMLElement | null)?.focus({ preventScroll: true }));
    gsap.from('#pick .pick-h', { opacity: 0, y: -20, duration: 0.4 });
    gsap.from('#pick .pcard', { opacity: 0, y: 60, rotateX: -35, duration: 0.55, stagger: 0.08, ease: 'back.out(1.5)', delay: 0.1, clearProps: 'transform,opacity' });
    gsap.from('#pick .pick-f', { opacity: 0, y: 20, duration: 0.4, delay: 0.5 });
  },

  /** 开局过场：年月、势力印、一句处境 */
  playIntro(this: App): Promise<void> {
    return new Promise(resolve => {
      const s = this.s!;
      const me = s.factions[s.player];
      const pol = polityOf(s, me.polity);
      const info = PICK.find(p => p.id === s.player);
      const el = h('div', { id: 'intro', role: 'dialog', 'aria-modal': 'true', 'aria-label': `${me.name} 开局处境` },
        h('div', { class: 'bar top' }), h('div', { class: 'bar bot' }),
        h('div', { class: 'intro-in' },
          h('div', { class: 'i-date' }, `${eraYear(pol, s.turn)}${monthName(lunarOf(s.turn))}`),
          h('div', { class: 'i-seal', style: { background: me.color } }, pol.mark || me.short),
          h('div', { class: 'i-name' }, s.chars[me.leader] ? faceImg(s.chars[me.leader], me.color, me.polity, 'i-face') : null, me.name),
          h('div', { class: 'i-line' }, info?.situation ?? ''),
          h('div', { class: 'i-goal' }, ic('goal'), info?.goal ?? '统一天下'),
          me.overlord && s.factions[me.overlord] ? h('div', { class: 'i-line', id: 'intro-vassal' }, `开局奉${s.factions[me.overlord].name}号令：天下只归一家，须先自立，方能一统`) : null,
          h('div', { class: 'i-go' }, h('button', { class: 'intro-go', id: 'intro-go', type: 'button', onclick: () => end() }, ic('next'), '进入地图')),
          h('div', { class: 'i-skip' }, '点击任意处继续')));
      // 2026-12-06 方案第七节：不再 5.2 秒自动结束，阅读速度由玩家定；按钮、点任意处、Enter／Space 都能继续
      let done = false;
      const end = () => {
        if (done) return;
        done = true;
        window.removeEventListener('keydown', onKey, true);
        undo();
        click();
        const gone = () => { el.remove(); resolve(); };
        if (isReduced()) gone(); else gsap.to(el, { opacity: 0, duration: 0.5, onComplete: gone });
        this.map.flyTo(me.capital, 2.1);
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Tab') { e.preventDefault(); ($('#intro-go') as HTMLElement | null)?.focus(); return; }
        if (e.key === 'Escape' || ((e.key === 'Enter' || e.key === ' ') && !(e.target as HTMLElement | null)?.closest?.('button'))) { e.preventDefault(); end(); }
      };
      el.onclick = end;
      $('#app').append(el);
      const undo = isolate([...$('#app').children], [el, ...KEEP_LIVE.map(q => $(q)).filter(Boolean)] as Element[]);
      window.addEventListener('keydown', onKey, true);
      requestAnimationFrame(() => ($('#intro-go') as HTMLElement | null)?.focus({ preventScroll: true }));
      introSfx();
      this.map.focus(me.capital, 0.9);
      if (isReduced()) { gsap.from(el, { opacity: 0, duration: 0.2 }); return; }
      gsap.from('#intro .bar.top', { yPercent: -100, duration: 0.6, ease: 'power3.out' });
      gsap.from('#intro .bar.bot', { yPercent: 100, duration: 0.6, ease: 'power3.out' });
      gsap.from('#intro .i-date', { opacity: 0, letterSpacing: '1em', scale: 1.4, duration: 1.1, ease: 'power3.out', delay: 0.2 });
      gsap.from('#intro .i-seal', { opacity: 0, scale: 3, rotate: -30, duration: 0.5, ease: 'back.out(2)', delay: 0.9 });
      gsap.from('#intro .i-name, #intro .i-line, #intro .i-goal', { opacity: 0, y: 16, duration: 0.5, stagger: 0.25, delay: 1.2 });
      gsap.from('#intro .i-go, #intro .i-skip', { opacity: 0, duration: 0.6, delay: 1.6 });
    });
  },

  confirmTitle(this: App) {
    this.modal('exit', '回到标题', '进度每月自动存档', [], [this.cancelBtn(), { label: '回到标题', icon: 'exit', primary: true, id: 'title-ok', onclick: () => this.showTitle() }]);
  },
};
