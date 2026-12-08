/* 入幕与教学的本地状态（方案第 4.3、8.4 节）：带版本号，分开记
 *   · 公共序章看过／跳过（老玩家、续档不再播）
 *   · 当前开局的地图教学步骤（绑定剧本 + 势力 + 种子，换档不沿用）
 * 存储被禁用时退回本次会话内存：本次只播一次，刷新后即使再出现也不影响开局。 */
import type { GameState } from '../core/types';
/** 旧版开局提示键（≥4 表示老玩家已完成或关掉过）；新状态与它并存 */
export const HINT_KEY = 'nanming:hint';

export const ONBOARD_KEY = 'nanming:onboard';
export const ONBOARD_V = 1;

export interface TutState { run: string; step: number; loop: boolean; hit?: string | null }
export interface OnboardState { v: number; prologue: '' | 'seen' | 'skipped'; tut?: TutState }

export interface Store { get(k: string): string | null; set(k: string, v: string): boolean }

/** 本次会话的兜底内存（localStorage 不可用时） */
const mem = new Map<string, string>();
export const localStore: Store = {
  get(k) { try { return localStorage.getItem(k); } catch { return mem.get(k) ?? null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { mem.set(k, v); return false; } },
};

const blank = (): OnboardState => ({ v: ONBOARD_V, prologue: '' });

export function readOnboard(st: Store = localStore): OnboardState {
  const raw = st.get(ONBOARD_KEY);
  if (!raw) return blank();
  try {
    const o = JSON.parse(raw) as Partial<OnboardState>;
    const pro = o.prologue === 'seen' || o.prologue === 'skipped' ? o.prologue : '';
    // 版本不同：保留“看过序章”，教学步骤作废（升级只补新步骤，不强制老玩家重看）
    if (o.v !== ONBOARD_V) return { v: ONBOARD_V, prologue: pro };
    const t = o.tut;
    const tut = t && typeof t.run === 'string' && typeof t.step === 'number' ? { run: t.run, step: t.step, loop: !!t.loop, hit: t.hit ?? null } : undefined;
    return { v: ONBOARD_V, prologue: pro, ...(tut ? { tut } : {}) };
  } catch { return blank(); }
}

export function writeOnboard(patch: Partial<OnboardState>, st: Store = localStore): void {
  const next = { ...readOnboard(st), ...patch, v: ONBOARD_V };
  st.set(ONBOARD_KEY, JSON.stringify(next));
}

export const markPrologue = (kind: 'seen' | 'skipped', st: Store = localStore) => writeOnboard({ prologue: kind }, st);

/** 首次战斗短引导：完成或跳过才记；没有完成时下次仍可继续，不与地图八步互相覆盖。 */
export const battleGuideSeen = (st: Store = localStore): boolean => st.get('nanming:battle-guide') === '1';
export const markBattleGuide = (st: Store = localStore): void => { st.set('nanming:battle-guide', '1'); };

/** 开局标识：剧本 + 玩家势力 + 种子 */
export const runKey = (s: Pick<GameState, 'scenario' | 'player' | 'seed'>) => `${s.scenario}|${s.player}|${s.seed}`;

/** 老玩家：以前完成或关掉过开局提示（旧键 nanming:hint ≥ 4） */
export function legacyDone(st: Store = localStore): boolean {
  const v = Number(st.get(HINT_KEY) ?? 0);
  return Number.isFinite(v) && v >= 4;
}

/** 是否已看过公共序章：明确记录、老玩家记录、或本机已有存档（升级前就在玩的人不补播） */
export function prologueSeen(hasSave: boolean, st: Store = localStore): boolean {
  const o = readOnboard(st);
  return !!o.prologue || legacyDone(st) || hasSave;
}

/** 本机是否已有存档（自动档或三个手动栏任一） */
export const hasAnySave = (kv: { get(k: string): string | null }) => ['auto', '1', '2', '3'].some(k => !!kv.get('slot:' + k));

/** 本局的教学步骤：同一开局按记录续；新开局从头；有进展的旧局收起；老玩家不重教 */
export function tutFor(s: GameState, fresh: boolean, st: Store = localStore): TutState {
  const run = runKey(s), o = readOnboard(st);
  if (o.tut?.run === run) return o.tut;
  if (legacyDone(st)) return { run, step: 9, loop: false, hit: null };
  if (!fresh && s.turn > 0) return { run, step: 9, loop: false, hit: null };
  return { run, step: 0, loop: false, hit: null };
}

/** 记下本局教学进度；完成或关掉时同步旧键，老玩家判定与旧版一致 */
export function saveTut(s: GameState, step: number, loop: boolean, hit: string | null = null, st: Store = localStore): void {
  writeOnboard({ tut: { run: runKey(s), step, loop, hit } }, st);
  if (step >= 4) st.set(HINT_KEY, '9');
}
