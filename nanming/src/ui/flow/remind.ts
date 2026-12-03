/* 存档提醒（规格 C2-3、C2-4）
 *  · 未获持久存储：每隔 12 个游戏月，在月末提醒一次“导出存档”；可关闭，可“不再提醒”。
 *  · iOS / iPadOS 浏览器里首次进入地图：提示“添加到主屏幕”（主屏幕打开时本地数据不会被自动清除），只提示一次。 */
import { h, $ } from '../dom';
import gsap from 'gsap';
import type { KV } from '../../core/save';
import type { App } from '../app';
import { ic } from '../common';

export const EXPORT_EVERY = 12;
export const REMIND_KEY = 'nanming:remind:export';
export const A2HS_KEY = 'nanming:remind:a2hs';

export interface RemindState { last?: number; never?: boolean }

/** 月末是否该提醒导出：申请到持久存储、或点过“不再提醒”则不提；第一次见到只记下起点；读了更早的档就从那里重新算 */
export function exportRemind(turn: number, st: RemindState, persist: string | null): { due: boolean; next: RemindState } {
  if (st.never || persist === 'granted') return { due: false, next: st };
  if (st.last == null || turn < st.last) return { due: false, next: { ...st, last: turn } };
  if (turn - st.last >= EXPORT_EVERY) return { due: true, next: { ...st, last: turn } };
  return { due: false, next: st };
}

/** 持久存储的申请结果（persist.ts 记在存档存储的 persist 键里） */
export function persistResult(kv: KV): string | null {
  try { return JSON.parse(kv.get('persist') ?? 'null')?.result ?? null; } catch { return null; }
}

/** iPhone、iPad（iPadOS 13 起冒充 Mac，靠多点触控认出）；页面上的 NM_IOS 可覆盖（测试用） */
export function isIOS(ua = globalThis.navigator?.userAgent ?? '', touch = globalThis.navigator?.maxTouchPoints ?? 0): boolean {
  const o = (globalThis as { NM_IOS?: boolean }).NM_IOS;
  if (typeof o === 'boolean') return o;
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1);
}
export function isStandalone(): boolean {
  try { return !!(navigator as { standalone?: boolean }).standalone || matchMedia('(display-mode: standalone)').matches; } catch { return false; }
}

const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* 只在本次有效 */ } };
const readState = (): RemindState => { try { return JSON.parse(read(REMIND_KEY) ?? '{}') ?? {}; } catch { return {}; } };

function card(id: string, icon: string, title: string, sub: string, buttons: HTMLElement[]) {
  $('#' + id)?.remove();
  const el = h('div', { class: 'hud warn remind', id, role: 'status', style: { pointerEvents: 'auto' } }, ic(icon), h('div', { class: 'err-t' }, h('b', null, title), h('small', null, sub)), ...buttons);
  $('#toast').append(el);
  gsap.from(el, { y: -16, opacity: 0, duration: 0.3 });
  return el;
}

/** 月末：该提醒就出一张卡（导出 · 不再提醒 · 关闭） */
export function monthEndRemind(app: App) {
  if (!app.s || app.s.ended) return;
  const r = exportRemind(app.s.turn, readState(), persistResult(app.kv));
  write(REMIND_KEY, JSON.stringify(r.next));
  if (!r.due) return;
  const el = card('remind-export', 'save', '导出一份存档', '浏览器可能清理本地数据，留个文件更稳', [
    h('button', { class: 'mini', id: 'remind-export-go', onclick: () => { app.exportSave(); el.remove(); } }, ic('transfer'), '导出'),
    h('button', { class: 'mini', id: 'remind-export-never', onclick: () => { write(REMIND_KEY, JSON.stringify({ ...readState(), never: true })); el.remove(); } }, '不再提醒'),
    h('button', { class: 'mini', id: 'remind-export-close', 'aria-label': '关闭', onclick: () => el.remove() }, ic('close'))]);
}

/** 首次进入地图：iOS 浏览器里（不是主屏幕打开时）提示添加到主屏幕，只提示一次 */
export function remindA2HS() {
  if (read(A2HS_KEY) || !isIOS() || isStandalone()) return;
  write(A2HS_KEY, '1');
  const el = card('remind-a2hs', 'save', '添加到主屏幕', '点 Safari 的“分享”→“添加到主屏幕”；从主屏幕打开，存档不会被自动清除', [
    h('button', { class: 'mini', id: 'remind-a2hs-ok', onclick: () => el.remove() }, ic('ok'), '知道了')]);
}
