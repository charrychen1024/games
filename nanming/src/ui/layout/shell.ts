/* 外壳（规格 A3-3、D1、E1）：各面板在档位下是常驻侧栏、抽屉、底部弹层还是全屏，统一在这里决定；面板内容不感知自己放在哪里。
 * wide、desk 为侧栏（原样）；tablet 的城池面板为右侧抽屉、军情为左侧抽屉（规格 D1-2、D1-3）；
 * phone 的城池面板为右侧抽屉、军情全屏、军队栏为左侧抽屉，且同一时间只开一个抽屉或弹层（规格 E1-1、E2）。 */
import type { Tier } from './tier';

export type PanelId = 'city' | 'report' | 'armybar' | 'dock';
export type Form = 'side' | 'drawer' | 'sheet' | 'full';

/** 面板对应的页面元素 */
export const PANEL_EL: Record<PanelId, string> = { city: '#panel', report: '#report', armybar: '#armybar', dock: '#cmddock' };

/** 形态表：D（tablet）、E（phone）改这里。未实现的形态退回侧栏 */
export const FORM_TABLE: Partial<Record<Tier, Partial<Record<PanelId, Form>>>> = {
  tablet: { city: 'drawer', report: 'drawer' },
  phone: { city: 'drawer', report: 'full', armybar: 'drawer' },
};

/** 抽屉靠哪一边：向这一边滑动即收起（平板左右互斥也按这张表） */
export const DRAWER_EDGE: Partial<Record<PanelId, 'left' | 'right'>> = { city: 'right', report: 'left' };
/** 手机上另有军队栏抽屉，靠左 */
const edgeOf = (id: PanelId) => DRAWER_EDGE[id] ?? (id === 'armybar' ? 'left' : 'right');

/** 两侧抽屉不能同时打开的视口宽度（规格 D1-3） */
export const DRAWER_EXCLUSIVE_W = 1200;

/** 滑动收起抽屉的判定（纯函数）：朝抽屉所靠的一边滑过 60px，且横向位移明显大于纵向（不与面板内上下滚动混淆） */
export function swipeCloses(edge: 'left' | 'right', dx: number, dy: number): boolean {
  const along = edge === 'right' ? dx : -dx;
  return along >= 60 && Math.abs(dy) < along * 0.6;
}

/** 打开 opened 时应当收起哪些抽屉（纯函数） */
export function drawersToClose(opened: PanelId, open: PanelId[], tier: Tier, w: number): PanelId[] {
  if (tier !== 'tablet' || w >= DRAWER_EXCLUSIVE_W || !DRAWER_EDGE[opened]) return [];
  return open.filter(p => p !== opened && DRAWER_EDGE[p] && DRAWER_EDGE[p] !== DRAWER_EDGE[opened]);
}

/* ---------- 手机：单一弹层（规格 E1-1） ---------- */

/** 手机上算作“抽屉或弹层”的东西：城池/军队抽屉、军情、军队栏、菜单、图例、本月命令列表、完整资源条、展开的开局三步 */
export type Overlay = 'city' | 'report' | 'armybar' | 'menu' | 'legend' | 'orders' | 'res' | 'hint';
const OVERLAY_OPEN: Record<Overlay, (d: Document) => boolean> = {
  city: d => shown(d, '#panel'), report: d => shown(d, '#report'), menu: d => shown(d, '#menu'), legend: d => shown(d, '#legend'),
  armybar: d => shown(d, '#armybar') && !d.querySelector('#armybar')!.classList.contains('fold'),
  orders: d => !!d.querySelector('#orders.open'), res: d => !!d.querySelector('#topbar.res-open'), hint: d => !!d.querySelector('#hint.open:not(.hidden)'),
};
const OVERLAY_WATCH: Record<Overlay, string> = { city: '#panel', report: '#report', armybar: '#armybar', menu: '#menu', legend: '#legend', orders: '#orders', res: '#topbar', hint: '#hint' };
const shown = (d: Document, sel: string) => { const el = d.querySelector(sel); return !!el && !el.classList.contains('hidden'); };

/** 打开 opened 时应当收起哪些（纯函数）：手机上其余一概收起，其他档位不管 */
export function overlaysToClose(opened: Overlay, open: Overlay[], tier: Tier): Overlay[] {
  return tier === 'phone' ? open.filter(o => o !== opened) : [];
}

/** 地图可见宽度占比（纯函数）：covers 为各遮挡物的 [左, 右]，重叠部分只算一次 */
export function mapShare(w: number, covers: [number, number][]): number {
  const xs = covers.map(([a, b]) => [Math.max(0, a), Math.min(w, b)] as [number, number]).filter(([a, b]) => b > a).sort((p, q) => p[0] - q[0]);
  let hid = 0, end = 0;
  for (const [a, b] of xs) { if (b <= end) continue; hid += b - Math.max(a, end); end = b; }
  return (w - hid) / w;
}

