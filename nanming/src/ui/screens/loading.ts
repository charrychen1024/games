/* 标题页加载进度（规格 C3-3）：程序、存档到了才有标题页；之后等字体、海岸线、地形图。
 * 2026-12-05 玩家意见：资源没加载完，「开始」应置灰。故加载完成后回调 onReady 放行按钮；
 * 地形取不到时不能把玩家永远挡在门外，超过 MAX_MS 也放行（地图先以纯色底显示）。 */
import { h } from '../dom';

export interface LoadFlags { fonts: boolean; land: boolean; relief: boolean }
export const LOAD_STEPS: [keyof LoadFlags | 'code' | 'saves', string][] = [['code', '程序'], ['saves', '存档'], ['fonts', '字体'], ['land', '海岸'], ['relief', '地形']];

/** 已完成几步、下一步叫什么（全完成时 next 为 null） */
export function loadProgress(f: LoadFlags): { done: number; total: number; next: string | null } {
  const ok = (k: string) => k === 'code' || k === 'saves' || f[k as keyof LoadFlags];
  const done = LOAD_STEPS.filter(([k]) => ok(k)).length;
  return { done, total: LOAD_STEPS.length, next: LOAD_STEPS.find(([k]) => !ok(k))?.[1] ?? null };
}

export const fontsReady = () => { try { return document.fonts.status === 'loaded' && document.fonts.check('16px "Noto Serif SC"', '南明'); } catch { return true; } };

/** 资源是否已到齐：回到标题页时据此直接放行，不再闪一下灰（2026-12-05） */
export const assetsReady = (map: { landReady: boolean; reliefReady: boolean }) => fontsReady() && map.landReady && map.reliefReady;

/** 进度条：每 150ms 看一次，全部完成后淡出并移除；返回元素（已在 DOM 外则自停） */
export const LOAD_MAX_MS = 15000;
export function loadBar(map: { landReady: boolean; reliefReady: boolean }, onReady?: () => void): HTMLElement {
  const t0 = Date.now();
  let fired = false;
  const ready = () => { if (!fired) { fired = true; onReady?.(); } };
  const bar = h('i'), label = h('small');
  const el = h('div', { class: 't-load', id: 'load-bar', role: 'progressbar', 'aria-label': '载入进度' }, h('div', { class: 't-load-bar' }, bar), label);
  const tick = () => {
    const p = loadProgress({ fonts: fontsReady(), land: map.landReady, relief: map.reliefReady });
    bar.style.width = Math.round(p.done / p.total * 100) + '%';
    el.setAttribute('aria-valuenow', String(p.done)); el.setAttribute('aria-valuemax', String(p.total));
    label.textContent = p.next ? `载入${p.next} ${p.done}/${p.total}` : '载入完成';
    if (!p.next) { ready(); el.classList.add('done'); el.dataset.done = '1'; setTimeout(() => el.remove(), 700); return; }
    if (Date.now() - t0 > LOAD_MAX_MS) { ready(); label.textContent = '地形未能载入，可先开始'; el.classList.add('done'); el.dataset.done = '1'; setTimeout(() => el.remove(), 1200); return; }
    setTimeout(() => { if (el.isConnected || !el.dataset.started) { el.dataset.started = '1'; tick(); } }, 150);
  };
  tick();
  return el;
}
