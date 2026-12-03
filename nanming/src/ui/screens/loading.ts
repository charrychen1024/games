/* 标题页加载进度（规格 C3-3）：程序、存档到了才有标题页；之后等字体、海岸线、地形图。
 * 地形图到之前地图是纯色底，标题照常可点，进度条只是告诉玩家还在载入。 */
import { h } from '../dom';

export interface LoadFlags { fonts: boolean; land: boolean; relief: boolean }
export const LOAD_STEPS: [keyof LoadFlags | 'code' | 'saves', string][] = [['code', '程序'], ['saves', '存档'], ['fonts', '字体'], ['land', '海岸'], ['relief', '地形']];

/** 已完成几步、下一步叫什么（全完成时 next 为 null） */
export function loadProgress(f: LoadFlags): { done: number; total: number; next: string | null } {
  const ok = (k: string) => k === 'code' || k === 'saves' || f[k as keyof LoadFlags];
  const done = LOAD_STEPS.filter(([k]) => ok(k)).length;
  return { done, total: LOAD_STEPS.length, next: LOAD_STEPS.find(([k]) => !ok(k))?.[1] ?? null };
}

const fontsReady = () => { try { return document.fonts.status === 'loaded' && document.fonts.check('16px "Noto Serif SC"', '南明'); } catch { return true; } };

/** 进度条：每 150ms 看一次，全部完成后淡出并移除；返回元素（已在 DOM 外则自停） */
export function loadBar(map: { landReady: boolean; reliefReady: boolean }): HTMLElement {
  const bar = h('i'), label = h('small');
  const el = h('div', { class: 't-load', id: 'load-bar', role: 'progressbar', 'aria-label': '载入进度' }, h('div', { class: 't-load-bar' }, bar), label);
  const tick = () => {
    const p = loadProgress({ fonts: fontsReady(), land: map.landReady, relief: map.reliefReady });
    bar.style.width = Math.round(p.done / p.total * 100) + '%';
    el.setAttribute('aria-valuenow', String(p.done)); el.setAttribute('aria-valuemax', String(p.total));
    label.textContent = p.next ? `载入${p.next} ${p.done}/${p.total}` : '载入完成';
    if (!p.next) { el.classList.add('done'); el.dataset.done = '1'; setTimeout(() => el.remove(), 700); return; }
    setTimeout(() => { if (el.isConnected || !el.dataset.started) { el.dataset.started = '1'; tick(); } }, 150);
  };
  tick();
  return el;
}
