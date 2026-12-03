/* 出错处理（规格 C6-2、C6-3）：全局捕获未处理的错误，弹一张短提示卡（导出存档、复制错误信息），游戏照常运行；
 * 本地留最近 20 条记录，“关于”里可查看、复制。不上传任何数据。 */
import type { KV } from '../core/save';
import { h, $ } from './dom';
import { ic } from './common';
import { versionLabel } from './version';

export interface ErrRec { at: string; msg: string; stack?: string; ver: string; where?: string }
export const ERR_KEY = 'errors';
export const ERR_MAX = 20;

/** 浏览器自己报的无害提示、扩展插件的错误：不记 */
const NOISE = /ResizeObserver loop|Script error\.?$|^cancel(l)?ed$|AbortError/i;

export function errorLog(kv: KV): ErrRec[] {
  try { const a = JSON.parse(kv.get(ERR_KEY) ?? '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
}

/** 记一条；返回记下的那条（噪声返回 null）。只留最近 ERR_MAX 条 */
export function recordError(kv: KV, e: unknown, where?: string): ErrRec | null {
  const err = e instanceof Error ? e : null;
  const msg = (err ? `${err.name === 'Error' ? '' : err.name + ': '}${err.message}` : typeof e === 'string' ? e : (() => { try { return JSON.stringify(e); } catch { return String(e); } })()) || '未知错误';
  if (NOISE.test(msg)) return null;
  const rec: ErrRec = { at: new Date().toISOString(), msg: msg.slice(0, 500), ver: versionLabel(), ...(err?.stack ? { stack: err.stack.split('\n').slice(0, 8).join('\n').slice(0, 1500) } : {}), ...(where ? { where } : {}) };
  kv.set(ERR_KEY, JSON.stringify([...errorLog(kv), rec].slice(-ERR_MAX)));
  return rec;
}

/** 复制给开发者的文字：版本、浏览器、各条记录 */
export function errorText(recs: ErrRec[], ua = globalThis.navigator?.userAgent ?? ''): string {
  return [`南明 ${versionLabel()}`, ua, ...recs.map(r => `[${r.at}] ${r.ver}${r.where ? ' @' + r.where : ''}\n${r.msg}${r.stack ? '\n' + r.stack : ''}`)].join('\n\n');
}

export async function copyText(t: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(t); return true; } catch { /* 无剪贴板权限：退回选中复制 */ }
  try {
    const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } }, t) as HTMLTextAreaElement;
    document.body.append(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok;
  } catch { return false; }
}

export interface ErrHost { exportAny(): void; toast(text: string, icon?: string, kind?: 'alert'): void }

/** 提示卡：同时只有一张，再出错只加计数 */
export function showErrorCard(host: ErrHost, kv: KV, rec: ErrRec) {
  const old = $('#err-card');
  if (old) { const n = old.querySelector('.err-n')!; n.textContent = `×${(Number(n.textContent?.slice(1)) || 1) + 1}`; return; }
  const el = h('div', { class: 'hud warn', id: 'err-card', role: 'alert', style: { pointerEvents: 'auto' } }, ic('urgent'),
    h('div', { class: 'err-t' }, h('b', null, '出了点小错 '), h('span', { class: 'err-n' }, ''), h('small', null, '游戏可继续；不放心就先导出存档')),
    h('button', { class: 'mini', id: 'err-export', onclick: () => host.exportAny() }, ic('transfer'), '导出存档'),
    h('button', { class: 'mini', id: 'err-copy', onclick: async () => host.toast(await copyText(errorText(errorLog(kv).slice(-5))) ? '错误信息已复制' : '复制失败：可在“关于”里查看', 'info') }, ic('report'), '复制错误'),
    h('button', { class: 'mini', id: 'err-close', 'aria-label': '关闭', onclick: () => el.remove() }, ic('close')));
  el.title = rec.msg;
  ($('#toast') ?? document.body).append(el);
}

let handler: ((e: unknown, where: string) => void) | null = null;
/** 已被界面接住的错误（如月末结算出错）也记一笔、出提示卡 */
export function reportError(e: unknown, where = 'caught') { handler?.(e, where); }

/** 装上全局捕获。NM_testError() 人为抛一个异常（验收 C-V7） */
export function installErrorHandler(host: ErrHost, kv: KV) {
  const on = handler = (e: unknown, where: string) => { const r = recordError(kv, e, where); if (r) { try { showErrorCard(host, kv, r); } catch { /* 提示卡本身出错就算了 */ } } };
  window.addEventListener('error', ev => { if (ev.error || ev.message) on(ev.error ?? ev.message, 'error'); });
  window.addEventListener('unhandledrejection', ev => on(ev.reason, 'promise'));
  (window as any).NM_testError = (msg = '测试异常（NM_testError）') => { setTimeout(() => { throw new Error(msg); }); };
}
