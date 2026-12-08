/* 界面主控：游戏式 HUD。图标 + 大数字 + 短标签，细节点开才看。 */
import type { GameState, Order, NodeId } from '../core/types';
import { MapRenderer, nodePt } from '../render/map';
import { h, $, clear } from './dom';
import gsap from 'gsap';
gsap.config({ nullTargetWarn: false });   // 弹窗里某类元素没有时，入场动画安静跳过
import { setScene, setIntensity, audioState, denySfx } from './audio';
import { dangerOf, eraOf } from './musicTheory';
import { portrait, newsArt, scene, loadBattle } from './lazy';
import type { SceneKind, SceneOpts } from './scene';
import { lunarOf } from '../core/calendar';
import { friendly, nodeName } from '../core/state';
import { orderBudget } from '../core/orders';
import { browserKV, type AppKV } from './storage';
import type { Ctx } from './ctx';
import { yangzhouSiegeState } from '../data/presets';
import { createGame } from '../data/scenario1644';
import type { LensId } from '../render/lens';
import { isCoastal, ic } from './common';
import { legacyDone, tutFor } from './onboard';
import { toggleFullscreen, onFsChange, isFullscreen } from './fullscreen';
import { titleScreen, closePick } from './screens/title';
import { endScreen } from './screens/end';
import { tips } from './tips';
import { mapInput } from './input/mapInput';
import { trackInput } from './input/bind';
import { watchLayout } from './layout/tier';
import { applyShell, bindDrawers, bindOverlays } from './layout/shell';
import { mountRotate } from './layout/rotate';
import { floorFonts } from './layout/fontFloor';
import { watchEco } from './layout/autoEco';
import { setPref } from './prefs';
import { installBack } from './input/back';
import { orderFlow } from './flow/orders';
import { topbar } from './panels/topbar';
import { cityPanel } from './panels/city';
import { armyPanel } from './panels/army';
import { dock } from './panels/dock';
import { savesDialog } from './dialogs/saves';
import { miscDialog } from './dialogs/misc';
import { reportPanel } from './panels/report';
import { newsFx } from './fx/news';
import { turnFlow } from './flow/turn';
import { hintFlow } from './flow/hint';
import { remindA2HS } from './flow/remind';
import type * as Lazy from './lazyDialogs';
import { deferMethods } from './deferred';
export { ic, face, splitReport } from './common';

export class App implements Ctx {
  s: GameState | null = null;
  orders: Order[] = [];
  map: MapRenderer;
  /** 存档存储：main.ts 先给 localStorage，双写校对完换成 localStorage + IndexedDB（C2-1） */
  kv: AppKV;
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
  /** 首令—结果闭环是否走通（第四步时记下，八步走完时一并存） */
  hintLoop = false;
  /** 第四步要回看的那座城：本月首令见效之处；空过首月则为 null（改看都城账目） */
  hintHit: string | null = null;
  targetCb: ((node: NodeId) => void) | null = null;
  /** 选目标时可否点敌军（出征、进攻：点敌军即开赴其所在截击） */
  targetArmy: ((foe: string) => void) | null = null;
  /** 选目标的用途：行军（默认）或改粮台（悬停提示改写支粮之数与谁家出钱） */
  targetMode: 'march' | 'supply' = 'march';