let overlayClosers: Partial<Record<Overlay, () => void>> = {};
/** 手机单一弹层：任一项从关到开时，收起其余各项。closers 为各项的收起方法 */
export function bindOverlays(c: Partial<Record<Overlay, () => void>>, doc: Document = document) {
  overlayClosers = c;
  const W = doc.defaultView as (Window & typeof globalThis) | null;
  if (!W?.MutationObserver) return;
  const all = Object.keys(OVERLAY_OPEN) as Overlay[];
  const was = new Map(all.map(o => [o, OVERLAY_OPEN[o](doc)]));
  const sync = () => {
    const now = new Map(all.map(o => [o, OVERLAY_OPEN[o](doc)]));
    const opened = all.find(o => now.get(o) && !was.get(o));
    for (const o of all) was.set(o, now.get(o)!);
    if (!opened) return;
    for (const o of overlaysToClose(opened, all.filter(x => now.get(x)), tierNow)) { overlayClosers[o]?.(); was.set(o, false); }
  };
  const mo = new W.MutationObserver(sync);
  for (const sel of new Set(Object.values(OVERLAY_WATCH))) { const el = doc.querySelector(sel); if (el) mo.observe(el, { attributes: true, attributeFilter: ['class'] }); }
}

/** 收起面板的方法：由 App 提供（收起城池面板要连带清掉政令台与选中状态，不能只藏元素） */
let closers: Partial<Record<PanelId, () => void>> = {};

/** 形态的挂载接口：给面板元素写 data-form，由样式按形态排布 */
export interface FormImpl { mount(el: HTMLElement, id: PanelId): void; unmount?(el: HTMLElement): void }

const swipeOff = new WeakMap<HTMLElement, () => void>();
/** 触屏横滑收起抽屉：面板内照常上下滚动（touch-action: pan-y），横向手势由这里接 */
function bindSwipe(el: HTMLElement, id: PanelId) {
  let st: { id: number; x: number; y: number } | null = null;
  const down = (e: PointerEvent) => { if (e.pointerType !== 'mouse') st = { id: e.pointerId, x: e.clientX, y: e.clientY }; };
  const up = (e: PointerEvent) => {
    if (!st || e.pointerId !== st.id) return;
    const dx = e.clientX - st.x, dy = e.clientY - st.y; st = null;
    if (swipeCloses((el.dataset.edge as 'left' | 'right') ?? 'right', dx, dy)) closers[id]?.();
  };
  const cancel = () => { st = null; };
  el.addEventListener('pointerdown', down); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', cancel);
  swipeOff.set(el, () => { el.removeEventListener('pointerdown', down); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', cancel); });
}

export const FORMS: Partial<Record<Form, FormImpl>> = {
  side: { mount: el => { el.dataset.form = 'side'; } },
  drawer: {
    mount: (el, id) => { el.dataset.form = 'drawer'; el.dataset.edge = edgeOf(id); bindSwipe(el, id); },
    unmount: el => { swipeOff.get(el)?.(); swipeOff.delete(el); delete el.dataset.edge; },
  },
  full: { mount: el => { el.dataset.form = 'full'; } },
};

export function formOf(panel: PanelId, tier: Tier): Form {
  const f = FORM_TABLE[tier]?.[panel] ?? 'side';
  return FORMS[f] ? f : 'side';
}

let tierNow: Tier = 'wide';

/** 按档位给各面板套上形态 */
export function applyShell(tier: Tier, doc: Document = document) {
  tierNow = tier;
  for (const id of Object.keys(PANEL_EL) as PanelId[]) {
    const el = doc.querySelector<HTMLElement>(PANEL_EL[id]);
    if (!el) continue;
    const f = formOf(id, tier);
    if (el.dataset.form === f) continue;
    if (el.dataset.form) FORMS[el.dataset.form as Form]?.unmount?.(el);
    FORMS[f]!.mount(el, id);
  }
  // 换到窄平板时两侧都开着：留城池面板，收起军情
  enforceExclusive('city', doc);
}

const isOpen = (id: PanelId, doc: Document) => { const el = doc.querySelector<HTMLElement>(PANEL_EL[id]); return !!el && !el.classList.contains('hidden'); };

function enforceExclusive(opened: PanelId, doc: Document) {
  if (!isOpen(opened, doc)) return;
  const open = (Object.keys(PANEL_EL) as PanelId[]).filter(p => isOpen(p, doc));
  for (const p of drawersToClose(opened, open, tierNow, doc.defaultView?.innerWidth ?? 9999)) closers[p]?.();
}

/** 抽屉互斥（规格 D1-3）：面板一打开就检查另一侧；closers 为各面板的收起方法 */
export function bindDrawers(c: Partial<Record<PanelId, () => void>>, doc: Document = document) {
  closers = c;
  const W = doc.defaultView as (Window & typeof globalThis) | null;
  if (!W?.MutationObserver) return;
  for (const id of Object.keys(DRAWER_EDGE) as PanelId[]) {
    const el = doc.querySelector<HTMLElement>(PANEL_EL[id]);
    if (!el) continue;
    let was = isOpen(id, doc);
    new W.MutationObserver(() => { const now = isOpen(id, doc); if (now && !was) enforceExclusive(id, doc); was = now; }).observe(el, { attributes: true, attributeFilter: ['class'] });
  }
  W.addEventListener('resize', () => { if (isOpen('city', doc)) enforceExclusive('city', doc); });
}
