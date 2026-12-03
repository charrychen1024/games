/* 设置（规格 C6-1）：画质、字号、战斗默认方式。存本地，与存档分开（键 nanming:settings）。
 * 音量与演出沿用各自原有的键（audio.ts、motion.ts），设置面板一并管理。启动时 applyPrefs 一次。 */
import { setQuality, type Quality } from '../render/quality';

export type FontSize = 'normal' | 'large';
export type BattleMode = 'ask' | 'auto';
export interface Prefs { quality: Quality; font: FontSize; battle: BattleMode }
export const PREFS_KEY = 'nanming:settings';
export const DEFAULT_PREFS: Prefs = { quality: 'standard', font: 'normal', battle: 'ask' };
/** 字号“大”：根上的 class 与缩放变量；平板、手机的细节由 D、E 完善 */
export const FONT_SCALE: Record<FontSize, number> = { normal: 1, large: 1.15 };

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const ls = (): Store | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** 读设置：缺项、坏值一律回到默认 */
export function loadPrefs(store: Store | null = ls()): Prefs {
  let raw: Partial<Prefs> = {};
  try { raw = JSON.parse(store?.getItem(PREFS_KEY) ?? '{}') ?? {}; } catch { /* 坏了用默认 */ }
  return {
    quality: raw.quality === 'eco' ? 'eco' : 'standard',
    font: raw.font === 'large' ? 'large' : 'normal',
    battle: raw.battle === 'auto' ? 'auto' : 'ask',
  };
}

export function savePrefs(p: Prefs, store: Store | null = ls()) {
  try { store?.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* 只在本次有效 */ }
}

/** 网址带 ?quality= 时以网址为准（测量工具用） */
const urlQuality = () => { try { return new URLSearchParams(location.search).has('quality'); } catch { return false; } };

/** 把设置用到页面上：画质、字号；战斗方式由 App 读 battle 字段 */
export function applyPrefs(p: Prefs, root: HTMLElement | undefined = globalThis.document?.documentElement) {
  if (!urlQuality()) setQuality(p.quality);
  if (root) {
    root.classList.toggle('font-large', p.font === 'large');
    root.style.setProperty('--ui-font-scale', String(FONT_SCALE[p.font]));
  }
}

/** 改一项并存下、立即生效 */
export function setPref<K extends keyof Prefs>(k: K, v: Prefs[K], store: Store | null = ls()): Prefs {
  const p = { ...loadPrefs(store), [k]: v };
  savePrefs(p, store);
  applyPrefs(p);
  return p;
}