  /** opts.title 为假时不立即画标题页（main.ts 等存档双写校对完再画，“继续”才读得到补回的存档） */
  constructor(kv: AppKV = browserKV(), opts: { title?: boolean } = {}) {
    this.kv = kv;
    const canvas = $('#map') as HTMLCanvasElement;
    this.map = new MapRenderer(canvas);
    this.map.resize();
    window.addEventListener('resize', () => { this.map.resize(); this.map.clamp(); });
    // 顶栏占一行、地图从顶栏下沿开始；标题画面顶栏为空，地图铺满。两种高度之间切换时画布要跟着重设
    let sized = false;
    new ResizeObserver(() => { if (!sized) { sized = true; return; } this.map.resize(); this.map.clamp(); }).observe(this.map.canvas);
    // 系统手势退出全屏也要把按钮图标改回来（顶栏重画，地图控件栈里那枚单独换图标）
    onFsChange(() => {
      const b = $('#map-full');
      if (b) { const on = isFullscreen(); clear(b).append(ic(on ? 'shrink' : 'expand')); b.setAttribute('aria-label', on ? '退出全屏' : '全屏'); b.dataset.tip = on ? '退出全屏' : '全屏'; }
      if (this.s) this.renderTop();
    });
    trackInput(); watchLayout(t => applyShell(t));   // 输入方式与布局档位（规格 A2-8、A3）
    // 平板：左右抽屉互斥、横滑收起；竖屏提示横过来（规格 D1-2、D1-3）
    bindDrawers({ city: () => this.closePanel(), report: () => $('#report').classList.add('hidden'), armybar: () => this.foldArmyBar(true) });
    // 手机：同一时间只开一个抽屉或弹层（规格 E1-1）
    bindOverlays({ city: () => this.closePanel(), report: () => $('#report').classList.add('hidden'), armybar: () => this.foldArmyBar(true), menu: () => this.toggleMenu(false),
      legend: () => this.toggleLegend(false), orders: () => { $('#orders').classList.remove('open'); if (this.s) this.renderTop(); }, res: () => { this.resOpen = false; if (this.s) this.renderTop(); }, hint: () => $('#hint').classList.remove('open') });
    mountRotate($('#app'));
    floorFonts();   // 平板、手机字号下限 12px（D1-7、E1-4）
    this.bindMap(canvas);
    // 钱粮图层与城池账页同看排令之后的预计数
    this.map.econSource = () => (this.s && this.orders.length && !this.resolving ? this.proj() : null);
    window.addEventListener('keydown', e => this.onKey(e));
    this.hintStep = legacyDone() ? 9 : 0;
    // 战斗画面铺满全屏时地图被挡住，不必重画；地图按需渲染（A4-1），页面在后台时停掉循环（A4-5）
    const battle = $('#battle');
    let raf = 0;
    // 手机、平板持续掉帧或内存不足 4GB：自动切节能画质并提示一次（规格 E5-2）
    const ecoFeed = watchEco(why => { setPref('quality', 'eco'); this.toast(`画质已切到“节能”（${why}）· 可在设置里改回`, 'admin'); });
    let lastT = 0;
    const loop = (t: number) => { if (battle.classList.contains('hidden')) { if (this.map.tick(t)) this.placeRing(); } else this.map.lastTime = t; if (lastT) ecoFeed(t - lastT); lastT = t; raf = document.hidden ? 0 : requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !raf) { this.map.invalidate(); lastT = 0; raf = requestAnimationFrame(loop); } });
    this.bindTips();
    document.addEventListener('contextmenu', e => { if (!(e.target as HTMLElement).closest('input, textarea')) e.preventDefault(); });
    document.addEventListener('pointerdown', e => { if (!$('#menu').classList.contains('hidden') && !(e.target as HTMLElement).closest('#menu, #btn-menu')) this.toggleMenu(false); });
    if (opts.title !== false) this.showTitle();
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
      // 与真实入口（resolveTurn）一致：开战前收起城池抽屉、军情、菜单，手机上一次只留一个弹层（E-V2）
      this.closePanel(); this.toggleMenu(false); $('#report').classList.add('hidden'); this.foldArmyBar(true);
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
    closePick();   // 撤掉选势力页的 inert 与 Tab 监听，不只是删节点（2026-12-06 代码审查 2.2）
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
    // 教学进度绑定本局（剧本 + 势力 + 种子）：同一开局刷新后接着走，换档不沿用（方案 4.3、8.4）
    const tut = tutFor(state, fresh);
    this.hintStep = tut.step; this.hintHit = tut.hit ?? null;
    if (fresh) {
      void this.playIntro().then(() => { if (this.s === state) this.showHint(); });
    } else {
      this.showHint();   // 读档换局：按当前势力重画开局提示（或收起）
      if (state.reports.some(r => r.turn === state.turn - (state.ended ? 0 : 1))) { this.reportTurn = state.turn - (state.ended ? 0 : 1); this.openReport(); }
    }
    if (fresh) this.autoSave();
    remindA2HS();   // iOS 浏览器首次进入地图：提示添加到主屏幕（C2-4）
    installBack(this);   // 安卓“返回”依次关闭弹层（D2-7）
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
  /** 网页全屏（2026-12-06 玩家提议）：不支持的浏览器（iPhone Safari）引导从主屏打开 */
  async toggleFull() {
    const r = await toggleFullscreen();
    if (r === 'unsupported') { this.toast('此浏览器不支持网页全屏。iPhone 点“分享 → 添加到主屏幕”，从主屏打开即是全屏', 'info', 'alert'); remindA2HS(); }
    else if (r === 'failed') this.toast('没能进入全屏，可用浏览器自带的全屏，或添加到主屏幕后打开', 'info', 'alert');
    else this.toast(r === 'on' ? '已全屏 · 再点一次退出' : '已退出全屏', r === 'on' ? 'expand' : 'shrink');
    if (this.s) this.renderTop();
  }

  toast(text: string, icon = 'info', kind?: 'alert') {
    if (icon === 'close') denySfx();
    const el = h('div', { class: 'hud' + (kind ? ' ' + kind : ''), role: kind === 'alert' ? 'alert' : 'status' }, ic(icon), text);
    $('#toast').append(el);
    gsap.from(el, { y: -16, opacity: 0, scale: 0.9, duration: 0.3, ease: 'back.out(2)' });
    setTimeout(() => el.remove(), kind === 'alert' ? 3700 : 3300);
  }

  /* Ctx 接口（A1-4）：面板与表单经由这几个名字下令、取数 */
  issue(o: Order) { this.addOrder(o); }
  revoke(id: string) { this.removeOrder(id); }
  select(node: string) { this.selectNode(node); }
  refresh() { this.renderAll(); }
  renderAll() { this.renderTop(); this.renderOrders(); this.refreshPanel(); this.updatePlanned(); this.renderArmyBar(); this.renderLens(); }

  /** 地图图层：顶栏里三枚分段按钮，位置固定、不随右侧弹窗移动；敌我、钱粮两层在按钮下方垂一条图例横签（向左展开，不压右侧弹窗）；L 键轮换 */
  lensBox?: HTMLElement;
  get lensEl() { return this.lensBox ??= $('#lens'); }
  lens: LensId = (() => { try { const v = localStorage.getItem('nanming:lens'); return v === 'war' || v === 'econ' ? v : 'faction'; } catch { return 'faction'; } })();

  /** 月末结算期间按住顶栏旧数 */
  holdPills = false;
  /** 手机顶栏的完整资源条是否展开（规格 E2-1） */
  resOpen = false;
  /** 下一张弹窗的“返回”去处（手机“列表 → 详情”两步，规格 E2-8）；不给则返回即关闭 */
  backNext: (() => void) | undefined;

  /* ================= 城池卡 ================= */
  selectNode(id: string) {
    if (this.map.view.selected !== id) this.cityTab = 'main';
    this.map.view.selected = id;
    this.map.view.selectedArmy = null;
    this.renderCity(id);
    if (this.hintStep === 0 && id === this.s!.factions[this.s!.player].capital) this.advanceHint(1);
    // 第四步：打开结果之城的账目页，看到红框与来由后才算完成，不只是点开城市概况。
    else if (this.hintStep === 3 && id === (this.hintHit ?? this.homeNode())) { this.cityTab = 'ledger'; this.renderCity(id); }
  }
  closePanel() { $('#panel').classList.add('hidden'); this.renderDock(null); this.map.view.selected = null; this.map.view.selectedArmy = null; this.hideRing(); this.renderArmyBar(); }

  /** 面板数字上次显示的值：再显示时从旧值滚到新值，看得出变化的过程 */
  lastNums: Record<string, number> = {};

  modalOpener: HTMLElement | null = null;
  /** 弹窗打开时把背景设为 inert 的还原函数（2026-12-05 UI 专项审查 5.2） */
  modalUndo: (() => void) | null = null;
  forcedModal = false;
  /** 下一个弹窗顶部的小场景（null 为不画） */
  sceneNext: { kind: SceneKind; opts?: SceneOpts } | null | undefined = undefined;
  /** 弹窗关闭时回调一次（本月得失卡用来等玩家看完） */
  modalDone?: () => void;

  /** 战报播放偏好：all 择要播放；major 只播与我方相关的要紧事（易主、急报） */
  newsMode: 'all' | 'major' = (() => { try { return localStorage.getItem('nanming:news') === 'major' ? 'major' : 'all'; } catch { return 'all'; } })();
  /** 本月得失卡上点了“要事”：新的一月开始时飞到这座城（2026-12-04 独立审查） */
  summaryGo: string | null = null;
  /** 存储不可用的提醒只说一次 */
  warnedVolatile = false;
  /** 已提醒过「数据库写不进、只留浏览器存储一份」（A9） */
  warnedIdb = false;
}

