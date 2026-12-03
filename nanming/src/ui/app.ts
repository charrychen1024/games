/* 界面主控：游戏式 HUD。图标 + 大数字 + 短标签，细节点开才看。 */
import type { GameState, Order, NodeId, ReportEntry, ReportCat } from '../core/types';
import { MapRenderer, nodePt, armyPt, roadPts, legFrac } from '../render/map';
import { h, $, clear, wan } from './dom';
import gsap from 'gsap';
gsap.config({ nullTargetWarn: false });   // 弹窗里某类元素没有时，入场动画安静跳过
import { loadBattle, loadTurn, portrait, scene, newsArt } from './lazy';   // 战斗与月末结算按需加载（A4-6）
import type { BattleState } from '../core/battle';
import { newsSfx, eventSfx, resultSfx, marchSfx, chime, alarm, setScene, setIntensity, audioState, endTurnSfx, monthSfx, captureSfx, distantBattle, choiceSfx, successSfx, denySfx, gong } from './audio';
import { dangerOf, eraOf } from './musicTheory';
import { cardArt } from './cards';
import type { ArtCat } from './newsArt';
import type { SceneKind, SceneOpts } from './scene';
import type { Answer } from '../core/turn';
import { eraYear, monthName, lunarOf, shortDate, TOTAL_TURNS, ganzhi as ganzhiOf } from '../core/calendar';
import { isReduced } from './motion';
import { planNews, groupNews, type NewsPlan, type NewsGroup } from './newsFx';
import { shortestPath } from '../data/geography';
import { friendly, nodeName, citiesOf, topOf } from '../core/state';
import { orderBudget } from '../core/orders';
import { browserKV } from './storage';
import { yangzhouSiegeState } from '../data/presets';
import { createGame } from '../data/scenario1644';
import { polityOf } from '../core/regime';
import type { LensId } from '../render/lens';
import type { PendingChoice } from '../core/events';
import { isCoastal, verdictLine, CAT_ICON, HINT_KEY, ic, splitReport } from './common';
import { titleScreen } from './screens/title';
import { endScreen } from './screens/end';
import { tips } from './tips';
import { mapInput } from './input/mapInput';
import { orderFlow } from './flow/orders';
import { topbar } from './panels/topbar';
import { cityPanel } from './panels/city';
import { armyPanel } from './panels/army';
import { dock } from './panels/dock';
import { cityForms } from './forms/city';
import { peopleForms } from './forms/people';
import { envoyForms } from './forms/envoy';
import { armyForms } from './forms/army';
import { diplomacyDialog } from './dialogs/diplomacy';
import { peopleDialog } from './dialogs/people';
import { savesDialog } from './dialogs/saves';
import { miscDialog } from './dialogs/misc';
export { ic, face, splitReport } from './common';

export class App {
  s: GameState | null = null;
  orders: Order[] = [];
  map: MapRenderer;
  kv = browserKV();
  seq = 0;
  resolving = false;
  /** 每次结算一个令牌：回到标题、读档、开新局时作废，旧的结算不再接着跑 */
  runId = 0;
  reportTurn = -1;
  reportTab = '全部';
  cityTab: 'main' | 'ledger' | 'army' = 'main';
  /** 城池面板里展开的逐项预估（仓粮或府库） */
  cityFc: 'grain' | 'silver' | null = null;
  autoBattle = false;
  lastPills: Record<string, number> = {};
  hintStep = 0;
  targetCb: ((node: NodeId) => void) | null = null;
  /** 选目标时可否点敌军（出征、进攻：点敌军即开赴其所在截击） */
  targetArmy: ((foe: string) => void) | null = null;
  /** 选目标的用途：行军（默认）或改粮台（悬停提示改写支粮之数与谁家出钱） */
  targetMode: 'march' | 'supply' = 'march';
  drag: { x: number; y: number; moved: boolean } | null = null;

