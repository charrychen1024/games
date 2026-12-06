/* 军情面板：月报列表、分类、配图 */
import type { ReportEntry, ReportCat } from '../../core/types';
import { h, $, clear } from '../dom';
import gsap from 'gsap';
import { portrait, scene } from '../lazy';
import { cardArt } from '../cards';
import type { SceneKind, SceneOpts } from '../scene';
import { shortDate } from '../../core/calendar';
import { nodeName, topOf } from '../../core/state';
import type { App } from '../app';
import { CAT_ICON, ic, splitReport } from '../common';
import { isPhone } from '../layout/tier';
import { needsAction } from '../../core/summary';

export const reportPanel = {
  openReport(this: App, turn?: number) {
    const s = this.s!;
    if (turn !== undefined) this.reportTurn = turn;
    const t = this.reportTurn;
    const box = clear($('#report'));
    box.className = 'hud';
    const minTurn = Math.min(...s.reports.map(r => r.turn), s.turn - 1);
    const all = s.reports.filter(r => r.turn === t && (!r.faction || r.faction === s.player));
    // 待处理：本方仍据有之城、本方之军出了急事——要玩家这个月动手的几条（2026-12-04 独立审查）
    const act = (r: ReportEntry) => needsAction(s, r);
    const cats: [string, string][] = [['全部', 'report'], ['待处理', 'hold'], ['急报', 'urgent'], ['军报', 'war'], ['易主', 'capture'], ['内政', 'admin'], ['交涉', 'envoy'], ['史事', 'event'], ['线索', 'clue'], ['人事', 'person']];
    const count = (k: string) => k === '全部' ? all.length : k === '待处理' ? all.filter(act).length : k === '急报' ? all.filter(r => r.urgent || r.cat === '急报').length : all.filter(r => r.cat === k).length;
    if (this.reportTab !== '全部' && !count(this.reportTab)) this.reportTab = '全部';
    box.append(h('div', { class: 'top' },
      h('h2', null, ic('report'), t >= 0 ? `军情 · ${shortDate(t)}` : '军情',
        h('span', { class: 'nav' },
          // 用自绘箭头，不用 ◀ ▶ ✕ 这些字符：Windows 上会落到系统表情字体，成了原生蓝黑三角（2026-12-06 主创反馈）
          h('button', { disabled: t <= minTurn, title: '上月', 'aria-label': '上月', onclick: () => this.openReport(t - 1) }, h('i', { class: 'chev left' })),
          h('button', { disabled: t >= s.turn - 1, title: '下月', 'aria-label': '下月', onclick: () => this.openReport(t + 1) }, h('i', { class: 'chev right' })),
          h('button', { title: '收起', 'aria-label': '收起', onclick: () => box.classList.add('hidden') }, ic('close')))),
      h('div', { class: 'summary' }, ...cats.filter(([k]) => k === '全部' || count(k)).map(([k, icon]) =>
        h('button', { class: 'filt' + (this.reportTab === k ? ' on' : '') + (k === '待处理' ? ' act' : ''), id: k === '待处理' ? 'filt-act' : undefined, onclick: () => { this.reportTab = k; this.openReport(); } }, ic(icon), k, h('b', null, String(count(k))))))));
    const list = h('div', { class: 'entries', id: 'report-entries' });
    const shown = all.filter(r => this.reportTab === '全部' || r.cat === this.reportTab || (this.reportTab === '急报' && r.urgent) || (this.reportTab === '待处理' && act(r)))
      .sort((a, b) => Number(act(b)) - Number(act(a)) || Number(!!b.urgent) - Number(!!a.urgent));
    // 本月头条：最要紧的一条配一幅会动的小画，压在列表之上
    const me = topOf(s, s.player);
    const ours = (r: ReportEntry) => [r.from, r.to].some(f => f === s.player) || (!!r.node && s.cities[r.node]?.controller === s.player);
    // 头条：本方直接相关的急报、易主优先；其次本阵营之事；远方易主排后
    const head = shown.find(r => (r.urgent || r.cat === '易主') && ours(r)) ?? shown.find(r => r.urgent && r.cat !== '易主') ?? shown.find(r => r.cat === '易主' && [r.from, r.to].some(f => f && s.factions[f] && topOf(s, f) === me)) ?? shown.find(r => r.cat === '易主') ?? shown.find(r => this.reportScene(r, 0, false)) ?? shown[0];
    if (head) {
      const sc = this.reportScene(head, t + 11, true);
      if (sc) box.append(h('div', { class: 'rhead', onclick: () => { if (head.node) { this.map.flyTo(head.node, Math.max(this.map.cam.z, 2.2)); this.selectNode(head.node); } } }, scene(sc.kind, sc.opts).el, h('div', { class: 'rhead-cap' }, ic(CAT_ICON[head.cat] ?? 'info'), splitReport(head).hl.slice(0, 34))));
    }
    for (const r of shown) list.append(this.reportCard(r));
    if (t < 0) list.append(h('div', { class: 'card' }, h('div', { class: 'cic c-史事' }, ic('event')), h('div', { class: 'body' }, h('div', { class: 'hl' }, '北京失守的消息传到南京'), h('div', { class: 'meta' }, '结束本月后，这里列出各地变化'))));
    box.append(list);
    gsap.from('#report .card', { opacity: 0, x: -24, duration: 0.3, stagger: 0.035, ease: 'power2.out' });
    gsap.from('#report .cic', { scale: 0.3, duration: 0.4, stagger: 0.035, ease: 'back.out(2)' });
  },

  /* ================= 军情 ================= */
  toggleReport(this: App) { if ($('#report').classList.contains('hidden')) this.openReport(); else $('#report').classList.add('hidden'); },

  /** 一条军情配哪幅小画：易主为城破或开城、交涉为议和、交战围城为交兵攻城；broad 为真时其余类别也配（内政仓廪、人事授印、急报擂鼓、史事按内容） */
  reportScene(this: App, r: ReportEntry, seed: number, broad: boolean): { kind: SceneKind; opts: SceneOpts } | null {
    const s = this.s!;
    const c = r.cat;
    const ctrl = r.node && s.cities[r.node] ? s.cities[r.node].controller : undefined;
    // 陷城才演破门换旗；弃城演移交；围城、守住演“围而未破”
    // 旧式无动作字段的陷城军报按正文判；攻城战（含“攻城不克”）配围城画而非野战画
    const breach = r.act === 'breach' || (!r.act && /陷城|攻破/.test(r.text));
    const sk: SceneKind | null = c === '易主' ? (breach ? 'siege' : 'surrender') : c === '交涉' && r.from && r.to ? 'parley' : (r.act === 'battle' || r.act === 'siege') && r.from && r.to ? (r.act === 'siege' || /攻城战|攻城不克|城下/.test(r.text) ? 'siege' : /水战|水师|江面/.test(r.text) ? 'naval' : 'battle') : null;
    if (sk) return { kind: sk, opts: { a: this.party(c === '易主' ? r.to ?? ctrl : r.from), b: this.party(c === '易主' ? r.from : r.to), seed, ok: r.ok !== false, hold: sk === 'siege' && c !== '易主' } };
    if (!broad) return null;
    if (c === '史事' || c === '线索' || r.src?.ref?.startsWith('inc:')) return this.eventScene(r.text.match(/【([^】]+)】/)?.[1] ?? '', r.text);
    const me = this.party(s.player), other = this.party(r.from ?? r.to ?? ctrl);
    const k: SceneKind = r.urgent || c === '急报' ? 'war' : c === '军报' ? 'march' : c === '内政' ? 'econ' : c === '人事' ? 'appoint' : c === '交涉' ? 'parley' : 'court';
    return { kind: k, opts: { a: k === 'march' || k === 'war' ? other : me, b: other, seed, ok: r.ok !== false } };
  },

  /** 军情卡的小图：城破、议和、交兵为小画（平时静止，鼠标移上才动）；提到的人物用其像；其余为类别图标（各有轻微动作） */
  reportThumb(this: App, r: ReportEntry, cat: ReportCat): HTMLElement {
    const s = this.s!;
    const who = (cat === '人事' || cat === '史事' || cat === '交涉') ? Object.values(s.chars).filter(x => x.status !== 'offstage' && r.text.includes(x.name)).sort((a, b) => r.text.indexOf(a.name) - r.text.indexOf(b.name))[0] : undefined;
    const sc = this.reportScene(r, r.turn + (r.node?.length ?? 0), false);
    if (sc) { const m = scene(sc.kind, { ...sc.opts, mode: 'hover' }); m.el.classList.add('rthumb', 'rscene'); (m.el as any).__scene = m; return m.el; }
    if (who) return h('img', { class: 'rthumb pt', src: portrait(who, s.factions[who.faction]?.color ?? '#6a5a48', s.factions[who.faction]?.polity ?? 'none'), alt: '' });
    if (cat === '易主' && r.node && s.cities[r.node]) return h('img', { class: 'rthumb', src: cardArt('capture', s.factions[s.cities[r.node].controller]?.color ?? '#b5342a', 1), alt: '' });
    return h('div', { class: `cic c-${cat} cic-anim` }, ic(CAT_ICON[cat] ?? 'info'));
  },

  reportCard(this: App, r: ReportEntry): HTMLElement {
    const { hl, more } = splitReport(r);
    const cat: ReportCat = r.urgent && r.cat !== '史事' && r.cat !== '线索' && r.cat !== '易主' && r.cat !== '军报' ? '急报' : r.cat;
    const moreEl = h('div', { class: 'more hidden' }, more);
    const btns = h('div', { class: 'btns' });
    if (r.node) btns.append(h('button', { class: 'mini locate', onclick: (e: Event) => { e.stopPropagation(); this.map.flyTo(r.node!, Math.max(this.map.cam.z, 2.2)); this.selectNode(r.node!); } }, ic('locate'), nodeName(r.node)));
    // “为什么”只给账上查得到来由的条目（方针、行军之类没有单笔账目，不显示空按钮）
    if (r.src?.kind === 'order' && r.src.ref && this.s!.ledger.some(l => l.src.ref === r.src!.ref)) {
      const ref = r.src.ref;
      btns.append(h('button', { class: 'mini why', onclick: (e: Event) => {
        e.stopPropagation();
        const e2 = this.s!.ledger.find(l => l.src.ref === ref);
        if (e2) { this.map.flyTo(e2.node, Math.max(this.map.cam.z, 2.2)); this.map.view.selected = e2.node; this.cityTab = 'ledger'; this.renderCity(e2.node); this.toast(`源自 ${shortDate(e2.src.turn ?? e2.turn)} 你的命令：${nodeName(e2.node)}${e2.text}`, 'why'); }
      } }, ic('why'), '为什么'));
    }
    let hist: HTMLElement | null = null;
    if (r.history) {
      hist = h('div', { class: 'hist hidden' }, r.history);
      btns.append(h('button', { class: 'mini', onclick: (e: Event) => { e.stopPropagation(); hist!.classList.toggle('hidden'); } }, ic('history'), '史实'));
    }
    const thumb = this.reportThumb(r, cat);
    const ts = (thumb as any).__scene as ReturnType<typeof scene> | undefined;
    // 展开详情：上方配一幅会动的小画（大段文字有图）
    let big: ReturnType<typeof scene> | null = null;
    const toggle = () => {
      const open = moreEl.classList.toggle('hidden') === false;
      if (open && !big) { const sc = this.reportScene(r, r.turn + 3, true); if (sc) { big = scene(sc.kind, sc.opts); big.el.classList.add('rmore-scene'); moreEl.prepend(big.el); } }
      if (!open && big) { big.stop(); big.el.remove(); big = null; }
    };
    // 手机：军情是全屏列表，点一条即关掉列表、飞到对应城池（规格 E2-4）
    const todo = needsAction(this.s!, r);
    const card = h('div', { class: 'card entry' + (r.urgent ? ' urgent' : '') + (todo ? ' todo' : ''), onclick: () => {
      if (isPhone() && r.node) { $('#report').classList.add('hidden'); this.map.flyTo(r.node, Math.max(this.map.cam.z, 2.2)); this.selectNode(r.node); } else toggle();
    } },
      thumb,
      h('div', { class: 'body' }, h('div', { class: 'hl' }, todo ? h('span', { class: 'todo-tag' }, ic('hold'), '待处理') : null, hl), h('div', { class: 'meta' }, r.cat, h('span', { style: { marginLeft: 'auto', color: 'var(--gold-dim)' } }, '▾')), moreEl, hist, btns.childNodes.length ? btns : null));
    if (ts) { card.addEventListener('pointerenter', () => ts.play()); card.addEventListener('pointerleave', () => ts.pause()); }
    return card;
  },
};
