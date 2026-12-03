/* 按需加载的分包（规格 A4-6）：战斗画面、月末结算（含电脑势力与史事）、人物肖像与情景画不进首屏。
 * 首屏一画好就在空闲时预取：开局前多半已到手；新版上线后，已打开的旧页面也不必再去取已删掉的旧分包。 */
import type * as TurnMod from '../core/turn';
import type { GameState } from '../core/types';
import type * as PortraitMod from './portrait';
import type * as SceneMod from './scene';
import type * as NewsArtMod from './newsArt';

const once = <T>(f: () => Promise<T>) => { let p: Promise<T> | null = null; return () => (p ??= f().catch(e => { p = null; throw e; })); };

let turnMod: typeof TurnMod | null = null;
export const loadTurn = once(() => import('../core/turn').then(m => (turnMod = m)));
export const loadBattle = once(() => import('./battle'));

/* 肖像与情景画：同步取用。分包随首屏空闲预取，进到局中时已到手；万一未到，先给空白，不报错 */
let art: { portrait: typeof PortraitMod.portrait; scene: typeof SceneMod.scene; newsArt: typeof NewsArtMod.newsArt } | null = null;
export const loadArt = once(() => Promise.all([import('./portrait'), import('./scene'), import('./newsArt')])
  .then(([p, sc, n]) => (art = { portrait: p.portrait, scene: sc.scene, newsArt: n.newsArt })));
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
export const portrait: typeof PortraitMod.portrait = (...a) => art ? art.portrait(...a) : BLANK;
export const scene: typeof SceneMod.scene = (...a) => art ? art.scene(...a) : { el: document.createElement('div'), stop() {}, play() {}, pause() {} };
export const newsArt: typeof NewsArtMod.newsArt = () => art ? art.newsArt() : { el: document.createElement('div'), show() {}, stop() {} };

/** 统一进度（同步）：结算分包到手前给保守值，分包随首屏预取，开局后即可用 */
export function unificationProgress(s: GameState, f = s.player): ReturnType<typeof TurnMod.unificationProgress> {
  return turnMod ? turnMod.unificationProgress(s, f) : { held: 0, total: 1, rivals: [] };
}

if (typeof window !== 'undefined') {
  const idle = (window as any).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 1200));
  idle(() => { void loadTurn().catch(() => {}); void loadArt().catch(() => {}); void loadBattle().catch(() => {}); }, { timeout: 2000 });
}
