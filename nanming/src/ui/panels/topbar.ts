/* 顶栏：日期、钱粮计数、图层切换、菜单 */
import { h, $, clear, wan } from '../dom';
import gsap from 'gsap';
import { click } from '../audio';
import { dateLabel, eraYear, monthName, lunarOf } from '../../core/calendar';
import { isReduced } from '../motion';
import { nodeName } from '../../core/state';
import { transitOf } from '../../core/transit';
import { storeOf } from '../../core/economy';
import { orderBudget, ordersUsed } from '../../core/orders';
import { polityOf } from '../../core/regime';
import { LENSES, TONE_COLOR, TONE_NAME, TIER_COLOR, TIER_NAME, type LensId, type Tone, type StoreTier } from '../../render/lens';
import type { App } from '../app';
import { ic, shade } from '../common';
import { unificationProgress } from '../lazy';
import { cmdAttr } from '../input/commands';
import { isPhone } from '../layout/tier';
import { showFsButton, isFullscreen, fsSupported } from '../fullscreen';

export const topbar = {
  renderTop(this: App) {
    const s = this.s!;
    const top = clear($('#topbar'));
    top.className = 'hud';
    const me = s.factions[s.player];
    const pol = polityOf(s, me.polity);
    const cap = s.cities[me.capital];
    const own = Object.values(s.cities).filter(c => c.controller === s.player);
    const troops = own.reduce((n, c) => n + c.garrison, 0) + Object.values(s.armies).filter(a => a.faction === s.player).reduce((n, a) => n + a.troops, 0);
    const lm = lunarOf(s.turn);
    const pips = h('div', { class: 'pips' });
    if (s.scenario === 'trial' && s.turnLimit) for (let i = 0; i < s.turnLimit; i++) pips.append(h('i', { class: i < s.turn ? 'on' : i === s.turn ? 'now' : '' }));
    // 完整剧本不显示进度条：不一上来就告诉玩家最多能玩多久，只显示当下的年月
    const unread = s.reports.filter(r => r.turn === s.turn - 1 && r.urgent && (!r.faction || r.faction === s.player)).length;
    const ib = (id: string, icon: string, tip: string, onclick: () => void, extra?: { on?: boolean; badge?: number; attrs?: Record<string, string> }) =>
      h('button', { class: 'ibtn' + (extra?.on ? ' on' : ''), id, 'data-tip': tip, 'aria-label': tip, ...extra?.attrs, onclick: () => { click(); onclick(); } }, ic(icon), extra?.badge ? h('span', { class: 'badge' }, String(extra.badge)) : null);
    const pill = (icon: string, val: string, label: string, tip: string, raw?: number) => {
      const fmt = (v: number) => (icon === 'city' ? String(Math.round(v)) : wan(v));
      const key = 'pill:' + icon;
      const prev = this.lastPills[key];
      // 月末结算时先按住旧数，等翻月与号令回报演完再滚到新数（见 endTurn）
      if (this.holdPills && prev !== undefined) return h('div', { class: 'pill pill-' + icon, 'data-tip': tip }, ic(icon), h('b', null, fmt(prev)), h('small', null, label));
      const b = h('b', null, val);
      const el = h('div', { class: 'pill pill-' + icon, 'data-tip': tip }, ic(icon), b, h('small', null, label));
      if (raw !== undefined && prev !== undefined && Math.round(prev) !== Math.round(raw)) {
        const o = { v: prev }, up = raw > prev;
        gsap.to(o, { v: raw, duration: isReduced() ? 0.01 : 1.2, ease: 'power2.out', onUpdate: () => { b.textContent = fmt(o.v); }, onComplete: () => { b.textContent = val; } });
        gsap.fromTo(b, { color: up ? '#9fe08f' : '#ff9a8a', scale: 1.3 }, { color: '#f3e6c8', scale: 1, duration: 1.4 });
        const d = raw - prev;
        const tag = h('span', { class: 'pill-d ' + (up ? 'up' : 'down') }, (up ? '+' : '−') + fmt(Math.abs(d)));
        el.append(tag);
        // 增减牌往「下」飘（2026-12-06 主创反馈）：顶栏贴着屏幕上沿，原来往上飘到 y=-24，
        // 平板与桌面都被屏幕切掉一半，看不全。下方是地图，空得下。
        gsap.fromTo(tag, { y: -8, opacity: 0 }, { y: 6, opacity: 1, duration: 0.4, ease: 'back.out(2)' });
        gsap.to(tag, { opacity: 0, y: 16, delay: isReduced() ? 1 : 2.4, duration: 0.6, onComplete: () => tag.remove() });
      }
      if (raw !== undefined) this.lastPills[key] = raw;
      return el;
    };
    const store = storeOf(s, s.player);
    const spendAll = (f: 'grain' | 'silver') => own.reduce((n, c) => n + this.pendingSpend(c.id, f), 0);
    top.append(
      h('div', { class: 'emblem', 'data-tip': me.name, style: { background: `radial-gradient(circle at 35% 30%, ${shade(me.color, 0.25)}, ${shade(me.color, -0.45)})` } }, pol.mark || me.short),
      h('div', { class: 'datebox' },
        h('div', null, h('div', { class: 'era', id: 'date-label', title: dateLabel(pol, s.turn) }, `${eraYear(pol, s.turn)}${monthName(lm)}`), h('div', { class: 'yr' }, `${me.short} · 公元 ${lm.year}`), pips)),
      // 手机：顶栏只露银、粮、兵三项，点按资源区展开完整资源条（规格 E2-1）
      h('div', { class: 'res', onclick: () => { if (isPhone()) { this.resOpen = !this.resOpen; this.renderTop(); } } },
        pill('silver', wan(store.silver - spendAll('silver')), '两', `${me.short}府库：所辖 ${store.cities} 城存银之和（各城钱粮分存，调拨须走粮道）· ${nodeName(me.capital)}存 ${wan(cap?.silver ?? 0)}`, store.silver - spendAll('silver')),
        pill('grain', wan(store.grain - spendAll('grain')), '石', `${me.short}仓粮：所辖 ${store.cities} 城存粮之和 · ${nodeName(me.capital)}存 ${wan(cap?.grain ?? 0)}`, store.grain - spendAll('grain')),
        pill('city', String(own.length), '城', `直辖城池 · ${this.unityLine()}`, own.length),
        (() => { const b = orderBudget(s, s.player), used = ordersUsed(this.orders); const el = h('div', { class: 'pill orders-pill' + (used >= b.total ? ' full' : ''), id: 'pill-orders', 'data-tip': `本月政令 ${used} / ${b.total} 道（${b.factors.join('，')}）。调动军队不占政令；方针定下后逐月照行，不必每月重下。` }, ic('policy'), h('b', null, `${b.total - used}`), h('small', null, `/${b.total} 令`)); return el; })(),
        pill('troops', wan(troops), '兵', '直辖兵力', troops),
      ),
      h('div', { class: 'spacer' }),
      this.lensEl,
      ib('btn-report', 'report', '军情（R）', () => this.toggleReport(), { badge: unread, attrs: cmdAttr('report') }),
      ib('btn-transit', 'hourglass', '在途：运送、出使、行军', () => this.openTransit(), { badge: transitOf(s).length }),
      ib('btn-diplomacy', 'envoy', '外交：结盟 · 借道 · 互市 · 离间', () => this.openDiplomacy()),
      ib('btn-factions', 'factions', '天下', () => this.openFactions()),
      ib('btn-chars', 'chars', '人物', () => this.openChars()),
      showFsButton() ? ib(isFullscreen() ? 'btn-full-off' : 'btn-full', isFullscreen() ? 'shrink' : 'expand', isFullscreen() ? '退出全屏' : '全屏（收起浏览器外壳）', () => { void this.toggleFull(); }) : '',
      ib('btn-menu', 'menu', '菜单', () => this.toggleMenu(), { on: !$('#menu').classList.contains('hidden') }),
      // 手机：本月命令收进“结束本月”左边一枚独立的角标钮，点按展开命令列表，可在列表中撤销（规格 E2-6）；
      // 不再叠在“结束本月”右上角，免得点按钮右缘打开的是列表（2026-12-04 独立审查）
      this.orders.length ? h('button', { class: 'ph-only', id: 'ph-orders', type: 'button', 'aria-label': `本月命令 ${this.orders.length} 道`, 'aria-expanded': String($('#orders').classList.contains('open')),
        onclick: () => { click(); $('#orders').classList.toggle('open'); this.renderTop(); } }, ic('policy'), h('span', { class: 'badge' }, String(this.orders.length))) : '',
      h('button', { class: 'endturn' + (this.orders.length && !this.resolving ? ' ready' : '') + (this.hintStep === 2 ? ' beckon' : ''), id: 'btn-next', disabled: this.resolving || !!s.ended, onclick: () => void this.endTurn() },
        ic(this.resolving ? 'hourglass' : 'next'), h('span', null, s.ended ? '本局结束' : this.resolving ? '行动中' : '结束本月'),
        this.orders.length ? h('span', { class: 'badge' }, String(this.orders.length)) : null),
    );
    if (this.resOpen && isPhone()) top.classList.add('res-open');
    if (!this.orders.length) $('#orders').classList.remove('open');
  },

  /** 菜单：存档、图例、战斗方式、声音、玩法、回到标题 */
  toggleMenu(this: App, force?: boolean) {
    const el = $('#menu');
    let show = force ?? el.classList.contains('hidden');
    if (show && this.forcedModal) show = false;   // 史事决断未答时，不许另开菜单把它盖掉
    el.classList.toggle('hidden', !show);
    if (show) {
      const row = (id: string, icon: string, label: string, sub: string, onclick: () => void) => h('button', { class: 'mrow', id, onclick: () => { click(); onclick(); } }, ic(icon), h('div', null, h('b', null, label), h('small', null, sub)));
      // 窄平板顶栏放不下的三枚按钮收进菜单（规格 D1，只在平板窄屏显示）
      const tab = (r: HTMLElement) => { r.classList.add('tab-only'); return r; };
      const ph = (r: HTMLElement) => { r.classList.add('ph-only'); return r; };
      clear(el).append(
        // 手机：菜单是全屏页面，顶上一行返回；外交也收进菜单（规格 E2-1、E2-14）
        ph(row('m-close', 'close', '返回', '回到地图', () => this.toggleMenu(false))),
        ph(row('m-diplomacy', 'envoy', '外交', '结盟 · 借道 · 互市', () => { this.toggleMenu(false); this.openDiplomacy(); })),
        tab(row('m-transit', 'hourglass', '在途', '运送 · 出使 · 行军', () => { this.toggleMenu(false); this.openTransit(); })),
        tab(row('m-factions', 'factions', '天下', '诸家势力', () => { this.toggleMenu(false); this.openFactions(); })),
        tab(row('m-chars', 'chars', '人物', '文武 · 俘虏', () => { this.toggleMenu(false); this.openChars(); })),
        row('btn-save', 'save', '存档 · 读档', this.resolving ? '本月结算中，稍后再来' : '三个栏位，可导出文件', () => { this.toggleMenu(false); if (this.resolving) { this.toast('本月结算中，结算完再存读档', 'hourglass', 'alert'); return; } this.openSaves(false); }),
        row('btn-legend', 'map', '图例', '色块、旗记、线路的意思', () => { this.toggleMenu(false); this.toggleLegend(); }),
        row('btn-full-m', isFullscreen() ? 'shrink' : 'expand', isFullscreen() ? '退出全屏' : '全屏', fsSupported() ? '收起浏览器地址栏与标签栏' : '此浏览器不支持，改用“添加到主屏幕”', () => { this.toggleMenu(false); void this.toggleFull(); }),
        row('btn-settings', 'admin', '设置', '画质 · 字号 · 战斗 · 演出 · 声音', () => { this.toggleMenu(false); this.openSettings(); }),
        row('btn-help', 'help', '玩法', '一分钟上手', () => { this.toggleMenu(false); this.openAbout(); }),
        row('btn-info-m', 'info', '关于', '版本号 · 错误记录', () => { this.toggleMenu(false); this.openInfo(); }),
        row('btn-title', 'exit', '回到标题', this.resolving ? '本月结算中，稍后再来' : '进度每月自动存档', () => { this.toggleMenu(false); if (this.resolving) { this.toast('本月结算中，结算完再回标题', 'hourglass', 'alert'); return; } this.confirmTitle(); }),
      );
      gsap.fromTo(el, { opacity: 0, y: -8, scale: 0.96 }, { opacity: 1, y: 0, scale: 1, duration: 0.2, ease: 'power2.out' });
      gsap.from('#menu .mrow', { opacity: 0, x: 12, duration: 0.2, stagger: 0.03 });
    }
    if (this.s) this.renderTop();
  },

  /** 家底计数：大徽章、大数字、每月进出 */
  resCounter(this: App, icon: string, k: string, v: string, d: number, dl: string, opts: { id?: string; raw?: number; key?: string; open?: () => void; on?: boolean }): HTMLElement {
    const el = this.tile(icon, k, v, { id: opts.id, raw: opts.raw, key: opts.key });
    const num = el.querySelector('.num')!;
    return h(opts.open ? 'button' : 'div', { class: 'rc' + (opts.open ? ' open' : '') + (opts.on ? ' on' : ''), onclick: opts.open ? () => { click(); opts.open!(); } : undefined, 'data-tip': opts.open ? '点开看本月逐项预估' : undefined },
      h('span', { class: 'rc-medal' }, ic(icon)),
      h('div', { class: 'rc-v', id: opts.id }, num),
      h('small', { class: 'rc-k' }, k),
      d ? h('span', { class: 'rc-d ' + (d > 0 ? 'up' : 'down') }, `${d > 0 ? '▲' : '▼'}${wan(Math.abs(d))}`, h('i', null, dl)) : h('span', { class: 'rc-d flat' }, '—'));
  },

  setLens(this: App, id: LensId, announce = true) {
    if (id === this.lens && this.map.view.lens === id) return;
    this.lens = id; this.map.view.lens = id;
    try { localStorage.setItem('nanming:lens', id); } catch { /* 偏好只在本次有效 */ }
    this.renderLens();
    if (announce) click();   // 按钮高亮与图例横签本身就是回馈，不再另弹提示
  },

  renderLens(this: App) {
    const el = clear(this.lensEl);
    el.classList.toggle('hidden', !this.s);
    this.map.view.lens = this.lens;
    const legend = this.lens === 'war'
      ? (['self', 'ally', 'war', 'truce', 'neutral'] as Tone[]).map(t => h('span', { class: 'lg-i' }, h('i', { style: { background: TONE_COLOR[t] } }), TONE_NAME[t])).concat([h('span', { class: 'lg-i' }, h('i', { class: 'front' }), '前线')])
      : this.lens === 'econ'
        ? (['ample', 'ok', 'low', 'crit'] as StoreTier[]).map(t => h('span', { class: 'lg-i' }, h('i', { style: { background: TIER_COLOR[t] } }), TIER_NAME[t])).concat([h('span', { class: 'lg-i' }, h('i', { class: 'sup' }), '粮台')])
        : null;
    el.append(h('div', { class: 'lens-row', role: 'radiogroup', 'aria-label': '地图图层' }, ...LENSES.map(l => h('button', {
      class: 'lens-b' + (l.id === this.lens ? ' on' : ''), 'data-lens': l.id, ...cmdAttr('lens', l.id), role: 'radio', 'aria-checked': String(l.id === this.lens), 'data-tip': l.tip, 'aria-label': l.name + '图层',
      onclick: () => this.setLens(l.id),
    }, ic(l.icon), h('span', null, l.name)))));
    if (legend) {
      const lg = h('div', { class: 'lens-lg hud', 'data-lens': this.lens }, h('b', { class: 'lg-t' }, LENSES.find(l => l.id === this.lens)!.name), ...legend);
      el.append(lg);
      // 横签上的小尖角对准选中的按钮
      requestAnimationFrame(() => {
        const b = el.querySelector('.lens-b.on')?.getBoundingClientRect(), r = el.getBoundingClientRect();
        if (b && r.width) lg.style.setProperty('--lg-arrow', `${Math.round(r.right - (b.left + b.width / 2) - 6)}px`);
      });
    }
  },

  /** 统一进度的一句话：阵营进度、剩余对手、本方直辖贡献与是否主导 */
  unityLine(this: App): string {
    const s = this.s!, u = unificationProgress(s);
    if (u.vassalOf) return `本方奉${s.factions[u.vassalOf]?.short ?? ''}号令，须先自立，方能一统 · 本方及所属 ${u.held}/${u.total}`;
    return `本方及所属 ${u.held}/${u.total}${u.rivals.length ? ` · 尚有对手 ${u.rivals.length} 家（盟友亦是对手）` : ''} · 天下只归一家`;
  },
};