/* —— 各模块的方法挂到 App 上（规格 A1-2）：方法体里的 this 就是 App —— */
type Mixins = typeof titleScreen & typeof endScreen & typeof tips & typeof mapInput & typeof orderFlow & typeof topbar & typeof cityPanel & typeof armyPanel & typeof dock & typeof savesDialog & typeof miscDialog & typeof reportPanel & typeof newsFx & typeof turnFlow & typeof hintFlow;
type LazyMix = typeof Lazy.cityForms & typeof Lazy.peopleForms & typeof Lazy.envoyForms & typeof Lazy.armyForms & typeof Lazy.diplomacyDialog & typeof Lazy.peopleDialog;
export interface App extends Mixins, LazyMix {}
Object.assign(App.prototype, titleScreen, endScreen, tips, mapInput, orderFlow, topbar, cityPanel, armyPanel, dock, savesDialog, miscDialog, reportPanel, newsFx, turnFlow, hintFlow);
/* 表单与外交、人物弹窗按需加载：先挂占位，首屏空闲时预取（见 deferred.ts） */
const LAZY = ['formPolicy', 'formRaise', 'formTrade', 'formLoan', 'formRecruit', 'formTransfer', 'formDisband', 'formEvacuate',
  'freeChars', 'charPicker', 'traitChips', 'formSeek', 'formAppoint', 'formPersuade', 'formPrisoner', 'formGift', 'formEnvoy', 'formReward',
  'formCommand', 'formReinforce', 'openTransit', 'openDiplomacy', 'openFactions', 'openChars', 'openChar', 'prisonerBtns'] as const satisfies readonly (keyof LazyMix)[];
/** 漏登记的方法会在这里报类型错 */
type Assert<T extends true> = T;
export type LazyComplete = Assert<[Exclude<keyof LazyMix, typeof LAZY[number]>] extends [never] ? true : false>;
export const loadDialogs = deferMethods(App.prototype as any, LAZY, () => import('./lazyDialogs').then(m => Object.values(m)), (app: App) => app.toast('界面载入失败，请刷新页面后继续（读“自动存档”即可接着玩）', 'info', 'alert'));