  constructor() {
    const canvas = $('#map') as HTMLCanvasElement;
    this.map = new MapRenderer(canvas);
    this.map.resize();
    window.addEventListener('resize', () => { this.map.resize(); this.map.clamp(); });
    this.bindMap(canvas);
    // 钱粮图层与城池账页同看排令之后的预计数
    this.map.econSource = () => (this.s && this.orders.length && !this.resolving ? this.proj() : null);
    window.addEventListener('keydown', e => this.onKey(e));
    try { this.hintStep = Number(localStorage.getItem(HINT_KEY) ?? 0) >= 4 ? 9 : 0; } catch { this.hintStep = 0; }
    // 战斗画面铺满全屏时地图被挡住，不必重画；地图按需渲染（A4-1），页面在后台时停掉循环（A4-5）
    const battle = $('#battle');
    let raf = 0;
    const loop = (t: number) => { if (battle.classList.contains('hidden')) { if (this.map.tick(t)) this.placeRing(); } else this.map.lastTime = t; raf = document.hidden ? 0 : requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !raf) { this.map.invalidate(); raf = requestAnimationFrame(loop); } });
    this.bindTips();
    document.addEventListener('contextmenu', e => { if (!(e.target as HTMLElement).closest('input, textarea')) e.preventDefault(); });
    document.addEventListener('pointerdown', e => { if (!$('#menu').classList.contains('hidden') && !(e.target as HTMLElement).closest('#menu, #btn-menu')) this.toggleMenu(false); });
    this.showTitle();
    (window as any).NM = this; // 调试与自动化测试入口
    (window as any).NM_nodePt = nodePt;
    (window as any).NM_newsArt = newsArt;
    (window as any).NM_scene = scene;
    (window as any).NM_budget = () => orderBudget(this.s!, this.s!.player).total;
    (window as any).NM_portrait = portrait;
    (window as any).NM_presets = { createGame, yangzhouSiegeState, name: nodeName };
    (window as any).NM_audio = audioState;
    // 自动化测试：直接打一场指定的仗
    (window as any).NM_testBattle = async (kind: 'field' | 'siege' | 'naval', side: 'att' | 'def' = 'def', terrain?: 'plain' | 'hills' | 'river', weather?: 'clear' | 'rain' | 'wind' | 'fog') => {
      const { createBattle, makeSide } = await import('../core/battle');
      const s = this.s!;
      const sd = (f: string, cmd: string, t: number, navy: number) => makeSide({ faction: f, name: s.factions[f].name, commander: cmd, commanderName: s.chars[cmd]?.name ?? '守将', tong: 60, mou: 55, wai: 50, surrender: 20,
        mix: navy ? { inf: 0.4, cav: 0, gun: 0.2, navy: 0.4 } : { inf: 0.6, cav: 0.25, gun: 0.15, navy: 0 }, stratagems: 2, armies: [], garrison: kind === 'siege', troops: t, morale: 70 });
      const b = createBattle({ id: 'test', kind, node: 'zhenjiang', nodeName: '镇江', terrain: kind === 'naval' ? 'water' : kind === 'siege' ? 'city' : terrain ?? 'plain', weather: weather ?? 'wind',
        att: sd('qing', 'duoduo', 30000, kind === 'naval' ? 1 : 0), def: sd(s.player, s.factions[s.player].leader, 26000, kind === 'naval' ? 1 : 0), wall: 70, seed: 11 });
      return (await loadBattle()).playBattle(s, b, side, false);
    };
  }

  /* ================= 标题 ================= */
  titleTimer = 0;

  start(state: GameState, fresh: boolean, focus?: string) {
    this.s = state;
    this.runId++; this.resolving = false;
    this.orders = [];
    this.seq = 0;
    this.reportTurn = state.turn - 1;
    this.lastPills = {};
    clearInterval(this.titleTimer);
    $('#pick')?.remove();
    this.map.view.highlight = null;
    gsap.to('#title', { opacity: 0, duration: 0.35, onComplete: () => { $('#title').classList.add('gone'); ($('#title') as HTMLElement).style.opacity = ''; } });
    this.map.view.state = state;
    this.map.view.selected = null;
    this.map.view.selectedArmy = null;
    this.map.view.beacon = null;
    // 换局：上一局选中的城、政令台、军令环、选目标状态、军情面板一概收起
    this.cityTab = 'main';
    this.endTarget(); this.hideRing(); this.renderDock(null);
    $('#panel').classList.add('hidden'); $('#report').classList.add('hidden');
    this.musicForState();
    this.map.focus(focus ?? state.factions[state.player].capital, focus ? 2.4 : 2.0);
    this.renderAll();
    if (focus) this.selectNode(focus);
    if (fresh) {
      this.hintStep = this.hintStep >= 9 ? 9 : 0;
      void this.playIntro().then(() => { if (this.s === state) this.showHint(); });
    } else {
      this.showHint();   // 读档换局：按当前势力重画开局提示（或收起）
      if (state.reports.some(r => r.turn === state.turn - (state.ended ? 0 : 1))) { this.reportTurn = state.turn - (state.ended ? 0 : 1); this.openReport(); }
    }
    if (fresh) this.autoSave();
    // 读到已结束的局势：重新打开结局面板，按结局允许的操作继续
    if (state.ended) this.showEnd();
  }

  /** 地图配乐：按玩家所奉政权换调式与主奏，按局势紧张度加层 */
  musicForState() {
    const s = this.s;
    if (!s) return;
    if (s.ended) { setScene(s.ended.kind === 'unified' ? 'victory' : s.ended.kind === 'fallen' ? 'lament' : 'map', s.factions[s.player].polity, s.seed); return; }
    setScene('map', s.factions[s.player].polity, s.seed, isCoastal(s), eraOf(lunarOf(s.turn).year));
    setIntensity(dangerOf(s));
  }

  /* ================= 工具 ================= */
  isMineOrVassal(f: string) { return f === this.s!.player || this.s!.factions[f]?.overlord === this.s!.player; }
  known(node: string) { const c = this.s!.cities[node]; return friendly(this.s!, this.s!.player, c.controller); }
  /** 排令后的局面：按已排命令在本月局面副本上试算（与月结同一顺序），命令一有增减即重算 */
  projKey = ''; projS: GameState | null = null;
  projBase: GameState | null = null;
  toast(text: string, icon = 'info', kind?: 'alert') {
    if (icon === 'close') denySfx();
    const el = h('div', { class: 'hud' + (kind ? ' ' + kind : '') }, ic(icon), text);
    $('#toast').append(el);
    gsap.from(el, { y: -16, opacity: 0, scale: 0.9, duration: 0.3, ease: 'back.out(2)' });
    setTimeout(() => el.remove(), kind === 'alert' ? 3700 : 3300);
  }

  /* ================= 顶栏 ================= */
  renderAll() { this.renderTop(); this.renderOrders(); this.refreshPanel(); this.updatePlanned(); this.renderArmyBar(); this.renderLens(); }

  /** 地图图层：顶栏里三枚分段按钮，位置固定、不随右侧弹窗移动；敌我、钱粮两层在按钮下方垂一条图例横签（向左展开，不压右侧弹窗）；L 键轮换 */
  lensBox?: HTMLElement;
  get lensEl() { return this.lensBox ??= $('#lens'); }
  lens: LensId = (() => { try { const v = localStorage.getItem('nanming:lens'); return v === 'war' || v === 'econ' ? v : 'faction'; } catch { return 'faction'; } })();

  /** 月末结算期间按住顶栏旧数 */
  holdPills = false;

  /* ================= 城池卡 ================= */
  selectNode(id: string) {
    if (this.map.view.selected !== id) this.cityTab = 'main';
    this.map.view.selected = id;
    this.map.view.selectedArmy = null;
    this.renderCity(id);
    if (this.hintStep === 0 && id === this.s!.factions[this.s!.player].capital) this.advanceHint(1);
  }
  closePanel() { $('#panel').classList.add('hidden'); this.renderDock(null); this.map.view.selected = null; this.map.view.selectedArmy = null; this.hideRing(); this.renderArmyBar(); }

  /** 面板数字上次显示的值：再显示时从旧值滚到新值，看得出变化的过程 */
  lastNums: Record<string, number> = {};

  modalOpener: HTMLElement | null = null;
  forcedModal = false;
  /** 下一个弹窗顶部的小场景（null 为不画） */
  sceneNext: { kind: SceneKind; opts?: SceneOpts } | null | undefined = undefined;
  /** 弹窗关闭时回调一次（本月得失卡用来等玩家看完） */
  modalDone?: () => void;

  /* ================= 军情 ================= */
  toggleReport() { if ($('#report').classList.contains('hidden')) this.openReport(); else $('#report').classList.add('hidden'); }
  openReport(turn?: number) {
    const s = this.s!;
    if (turn !== undefined) this.reportTurn = turn;
    const t = this.reportTurn;
    const box = clear($('#report'));
    box.className = 'hud';
    const minTurn = Math.min(...s.reports.map(r => r.turn), s.turn - 1);
    const all = s.reports.filter(r => r.turn === t && (!r.faction || r.faction === s.player));
    const cats: [string, string][] = [['全部', 'report'], ['急报', 'urgent'], ['军报', 'war'], ['易主', 'capture'], ['内政', 'admin'], ['交涉', 'envoy'], ['史事', 'event'], ['线索', 'clue'], ['人事', 'person']];
    const count = (k: string) => k === '全部' ? all.length : k === '急报' ? all.filter(r => r.urgent || r.cat === '急报').length : all.filter(r => r.cat === k).length;
    if (this.reportTab !== '全部' && !count(this.reportTab)) this.reportTab = '全部';
    box.append(h('div', { class: 'top' },
      h('h2', null, ic('report'), t >= 0 ? `军情 · ${shortDate(t)}` : '军情',
        h('span', { class: 'nav' },
          h('button', { disabled: t <= minTurn, title: '上月', onclick: () => this.openReport(t - 1) }, '◀'),
          h('button', { disabled: t >= s.turn - 1, title: '下月', onclick: () => this.openReport(t + 1) }, '▶'),
          h('button', { title: '收起', onclick: () => box.classList.add('hidden') }, '✕'))),
      h('div', { class: 'summary' }, ...cats.filter(([k]) => k === '全部' || count(k)).map(([k, icon]) =>
        h('button', { class: 'filt' + (this.reportTab === k ? ' on' : ''), onclick: () => { this.reportTab = k; this.openReport(); } }, ic(icon), k, h('b', null, String(count(k))))))));
    const list = h('div', { class: 'entries', id: 'report-entries' });
    const shown = all.filter(r => this.reportTab === '全部' || r.cat === this.reportTab || (this.reportTab === '急报' && r.urgent))
      .sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent));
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
  }

  /** 一条军情配哪幅小画：易主为城破或开城、交涉为议和、交战围城为交兵攻城；broad 为真时其余类别也配（内政仓廪、人事授印、急报擂鼓、史事按内容） */
  reportScene(r: ReportEntry, seed: number, broad: boolean): { kind: SceneKind; opts: SceneOpts } | null {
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
  }
  /** 军情卡的小图：城破、议和、交兵为小画（平时静止，鼠标移上才动）；提到的人物用其像；其余为类别图标（各有轻微动作） */
  reportThumb(r: ReportEntry, cat: ReportCat): HTMLElement {
    const s = this.s!;
    const who = (cat === '人事' || cat === '史事' || cat === '交涉') ? Object.values(s.chars).filter(x => x.status !== 'offstage' && r.text.includes(x.name)).sort((a, b) => r.text.indexOf(a.name) - r.text.indexOf(b.name))[0] : undefined;
    const sc = this.reportScene(r, r.turn + (r.node?.length ?? 0), false);
    if (sc) { const m = scene(sc.kind, { ...sc.opts, mode: 'hover' }); m.el.classList.add('rthumb', 'rscene'); (m.el as any).__scene = m; return m.el; }
    if (who) return h('img', { class: 'rthumb pt', src: portrait(who, s.factions[who.faction]?.color ?? '#6a5a48', s.factions[who.faction]?.polity ?? 'none'), alt: '' });
    if (cat === '易主' && r.node && s.cities[r.node]) return h('img', { class: 'rthumb', src: cardArt('capture', s.factions[s.cities[r.node].controller]?.color ?? '#b5342a', 1), alt: '' });
    return h('div', { class: `cic c-${cat} cic-anim` }, ic(CAT_ICON[cat] ?? 'info'));
  }
  reportCard(r: ReportEntry): HTMLElement {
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
    const card = h('div', { class: 'card entry' + (r.urgent ? ' urgent' : ''), onclick: toggle },
      thumb,
      h('div', { class: 'body' }, h('div', { class: 'hl' }, hl), h('div', { class: 'meta' }, r.cat, h('span', { style: { marginLeft: 'auto', color: 'var(--gold-dim)' } }, '▾')), moreEl, hist, btns.childNodes.length ? btns : null));
    if (ts) { card.addEventListener('pointerenter', () => ts.play()); card.addEventListener('pointerleave', () => ts.pause()); }
    return card;
  }

  /** 每月开头的要闻：最多四条 */
  /** 本月战报：镜头逐一飞到出事之地，插画卡片讲一句话，自动翻页；可上一条、下一条、全部跳过 */
  /** 战报播放偏好：all 择要播放；major 只播与我方相关的要紧事（易主、急报） */
  newsMode: 'all' | 'major' = (() => { try { return localStorage.getItem('nanming:news') === 'major' ? 'major' : 'all'; } catch { return 'all'; } })();
  /** 返回 true 表示玩家要看全部军情 */
  showSplash(): Promise<boolean> {
    return new Promise(resolve => {
      const s = this.s!;
      const t = this.reportTurn;
      const all = s.reports.filter(r => r.turn === t && (!r.faction || r.faction === s.player));
      const me = topOf(s, s.player);
      const mineNode = (n?: string) => !!n && !!s.cities[n] && topOf(s, s.cities[n].controller) === me;
      // 易主：本方直辖得失最先；下属、盟友之城的得失（如远方的各省官府失城）与他处易主同列，不再月月占头条
    const direct = (r: ReportEntry) => r.from === s.player || r.to === s.player || (!!r.node && s.cities[r.node]?.controller === s.player);
    const rank = (r: ReportEntry) => (r.cat === '易主' && direct(r) ? 0 : r.urgent && r.cat !== '易主' ? 1 : r.cat === '易主' ? 2 : r.cat === '史事' ? 3 : r.cat === '军报' && mineNode(r.node) ? 4 : r.cat === '人事' ? 5 : r.cat === '军报' ? 6 : r.cat === '交涉' ? 6 : r.cat === '线索' ? 7 : 8);
      const groups = this.splashGroups();
      const top = groups.map(g => g.lead);
      void rank;
      if (!top.length) { resolve(false); return; }
      const home = { ...this.map.cam };
      const COL: Record<string, string> = { 急报: '#b5342a', 军报: '#7d1a12', 史事: '#8c6a35', 线索: '#3f6f8f', 内政: '#5f8a3a', 交涉: '#2f6f8f', 人事: '#6a4a8a', 易主: '#b5342a' };
      let i = -1, timer = 0, paused = false;
      const bar = h('i');
      const artFx = newsArt();
      const art = artFx.el;
      const cat = h('span', { class: 'nw-cat' }), count = h('span', { class: 'nw-count' });
      const hl = h('div', { class: 'nw-hl' }), more = h('div', { class: 'nw-more' }), seals = h('div', { class: 'nw-seals' });
      const card = h('div', { class: 'nw-card hud', onclick: () => next(), onmouseenter: () => { paused = true; }, onmouseleave: () => { paused = false; } }, art, h('div', { class: 'nw-body' }, h('div', { class: 'nw-top' }, cat, count), hl, more, seals), h('div', { class: 'nw-prog' }, bar));
      const el = h('div', { id: 'news' },
        h('div', { class: 'nw-head' }, h('b', null, s.ended ? '本局终' : `${shortDate(t)} · 战报`), h('small', null, `共 ${all.length} 条，择要 ${top.length} 条`)),
        card,
        h('div', { class: 'nw-ctl' },
          h('button', { class: 'nw-b', id: 'news-prev', 'aria-label': '上一条', onclick: (e: Event) => { e.stopPropagation(); show(Math.max(0, i - 1)); } }, '‹'),
          h('button', { class: 'nw-b', id: 'news-next', 'aria-label': '下一条', onclick: (e: Event) => { e.stopPropagation(); next(); } }, '›'),
          h('button', { class: 'nw-b nw-mode' + (this.newsMode === 'major' ? ' on' : ''), id: 'news-mode', 'data-tip': '以后只播要紧事（本方城池易主、急报）与史事；其余军报、人事、交涉可在军情里看', onclick: (e: Event) => {
            e.stopPropagation();
            this.newsMode = this.newsMode === 'major' ? 'all' : 'major';
            try { localStorage.setItem('nanming:news', this.newsMode); } catch { /* 偏好只在本次有效 */ }
            (e.currentTarget as HTMLElement).classList.toggle('on', this.newsMode === 'major');
            this.toast(this.newsMode === 'major' ? '以后只播要紧战报' : '以后照常择要播放', 'report');
          } }, ic('urgent'), '只播要紧'),
          h('button', { class: 'nw-skip', id: 'news-skip', onclick: (e: Event) => { e.stopPropagation(); done(true); } }, ic('report'), '看全部军情')));
      const onKey = (e: KeyboardEvent) => {
        // 焦点在战报里的按钮上：回车、空格交给按钮自己
        const tgt = e.target as HTMLElement | null;
        if ((e.key === ' ' || e.key === 'Enter') && tgt?.tagName === 'BUTTON' && el.contains(tgt)) return;
        if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') { e.preventDefault(); next(); } else if (e.key === 'ArrowLeft') show(Math.max(0, i - 1)); else if (e.key === 'Escape') done();
      };
      /** 每张卡排下的声音与动效定时：换卡或离开时撤销，不让上一条的声音落到下一条上 */
      let pend: number[] = [];
      const later = (fn: () => void, ms: number) => { pend.push(window.setTimeout(fn, isReduced() ? 0 : ms)); };
      const cancelPend = () => { pend.forEach(clearTimeout); pend = []; };
      window.addEventListener('keydown', onKey, true);
      let ended = false;
      const done = (all = false) => {
        if (ended) return; ended = true;
        clearInterval(timer); cancelPend(); artFx.stop(); window.removeEventListener('keydown', onKey, true);
        gsap.to(el, { opacity: 0, y: 30, duration: 0.3, onComplete: () => { el.remove(); resolve(all); } });
        this.map.target = { x: home.x, y: home.y, z: home.z };
      };
      const next = () => { if (i >= top.length - 1) done(); else show(i + 1); };
      const show = (k: number) => {
        i = k;
        cancelPend();
        const r = top[k];
        const sp = splitReport(r);
        const c: ReportCat = r.urgent && r.cat !== '史事' && r.cat !== '线索' && r.cat !== '易主' && r.cat !== '军报' ? '急报' : r.cat;
        const node = r.node && s.cities[r.node] ? r.node : undefined;
        const ctrl = node ? s.factions[s.cities[node].controller] : undefined;
        // 插画：提到的人物用其像，否则按类别作画
        const who = Object.values(s.chars).filter(x => x.status !== 'offstage' && r.text.includes(x.name)).sort((a, b) => r.text.indexOf(a.name) - r.text.indexOf(b.name))[0];
        const usePt = !!who && (c === '人事' || c === '史事' || c === '交涉');
        // 城破、献城、议和、交兵：换成会动的小画
        // 史事、线索也配会动的小画（与抉择弹窗同一套按内容定景），不再只显示人物头像
        const scn = this.reportScene(r, k + s.turn, c === '史事' || c === '线索') ?? undefined;
        artFx.show({ cat: c as ArtCat, icon: CAT_ICON[c] ?? 'info', color: c === '易主' && ctrl ? ctrl.color : COL[c] ?? '#8c6a35', seed: k, scene: scn,
          portrait: !scn && usePt ? portrait(who, s.factions[who.faction]?.color ?? '#6a5a48', s.factions[who.faction]?.polity ?? 'none') : undefined });
        clear(cat).append(ic(CAT_ICON[c] ?? 'info'), c);
        cat.style.background = c === '易主' && ctrl ? ctrl.color : COL[c] ?? '#8c6a35';
        count.textContent = `${k + 1} / ${top.length}`;
        hl.textContent = sp.hl;
        more.textContent = (sp.more.split('。')[0] ?? '').slice(0, 70) + (sp.more ? '。' : '');
        // 同城同月的其余军报：一行附注（攻城战的伤亡、相应的史事），不再各自成卡
        const rest = groups[k].rest;
        if (rest.length) more.append(h('div', { class: 'nw-also' }, ...rest.slice(0, 3).map(x => h('span', { class: 'nw-also-i' }, ic(CAT_ICON[x.cat] ?? 'info'), x.cat === '史事' || x.cat === '线索' ? (x.text.match(/【([^】]+)】/)?.[1] ?? x.text.slice(0, 16)) : splitReport(x).hl.slice(0, 26)))));
        clear(seals);
        const fs = Object.values(s.factions).filter(f => !f.defunct && f.id !== 'local' && (f.name.length >= 2 ? r.text.includes(f.name) || (f.short.length >= 2 && r.text.includes(f.short)) : ['军', '廷', '朝', '兵'].some(k => r.text.includes(f.name + k)))).slice(0, 3);
        for (const f of fs) seals.append(h('span', { class: 'nw-seal', style: { background: f.color } }, polityOf(s, f.polity).mark || f.short));
        if (node) seals.append(h('span', { class: 'nw-loc' }, ic('locate'), nodeName(node)));
        const spl = r.spoils;
        if (spl && (spl.silver >= 1000 || spl.grain >= 1000 || spl.troops >= 100 || spl.captives.length)) {
          more.append(h('div', { class: 'nw-spoils' }, h('b', null, '所获'),
            spl.silver >= 1000 ? h('span', null, ic('silver'), wan(spl.silver)) : null, spl.grain >= 1000 ? h('span', null, ic('grain'), wan(spl.grain)) : null,
            spl.troops >= 100 ? h('span', null, ic('troops'), wan(spl.troops)) : null, ...spl.captives.map(n => h('span', null, ic('prisoner'), n))));
        }
        card.classList.toggle('urgent', !!r.urgent);
        if (isReduced()) gsap.fromTo(card, { opacity: 0 }, { opacity: 1, duration: 0.15 });
        else {
          gsap.fromTo(card, { x: 60, opacity: 0, rotateY: -25 }, { x: 0, opacity: 1, rotateY: 0, duration: 0.45, ease: 'back.out(1.5)' });
        }
        // 镜头、地图动效与声音：按这条军报的事件原因与我方关系（见 newsFx.ts）
        const plan = planNews(s, r);
        card.dataset.visual = plan.visual; card.dataset.sound = plan.sound; card.dataset.persp = plan.persp;
        if (node) {
          if (isReduced()) this.map.focus(node, Math.max(2.1, Math.min(2.8, this.map.cam.z))); else this.map.flyTo(node, Math.max(2.1, Math.min(2.8, this.map.cam.z)));
          this.newsFx(plan, node, ctrl?.color, r.from ? s.factions[r.from]?.color : undefined, (ctrl && polityOf(s, ctrl.polity).mark) || ctrl?.short || '易', r);
        }
        later(() => newsSfx(plan.sound), node ? 350 : 60);
        let left = 3400;
        clearInterval(timer);
        bar.style.width = '0%';
        timer = window.setInterval(() => { if (paused) return; left -= 50; bar.style.width = (100 - left / 34) + '%'; if (left <= 0) next(); }, 50);
      };
      $('#app').append(el);
      gsap.from('#news .nw-head', { opacity: 0, y: -20, duration: 0.35 });
      show(0);
    });
  }

  /** 本月战报要播哪几张卡：先按城合并，再按轻重挑前六张（“只播要紧”只留易主与急报） */
  splashGroups(): NewsGroup[] {
    const s = this.s!;
    const t = this.reportTurn;
    const all = s.reports.filter(r => r.turn === t && (!r.faction || r.faction === s.player));
    const me = topOf(s, s.player);
    const mineNode = (n?: string) => !!n && !!s.cities[n] && topOf(s, s.cities[n].controller) === me;
    // “由你作主”的史实提示只进军情面板，不占战报
    // 易主：本方直辖得失最先；下属、盟友之城的得失（如远方的各省官府失城）与他处易主同列，不再月月占头条
    const direct = (r: ReportEntry) => r.from === s.player || r.to === s.player || (!!r.node && s.cities[r.node]?.controller === s.player);
    const rank = (r: ReportEntry) => (r.cat === '易主' && direct(r) ? 0 : r.urgent && r.cat !== '易主' ? 1 : r.cat === '易主' ? 2 : r.ok !== undefined ? 2 : r.cat === '史事' ? 3 : r.cat === '军报' && mineNode(r.node) ? 4 : r.cat === '人事' ? 5 : r.cat === '军报' ? 6 : r.cat === '交涉' ? 6 : r.cat === '线索' && !r.text.includes('由你作主') ? 7 : 9);
    const cap = this.newsMode === 'major' ? 1 : 7;
    const seen = new Set<string>();
    return groupNews(all.filter(r => rank(r) <= 8))
      .sort((a, b) => rank(a.lead) - rank(b.lead))
      // 史事每月照播，“只播要紧”也不省（那只省一般军报、人事、交涉）
      .filter(g => { const k = splitReport(g.lead).hl; if (seen.has(k)) return false; seen.add(k); return rank(g.lead) <= cap || g.lead.cat === '史事'; })
      .slice(0, 6);
  }

  /** 军报在地图上的动效：陷城有火烟与“破”印；献城、归附、反正只换旗落印；交战才有刀光；围城、解围、退兵、行军各有其形 */
  newsFx(plan: NewsPlan, node: string, color = '#c8352a', color2 = '#7a6a58', mark = '易', r?: ReportEntry) {
    const m = this.map;
    switch (plan.visual) {
      case 'verdict': {
        // 使者持节而往，到了再落成败之印
        const path = r?.origin && r.origin !== node ? shortestPath(r.origin, node, true) ?? shortestPath(r.origin, node, false) : null;
        const ride = path && path.length ? Math.min(1600, 500 + path.length * 160) : 0;
        if (ride && !isReduced()) m.addFx({ kind: 'envoy', node: r!.origin, path: [r!.origin!, ...path!], color: this.s!.factions[this.s!.player].color, dur: ride });
        m.addFx({ kind: 'verdict', node, ok: !!r?.ok, stamp: plan.stamp, color: this.s!.factions[this.s!.player].color, text: verdictLine(r), dur: 2200, delay: isReduced() ? 0 : ride });
        break;
      }
      case 'breach': m.addFx({ kind: 'capture', node, color, color2, text: mark, dur: 2600, delay: 350 }); this.spoilFx(node, r, plan, 1700); break;
      case 'handover': m.addFx({ kind: 'capture', node, color, color2, text: mark, quiet: true, stamp: plan.stamp, dur: 2400, delay: 300 }); this.spoilFx(node, r, plan, 1500); break;
      case 'clash': m.addFx({ kind: 'clash', node, dur: 1700, delay: 300 }); break;
      case 'siege': m.addFx({ kind: 'ripple', node, color: '#e0503f', dur: 1600, delay: 250 }); m.addFx({ kind: 'stamp', node, text: '围', color: '#a0301f', dur: 1500, delay: 450 }); break;
      case 'lift': m.addFx({ kind: 'ripple', node, color: '#9fd18f', dur: 1600, delay: 250 }); m.addFx({ kind: 'stamp', node, text: '解', color: '#3f7a4a', dur: 1500, delay: 450 }); break;
      case 'camp': m.addFx({ kind: 'camp', node, color: plan.act === 'retreat' ? '#8a7a68' : '#f0cf86', text: plan.act === 'retreat' ? '退' : '营', dur: 1800, delay: 300 }); break;
      case 'event': m.addFx({ kind: 'stamp', node, text: plan.stamp ?? '史', color: plan.sound === 'ev:lament' || plan.sound === 'ev:death' ? '#3a3330' : plan.stamp === '线' ? '#3f6f8f' : '#8c6a35', dur: 1500, delay: 300 }); break;
      default: m.addFx({ kind: 'ripple', node, color: plan.sound === 'urgent' ? '#e0503f' : '#f0cf86', dur: 1400, delay: 300 });
    }
  }

  /** 号令回报：本月派出的使者上路；本月有结果的号令落成败之印；方针、募兵、任命、调拨的实际增减飘在城上 */
  async resultFx(before: GameState, after: GameState, issued: Order[] = []): Promise<void> {
    const m = this.map, t = before.turn, me = after.player;
    const col = after.factions[me].color;
    let span = 0, first: string | undefined;
    const fast = isReduced();
    // 1. 新派的使者：从出发地沿路去往目标（路远则本月只走到半路）
    for (const ms of after.missions.filter(x => x.issuedTurn === t && x.faction === me)) {
      const o = ms.order;
      const target = o.kind === 'persuade' ? o.node : o.kind === 'envoy' ? after.factions[o.target]?.capital : undefined;
      const from = after.chars[(o as { char?: string }).char ?? '']?.location ?? after.factions[me].capital;
      if (!target || !from || target === from) continue;
      const p = shortestPath(from, target, true) ?? shortestPath(from, target, false);
      if (!p?.length) continue;
      const months = Math.max(1, ms.arriveTurn - ms.issuedTurn);
      const part = [from, ...p].slice(0, Math.max(2, Math.ceil((p.length + 1) / months)));
      if (!fast) m.addFx({ kind: 'envoy', node: from, path: part, color: col, dur: 1700 });
      m.addFx({ kind: 'float', node: part[part.length - 1], text: months > 1 ? `使者在途 · 约 ${months} 月到` : '使者已至', color: '#f0cf86', dur: 1900, delay: fast ? 0 : 1500 });
      first ??= from; span = Math.max(span, 2200);
    }
    // 2. 结果：使者成败、藩镇奉令（同一结果在战报里还会再讲一遍）
    let k = 0;
    const told = new Set(this.splashGroups().map(g => g.lead.node).filter(Boolean) as string[]);
    for (const r of after.reports.filter(x => x.turn === t && x.ok !== undefined && x.node && !told.has(x.node) && (!x.faction || x.faction === me))) {
      const plan = planNews(after, r);
      const delay = fast ? 0 : 300 + k++ * 500;
      m.addFx({ kind: 'verdict', node: r.node, ok: !!r.ok, stamp: plan.stamp, color: col, text: verdictLine(r), dur: 2200, delay });
      setTimeout(() => resultSfx(!!r.ok), delay);
      first ??= r.node; span = Math.max(span, delay + 2200);
    }
    // 3. 方针、募兵、任命、调拨：账上的实际增减，按城按项飘字
    const SHOW: Record<string, string> = { agri: '农业', commerce: '商业', edu: '文教', order: '吏治', minxin: '民心', garrison: '驻军', grain: '粮', silver: '银', wall: '城防' };
    const sum = new Map<string, number>();
    for (const e of after.ledger) {
      // 本月下的号令所致；方针只在本月新定方针的城显示，免得每月满屏飘字
      if (e.turn !== t || !SHOW[e.field] || !(e.src.kind === 'order' || (e.src.kind === 'policy' && issued.some(o => o.kind === 'policy' && o.node === e.node)))) continue;
      if (topOf(after, after.cities[e.node]?.controller ?? '') !== topOf(after, me)) continue;
      const key = e.node + '|' + e.field;
      sum.set(key, (sum.get(key) ?? 0) + e.delta);
    }
    const perNode = new Map<string, number>();
    for (const [key, d] of sum) {
      if (Math.abs(d) < (key.endsWith('grain') || key.endsWith('silver') || key.endsWith('garrison') ? 100 : 0.5)) continue;
      const [node, field] = key.split('|');
      const n = perNode.get(node) ?? 0; perNode.set(node, n + 1);
      if (n >= 3) continue;
      const big = field === 'grain' || field === 'silver' || field === 'garrison';
      const delay = fast ? 0 : 400 + n * 380;
      m.addFx({ kind: 'float', node, text: `${SHOW[field]} ${d > 0 ? '+' : '−'}${big ? wan(Math.abs(d)) : Math.round(Math.abs(d) * 10) / 10}`, color: d > 0 ? '#bfe6b7' : '#ffb3a6', dur: 2000, delay, dy: -n * 16 });
      first ??= node; span = Math.max(span, delay + 1800);
    }
    if (!span) return;
    if (first && !fast) m.flyTo(first, Math.max(1.4, Math.min(2.2, m.cam.z)));
    if (span) marchSfx(false);
    await new Promise(res => setTimeout(res, fast ? 600 : Math.min(3400, span)));
  }

  /** 各军本月走过的路：从上次画到的位置出发，沿驿路逐站走到本月所在（开战前已开到战场的，从战场接着走） */
  marchPaths(before: GameState, after: GameState, approached: Set<string>): Record<string, [number, number][]> {
    const out: Record<string, [number, number][]> = {};
    for (const a of Object.values(after.armies)) {
      const b = before.armies[a.id];
      if (!b) continue;
      const start = this.map.shown[a.id] ?? armyPt(b), end = armyPt(a);
      if (Math.hypot(start[0] - end[0], start[1] - end[1]) < 1) continue;
      // 沿驿路弧线逐站走（与地图上画的路同一条）；最后一段走到路途中所在之处
      let pts: [number, number][] = [start];
      if (!approached.has(a.id)) {
        const i = b.path.indexOf(a.location);
        const via = i >= 0 ? b.path.slice(0, i + 1) : [];
        if (via.length) pts = [start, ...roadPts(b.location, via, legFrac(b)).slice(1)];
        if (a.progress > 0 && a.path.length && (via.length || a.location === b.location)) {
          const t0 = via.length ? 0 : legFrac(b), t1 = legFrac(a);
          pts.push(...roadPts(a.location, [a.path[0]]).filter((_, k, l) => k / (l.length - 1) > t0 && k / (l.length - 1) < t1));
        }
      }
      pts.push(end);
      out[a.id] = pts;
    }
    return out;
  }

  /** 开战之前：镜头飞到战地，参战各军沿路开到阵前，交锋火光一闪，再进战斗画面 */
  async approach(before: GameState, b: BattleState, approached: Set<string>) {
    const ids = [...b.att.armies, ...b.def.armies].filter(id => before.armies[id]);
    const paths: Record<string, [number, number][]> = {};
    let hops = 0;
    for (const id of ids) {
      const a = before.armies[id];
      const start = this.map.shown[id] ?? armyPt(a), end = nodePt(b.node);
      if (Math.hypot(start[0] - end[0], start[1] - end[1]) < 1) continue;
      const i = a.path.indexOf(b.node);
      const via = i >= 0 ? roadPts(a.location, a.path.slice(0, i + 1), legFrac(a)).slice(1) : [end];
      paths[id] = [start, ...via];
      hops = Math.max(hops, i >= 0 ? i + 1 : 1);
      approached.add(id);
    }
    const fast = isReduced();
    if (fast) this.map.focus(b.node, Math.max(1.8, this.map.cam.z)); else this.map.flyTo(b.node, Math.max(1.8, Math.min(2.6, this.map.cam.z)));
    const dur = Object.keys(paths).length ? (fast ? 400 : Math.min(2200, 900 + hops * 300)) : 0;
    if (dur) {
      // 已经在画面上的位置都保持住：前一场仗开到阵前的军队不会弹回原处
      const keep = this.map.view.anim?.paths ?? {};
      const held: Record<string, [number, number][]> = {};
      for (const [id, p] of Object.entries(keep)) if (!paths[id]) held[id] = [p[p.length - 1], p[p.length - 1]];
      this.map.view.anim = { from: {}, paths: { ...held, ...paths }, t0: this.map.lastTime, dur, hold: true };
      marchSfx(b.att.mix.cav >= 0.35);
      await new Promise(res => setTimeout(res, dur + (fast ? 0 : 450)));
    } else await new Promise(res => setTimeout(res, fast ? 100 : 650));
    this.map.addFx({ kind: 'battle', node: b.node, dur: 900 });
    distantBattle();
    await new Promise(res => setTimeout(res, fast ? 150 : 650));
  }

  /** 得城所获飘在城上：银、粮、降卒、俘将（只给得城一方看） */
  spoilFx(node: string, r: ReportEntry | undefined, plan: NewsPlan, delay: number) {
    const sp = r?.spoils;
    if (!sp || plan.persp !== 'gain') return;
    const items = [sp.silver >= 1000 ? `+${wan(sp.silver)} 两` : '', sp.grain >= 1000 ? `+${wan(sp.grain)} 石` : '', sp.troops >= 100 ? `+${wan(sp.troops)} ${plan.act === 'breach' ? '降卒' : '兵'}` : '', ...sp.captives.map(n => `俘 ${n}`)].filter(Boolean);
    items.forEach((text, i) => this.map.addFx({ kind: 'float', node, text, color: text.startsWith('俘') ? '#ffd27a' : text.includes('石') ? '#e8d48a' : '#bfe6b7', dur: 2000, delay: isReduced() ? 0 : delay + i * 260, dy: -i * 17 }));
  }

  /* ================= 月度推进 ================= */
  /** 翻月：旧月翻过，新月落下 */
  /** 一方覆亡：天下大事，全屏演出——残旗坠地、旗面裂开、墨色漫开，“某某亡”大字落下，并写亡于何处、首领下落 */
  fallFx(after: GameState, fid: string): Promise<void> {
    return new Promise(resolve => {
      const f = after.factions[fid];
      const r = after.reports.filter(x => x.act === 'fall' && x.from === fid).pop();
      const lead = after.chars[f.leader];
      const mark = polityOf(after, f.polity).mark || f.short.slice(0, 1);
      const el = h('div', { id: 'fall', role: 'dialog', 'aria-label': `${f.name}覆亡`, style: { '--fc': f.color } as any },
        h('div', { class: 'fall-ink' }),
        h('div', { class: 'fall-banner' }, h('div', { class: 'fall-half l' }, h('b', null, mark)), h('div', { class: 'fall-half r' }, h('b', null, mark)), h('i', { class: 'fall-pole' })),
        h('div', { class: 'fall-text' }, h('h1', null, `${f.short}亡`), h('small', null, `${f.name}${lead ? ` · ${lead.name}` : ''} · ${shortDate(Math.max(0, after.turn - (after.ended ? 0 : 1)))}`), r ? h('p', null, r.text) : null),
        h('div', { class: 'fall-skip' }, '点击继续'));
      $('#app').append(el);
      alarm();
      const gongT = window.setTimeout(() => gong(false), 900);
      const fast = isReduced();
      let done = false;
      // 跳过则不再补响锣（2026-11-28 复核）
      const finish = () => { if (done) return; done = true; clearTimeout(gongT); gsap.to(el, { opacity: 0, duration: 0.4, onComplete: () => { el.remove(); resolve(); } }); };
      el.onclick = finish;
      if (fast) { gsap.from(el, { opacity: 0, duration: 0.3 }); setTimeout(finish, 2600); return; }
      const tl = gsap.timeline({ onComplete: () => setTimeout(finish, 2200) });
      tl.from(el, { opacity: 0, duration: 0.3 })
        .from('#fall .fall-banner', { y: -260, rotate: -6, duration: 0.7, ease: 'power3.in' })
        .to('#fall .fall-banner', { rotate: 14, y: 40, duration: 0.5, ease: 'power2.out' })
        .to('#fall .fall-half.l', { x: -60, rotate: -18, opacity: 0.55, duration: 0.6, ease: 'power2.out' }, '+=0.1')
        .to('#fall .fall-half.r', { x: 60, rotate: 22, y: 30, opacity: 0.55, duration: 0.6, ease: 'power2.out' }, '<')
        .fromTo('#fall .fall-ink', { scale: 0.2, opacity: 0 }, { scale: 1.6, opacity: 0.9, duration: 1.1, ease: 'power2.out' }, '<')
        .from('#fall .fall-text h1', { scale: 2.4, opacity: 0, duration: 0.45, ease: 'back.out(1.4)' }, '-=0.6')
        .from('#fall .fall-text small, #fall .fall-text p', { opacity: 0, y: 12, duration: 0.4, stagger: 0.15 })
        .from('#fall .fall-skip', { opacity: 0, duration: 0.3 });
    });
  }

  monthFlip(before: GameState, after: GameState): Promise<void> {
    return new Promise(resolve => {
      const pol = polityOf(after, after.factions[after.player].polity);
      const lmA = lunarOf(before.turn), lmB = lunarOf(Math.min(after.turn, TOTAL_TURNS - 1));
      const yearChanged = lmA.year !== lmB.year;
      const face = (cls: string, lm: ReturnType<typeof lunarOf>, turn: number) => h('div', { class: 'flip-face ' + cls },
        h('small', null, `${eraYear(polityOf(after, after.factions[after.player].polity), turn)}`), h('b', null, monthName(lm)), h('em', null, `公元 ${lm.year}`));
      const el = h('div', { id: 'flip' }, h('div', { class: 'flip-card' }, face('old', lmA, before.turn), face('new', lmB, Math.min(after.turn, TOTAL_TURNS - 1))),
        yearChanged ? h('div', { class: 'flip-year' }, `${ganzhiOf(lmB.year)}年 · ${eraYear(pol, Math.min(after.turn, TOTAL_TURNS - 1))}`) : null);
      $('#app').append(el);
      monthSfx(yearChanged);
      // 简化演出：不翻页，新月份淡入片刻即去
      if (isReduced()) { (el.querySelector('.old') as HTMLElement | null)?.remove(); gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.15, onComplete: () => { setTimeout(() => { el.remove(); resolve(); }, yearChanged ? 700 : 350); } }); return; }
      const tl = gsap.timeline({ onComplete: () => { el.remove(); resolve(); } });
      tl.from(el, { opacity: 0, duration: 0.2 })
        .fromTo('#flip .old', { rotateX: 0 }, { rotateX: -90, duration: 0.45, ease: 'power2.in' })
        .fromTo('#flip .new', { rotateX: 90 }, { rotateX: 0, duration: 0.5, ease: 'back.out(1.6)' })
        .from('#flip .flip-year', { opacity: 0, scale: 1.5, duration: 0.4 }, '-=0.2')
        .to(el, { opacity: 0, y: -20, duration: 0.35, delay: yearChanged ? 0.8 : 0.45 });
    });
  }

  /** 月末地图动效：易主冲击波、交战火光、新围城、本方钱粮飘字 */
  monthFx(before: GameState, after: GameState) {
    const m = this.map;
    const t = before.turn;
    let k = 0;
    const told = new Set(this.splashGroups().map(g => g.lead.node).filter(Boolean) as string[]);
    for (const r of after.reports.filter(x => x.turn === t && x.cat === '易主' && x.node)) {
      const c = after.cities[r.node!];
      const f = after.factions[c?.controller ?? ''];
      if (!c || before.cities[r.node!]?.controller === c.controller || told.has(r.node!)) continue;
      const plan = planNews(after, r);
      m.addFx({ kind: 'capture', node: r.node, color: f?.color ?? '#c8352a', color2: before.factions[before.cities[r.node!]?.controller ?? '']?.color, text: polityOf(after, f?.polity ?? 'none').mark || f?.short || '易', quiet: plan.visual === 'handover', stamp: plan.stamp, dur: 2600, delay: 500 + (k++ % 8) * 260 });
    }
    after.battles.filter(b => b.turn === t && !told.has(b.node)).slice(-12).forEach((b, i) => m.addFx({ kind: 'clash', node: b.node, dur: 1700, delay: 200 + i * 160 }));
    for (const r of after.reports.filter(x => x.turn === t && x.cat === '交涉' && /结盟|停战|议和|和好/.test(x.text) && !/未成|拒/.test(x.text))) {
      const fs = Object.values(after.factions).filter(f => r.text.includes(f.name)).slice(0, 2);
      const node = fs[1]?.capital ?? fs[0]?.capital;
      if (node) m.addFx({ kind: 'treaty', node, color: fs[0]?.color, color2: fs[1]?.color, text: '约', dur: 2600, delay: 700 });
    }
    if (after.battles.some(b => b.turn === t)) setTimeout(distantBattle, 300);
    const me = after.player;
    const lost = Object.keys(after.cities).some(id => before.cities[id]?.controller === me && after.cities[id].controller !== me);
    const won = Object.keys(after.cities).some(id => before.cities[id]?.controller !== me && after.cities[id].controller === me);
    if (lost || won) setTimeout(() => captureSfx(!lost), 650);
    this.musicForState();
    for (const node of Object.keys(after.sieges)) if (!before.sieges[node]) m.addFx({ kind: 'ripple', node, color: '#e0503f', dur: 1600, delay: 900 });
    const cap = after.factions[after.player].capital;
    const b0 = before.cities[cap], a0 = after.cities[cap];
    if (b0 && a0) {
      const ds = a0.silver - b0.silver, dg = a0.grain - b0.grain;
      if (Math.abs(ds) >= 100) m.addFx({ kind: 'float', node: cap, text: `${ds > 0 ? '+' : '−'}${wan(Math.abs(ds))} 两`, color: ds > 0 ? '#bfe6b7' : '#ffb3a6', dur: 1900, delay: 1200 });
      if (Math.abs(dg) >= 100) m.addFx({ kind: 'float', node: cap, text: `${dg > 0 ? '+' : '−'}${wan(Math.abs(dg))} 石`, color: dg > 0 ? '#e8d48a' : '#ffb3a6', dur: 1900, delay: 1500, dy: 18 });
    }
  }

  /** 本方的“家”：治所仍在手中就是治所，否则取兵最多的己方军队或城池所在 */
  homeNode(s = this.s!): string | null {
    const f = s.factions[s.player];
    if (f && s.cities[f.capital]?.controller === s.player) return f.capital;
    const a = Object.values(s.armies).filter(x => x.faction === s.player).sort((x, y) => y.troops - x.troops)[0];
    if (a) return a.location;
    const c = citiesOf(s, s.player).sort((x, y) => y.garrison - x.garrison)[0];
    return c?.id ?? f?.capital ?? null;
  }
  /** 镜头不在本方一带时飞回去（已在画面中间一带就不动） */
  flyHome(force = false) {
    const id = this.homeNode(); if (!id) return false;
    const [x, y] = nodePt(id);
    const m = this.map, d = Math.hypot((x - m.cam.x) * m.cam.z, (y - m.cam.y) * m.cam.z);
    if (!force && d < Math.min(m.w, m.h) * 0.3) return false;
    const z = Math.max(1.8, Math.min(2.4, m.cam.z));
    if (isReduced()) m.focus(id, z); else m.flyTo(id, z);
    return true;
  }

  async endTurn() {
    if (!this.s || this.resolving || this.s.ended) return;
    this.resolving = true;
    const run = ++this.runId;
    const live = () => run === this.runId;
    try { await this.resolveTurn(live); } finally { if (live()) { this.resolving = false; this.renderTop(); } }
  }

  private async resolveTurn(live: () => boolean) {
    if (!this.s) return;
    this.renderDock(null);
    endTurnSfx();
    this.hideRing();
    gsap.fromTo('#btn-next', { scale: 0.9 }, { scale: 1, duration: 0.4, ease: 'back.out(3)' });
    this.toggleMenu(false);
    this.closePanel();
    this.endTarget();
    $('#hint').classList.add('hidden');
    this.renderTop();
    const before = this.s;
    const gen = (await loadTurn()).resolveMonth(before, this.orders);
    const approached = new Set<string>();
    let r = gen.next();
    try {
      while (!r.done) {
        const it = r.value;
        let ans: Answer;
        if (it.type === 'battle') {
          await this.approach(before, it.battle, approached);
          if (!live()) return;
          const res = await (await loadBattle()).playBattle(it.state, it.battle, it.side, this.autoBattle);
          ans = { type: 'battle', result: res.result, manual: res.manual };
        } else ans = { type: 'choice', index: await this.choose(it.choice) };
        if (!live()) return;
        r = gen.next(ans);
      }
    } catch (e) {
      console.error(e);
      const msg = (e as Error).message ?? '';
      this.toast(/dynamically imported module|Importing a module script failed|error loading dynamically/i.test(msg) ? '游戏已更新，请刷新页面后继续（读“自动存档”即可接着玩）' : '结算出错：' + msg, 'close');
      return;
    }
    const from: Record<string, [number, number]> = {};
    for (const a of Object.values(before.armies)) from[a.id] = this.map.shown[a.id] ?? armyPt(a);
    const marchPaths = this.marchPaths(before, r.value.state, approached);
    this.s = r.value.state;
    const issued = this.orders;
    this.orders = [];
    this.map.view.state = this.s;
    const hops = Math.max(0, ...Object.values(marchPaths).map(p => p.length));
    this.map.view.anim = { from, paths: marchPaths, t0: this.map.lastTime, dur: isReduced() ? 500 : Math.min(3200, 1500 + hops * 260) };
    // 行军声：只看本月真在走的本方之军——有骑军在走才用马蹄声，全是水师则不出步声（2026-11-28 复核）
    const movingMine = Object.keys(marchPaths).map(id => this.s!.armies[id]).filter(a => a && topOf(this.s!, a.faction) === topOf(this.s!, this.s!.player));
    if (movingMine.some(a => a.mix.navy < 0.3)) marchSfx(movingMine.some(a => a.mix.cav >= 0.35));
    this.autoSave();
    this.reportTurn = this.s.turn - (this.s.ended ? 0 : 1);
    this.holdPills = true;
    this.renderAll();
    const urgent = this.s.reports.some(x => x.turn === this.reportTurn && x.urgent && (!x.faction || x.faction === this.s!.player));
    if (urgent) alarm(); else chime();
    // 先回到本方一带：本方各军行进、治所钱粮增减都在眼前（之后战报若在别处，会飞过去再回来）
    this.flyHome();
    this.monthFx(before, this.s);
    await this.monthFlip(before, this.s);
    if (!live()) return;
    // 本月覆亡之家（玩家自己覆亡另有结局画面）
    for (const f of Object.values(this.s.factions)) {
      if (f.id === this.s.player || !f.defunct || before.factions[f.id]?.defunct || f.id === 'local' || f.id === 'helan') continue;
      if (f.capital) { if (isReduced()) this.map.focus(f.capital, 1.6); else this.map.flyTo(f.capital, 1.6); }
      await this.fallFx(this.s, f.id);
      if (!live()) return;
    }
    await this.resultFx(before, this.s, issued);
    if (!live()) return;
    // 顶栏关键数字：此刻才从上月滚到本月，并飘出增减
    this.holdPills = false;
    this.renderTop();
    if (!isReduced()) await new Promise(res => setTimeout(res, 900));
    await new Promise(res => setTimeout(res, isReduced() ? 150 : 500));
    if (!live()) return;
    const wantAll = await this.showSplash();
    if (!live() || !this.s) return;
    if (!this.s.ended) await this.showSummary(before, this.s);
    if (!live() || !this.s) return;
    // 新的一月从本方一带开始
    if (!this.s.ended) this.flyHome();
    this.resolving = false;
    this.renderTop();
    $('#report').classList.add('hidden');
    if (wantAll && !this.s.ended) this.toggleReport();
    gsap.fromTo('#btn-report', { scale: 1.4 }, { scale: 1, duration: 0.6, ease: 'elastic.out(1, 0.4)' });
    if (this.hintStep === 2) this.advanceHint(3);
    if (this.s.ended) this.showEnd();
  }

  choose(c: PendingChoice): Promise<number> {
    return new Promise(resolve => {
      this.modalOpener = null;
      const m = clear($('#modal'));
      m.classList.remove('hidden');
      m.onclick = null;
      this.forcedModal = true;   // 史事决断必须作答：Esc、点背景都不关
      const opts = h('div', { class: 'opts' });
      c.options.forEach((o, i) => opts.append(h('button', { class: 'opt' + (o.disabled ? ' off' : ''), 'data-choice': i, disabled: o.disabled ? true : undefined, onclick: () => { if (o.disabled) return; this.closeModal(); resolve(i); } },
        h('span', { class: 'num' }, String(i + 1)), h('div', null, h('b', null, o.label), h('small', null, o.desc), o.disabled ? h('small', { class: 'opt-why' }, ic('close'), o.disabled) : null))));
      if (c.tone) eventSfx(c.tone); else choiceSfx();
      const sc = this.eventScene(c.title, c.text);
      m.append(h('div', { class: 'dialog hud', role: 'dialog' }, scene(sc.kind, sc.opts).el,
        h('div', { class: 'dh' }, h('div', { class: 'emb' }, ic('event')), h('div', null, h('h2', null, c.title), h('small', null, `${c.eventId.startsWith('inc:') ? '时事' : c.eventId === 'succession' ? '继统' : '史事'} · ${this.s?.factions[this.s.player]?.name ?? ''}决断`))),
        h('div', { class: 'db' }, h('div', { class: 'lead' }, c.text), opts)));
      // 简化演出：淡入即可，不旋转、不逐条滑入（2026-11-28 复核）
      if (isReduced()) gsap.fromTo('#modal .dialog', { opacity: 0 }, { opacity: 1, duration: 0.15 });
      else {
        gsap.fromTo('#modal .dialog', { scale: 0.85, opacity: 0, rotateX: 20 }, { scale: 1, opacity: 1, rotateX: 0, duration: 0.45, ease: 'back.out(1.6)' });
        gsap.killTweensOf('#modal .opt');
        gsap.fromTo('#modal .opt', { opacity: 0, x: -30 }, { opacity: 1, x: 0, y: 0, duration: 0.35, stagger: 0.1, delay: 0.2, ease: 'power3.out' });
      }
      requestAnimationFrame(() => ($('#modal .opt') as HTMLElement | null)?.focus({ preventScroll: true }));
    });
  }

  /** 史事配图：按标题与正文判断是议和、城破、交兵、即位、亡故、灾荒、出征还是朝议；提到的势力作对方 */
  eventScene(title: string, text: string): { kind: SceneKind; opts: SceneOpts } {
    const s = this.s!, all = title + text;
    const named = Object.values(s.factions).filter(f => f.id !== s.player && !f.defunct && f.id !== 'local' && (all.includes(f.name) || all.includes(f.short + '军') || (f.short.length > 1 && all.includes(f.short))));
    // 正文提到的人物也算：多铎在则清军，史可法在则弘光
    for (const c of Object.values(s.chars)) if (c.name.length >= 2 && all.includes(c.name) && c.faction !== s.player && s.factions[c.faction] && !named.includes(s.factions[c.faction]) && c.faction !== 'local') named.push(s.factions[c.faction]);
    named.sort((x, y) => (all.indexOf(x.short) < 0 ? 999 : all.indexOf(x.short)) - (all.indexOf(y.short) < 0 ? 999 : all.indexOf(y.short)));
    const foe = named[0]?.id ?? (/清/.test(all) && s.player !== 'qing' ? 'qing' : /顺|李自成/.test(all) && s.player !== 'shun' ? 'shun' : undefined);
    const me = this.party(s.player), other = this.party(foe);
    const T = (re: RegExp) => re.test(title) || re.test(text.slice(0, 60));
    // 先看标题：时事（灾异、索饷、来投……）与死丧按标题定景，免得正文里的“城”“渡河”把丧事画成攻城
    const H = (re: RegExp) => re.test(title);
    const kind: SceneKind =
      H(/殉|卒|死|崩|殒|蒙难|殁/) ? 'death' :
      H(/水患|旱灾|蝗灾|时疫|人心涣散|大火|疫病|灾/) ? 'disaster' :
      H(/秋稔|商舶|捐输|屯田|丰/) ? 'econ' :
      H(/乡勇|工匠|逃兵/) ? 'recruit' :
      H(/来投|投效|贤士/) ? 'appoint' :
      H(/贪墨/) ? 'prison' :
      H(/索饷|哗|盗起/) ? 'war' :
      H(/谍报|集兵|内讧/) ? 'march' :
      H(/失和|流言|掌权|三案/) ? 'court' :
      T(/议和|致书|和议|联明|联合|受封|招抚|款/) ? 'parley' :
      T(/降|开城|献城|反正/) ? 'surrender' :
      T(/破|陷|屠|围|城|之战|之役|入滇|渡|攻|南下|北伐|东征/) ? 'siege' :
      T(/即位|监国|建国|亲政|登基|称帝/) ? 'throne' :
      T(/殉|卒|死|崩|殒|蒙难|殁/) ? 'death' :
      T(/饥|灾|疫|旱|蝗|迁界|流民|扰民/) ? 'disaster' :
      T(/剃发/) ? 'court' :
      T(/战|兵|军|镇|清君侧/) ? 'battle' : 'court';
    const third = named[1] ? this.party(named[1].id) : me;
    const att = kind === 'siege' || kind === 'battle' ? other : me, def = kind === 'siege' || kind === 'battle' ? third : other;
    return { kind, opts: { a: att, b: def, seed: s.turn + title.length } };
  }

  warnedVolatile = false;

  /* ================= 开局三步（目标追踪） ================= */
  showHint() {
    const el = $('#hint');
    if (!this.s || this.hintStep >= 3) { el.classList.add('hidden'); this.map.view.beacon = null; return; }
    const cap = this.s.factions[this.s.player].capital;
    const steps: [string, string][] = [['city', `点你的都城：${nodeName(cap)}`], ['policy', '下一道命令'], ['next', '结束本月']];
    clear(el);
    el.className = 'hud';
    el.append(h('div', { class: 'q-h' }, ic('goal'), h('b', null, '开局三步'), h('button', { class: 'q-x', 'aria-label': '不再提示', 'data-tip': '不再提示', onclick: () => { this.hintStep = 9; try { localStorage.setItem(HINT_KEY, '9'); } catch { /* ignore */ } this.showHint(); this.renderTop(); } }, ic('close'))));
    steps.forEach(([icon, text], i) => el.append(h('div', { class: 'q-step' + (i < this.hintStep ? ' done' : i === this.hintStep ? ' now' : '') }, h('i', { class: 'q-box' }, i < this.hintStep ? ic('ok') : String(i + 1)), ic(icon), h('span', null, text))));
    el.classList.remove('hidden');
    this.map.view.beacon = this.hintStep === 0 ? cap : null;
    gsap.from('#hint .q-step.now', { x: -10, opacity: 0.3, duration: 0.4 });
  }
  /** 完成一步：打勾、下一步 */
  advanceHint(to: number) {
    if (this.hintStep >= to || this.hintStep >= 9) return;
    this.hintStep = to;
    successSfx();
    if (to >= 3) {
      try { localStorage.setItem(HINT_KEY, '9'); } catch { /* ignore */ }
      const el = $('#hint');
      this.map.view.beacon = null;
      clear(el).append(h('div', { class: 'q-done' }, ic('winner'), h('b', null, '上手了'), h('small', null, '接下来，天下由你')));
      gsap.fromTo(el, { scale: 1.15 }, { scale: 1, duration: 0.4, ease: 'back.out(2)' });
      setTimeout(() => gsap.to(el, { opacity: 0, duration: 0.5, onComplete: () => { el.classList.add('hidden'); el.style.opacity = ''; } }), 2600);
      this.hintStep = 9;
      return;
    }
    this.showHint();
    this.renderTop();
  }
}

/* —— 各模块的方法挂到 App 上（规格 A1-2）：方法体里的 this 就是 App —— */
type Mixins = typeof titleScreen & typeof endScreen & typeof tips & typeof mapInput & typeof orderFlow & typeof topbar & typeof cityPanel & typeof armyPanel & typeof dock & typeof cityForms & typeof peopleForms & typeof envoyForms & typeof armyForms & typeof diplomacyDialog & typeof peopleDialog & typeof savesDialog & typeof miscDialog;
export interface App extends Mixins {}
Object.assign(App.prototype, titleScreen, endScreen, tips, mapInput, orderFlow, topbar, cityPanel, armyPanel, dock, cityForms, peopleForms, envoyForms, armyForms, diplomacyDialog, peopleDialog, savesDialog, miscDialog);
