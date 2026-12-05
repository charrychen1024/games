/* 存档：带版本号的 JSON。只在月与月之间存档；跨月的行军、围城、交涉都在局势里。 */
import type { GameState } from './types';
import LZ from 'lz-string';
const { compressToUTF16, decompressFromUTF16 } = LZ;

export const SAVE_FORMAT = 'nanming-save';
export const SAVE_VERSION = 1;

/** app：写入时的游戏版本号（规格 C6-4，只作记录，读档不看） */
export interface SaveFile { format: string; version: number; savedAt: string; label: string; app?: string; state: GameState }

/** 写档附带的信息：界面启动时填入游戏版本号（核心不碰构建，见 src/ui/version.ts） */
export const saveMeta = { app: '' };

/** set 返回是否写入成功 */
export interface KV { get(key: string): string | null; set(key: string, value: string): boolean; remove(key: string): void; keys(): string[] }

export function memoryKV(): KV {
  const m = new Map<string, string>();
  return { get: k => m.get(k) ?? null, set: (k, v) => { m.set(k, v); return true; }, remove: k => void m.delete(k), keys: () => [...m.keys()] };
}

export function serialize(state: GameState, label: string): string {
  const f: SaveFile = { format: SAVE_FORMAT, version: SAVE_VERSION, savedAt: new Date().toISOString(), label, ...(saveMeta.app ? { app: saveMeta.app } : {}), state };
  return JSON.stringify(f);
}

/** 存档用的精简局势：逐笔账目只留近七个月（界面最多回看六个月），玩家命令的账目全留 */
export const LEDGER_KEEP_IN_SAVE = 7;
export function compactState(state: GameState): GameState {
  const min = state.turn - LEDGER_KEEP_IN_SAVE;
  return { ...state, ledger: state.ledger.filter(e => e.turn >= min || e.src.kind === 'order') };
}

/** 槽位里存压缩文本（前缀 LZ1:），旧版未压缩的 JSON 仍可读 */
const PACK = 'LZ1:';
export function pack(state: GameState, label: string): string { return PACK + compressToUTF16(serialize(compactState(state), label)); }

/** 一级迁移：把 version = n 的存档改写成 n + 1 的样子（不必改 version 字段，migrate 会写） */
export type Migration = (f: SaveFile) => SaveFile;
/** 键为旧版本号。SAVE_VERSION 升级时在此补一级，并在 tests/fixtures/saves/ 放一份旧版样本 */
export const MIGRATIONS: Record<number, Migration> = {};

/** 旧档逐级迁移到 to；缺某一级时报错，宁可读不出也不读出半旧的局势 */
export function migrate(f: SaveFile, steps: Record<number, Migration> = MIGRATIONS, to = SAVE_VERSION): SaveFile {
  while (f.version < to) {
    const step = steps[f.version];
    if (!step) throw new Error(`存档版本 ${f.version} 缺少迁移，无法读取`);
    f = { ...step(f), version: f.version + 1 };
  }
  return f;
}

export function deserialize(text: string): SaveFile {
  let f: SaveFile;
  if (text.startsWith(PACK)) text = decompressFromUTF16(text.slice(PACK.length)) ?? '';
  try { f = JSON.parse(text); } catch { throw new Error('存档不是有效的 JSON'); }
  if (!f || f.format !== SAVE_FORMAT) throw new Error('不是南明的存档');
  // 版本号须是数字：旧写法只比大小，字符串或缺失都能蒙混过关（2026-12-05 审查）
  if (typeof f.version !== 'number' || !Number.isFinite(f.version)) throw new Error('存档版本号不对');
  if (f.version > SAVE_VERSION) throw new Error('存档来自更新的版本');
  f = migrate(f);
  // 启动即要用的几块都须在：旧写法只查 turn 与 cities，cities 为字符串、缺 factions 也放行，读档后界面立刻抛错
  const st = f.state as GameState | undefined;
  const obj = (x: unknown) => !!x && typeof x === 'object' && !Array.isArray(x);
  if (!st || !Number.isFinite(st.turn) || st.turn < 0 || !obj(st.cities) || !obj(st.factions) || !obj(st.chars) || !obj(st.armies))
    throw new Error('存档内容不完整');
  if (st.ledger !== undefined && !Array.isArray(st.ledger)) throw new Error('存档内容不完整');
  if (st.reports !== undefined && !Array.isArray(st.reports)) throw new Error('存档内容不完整');
  if (!st.factions[st.player]) throw new Error('存档里没有玩家势力');
  return f;
}

/** sample：样稿、试玩的续档，与正篇的自动存档分开，免得试一场守城就丢了长期战役的进度 */
export const SLOTS = ['auto', '1', '2', '3', 'sample'] as const;
export type Slot = typeof SLOTS[number];

/** 写入失败返回 false；浏览器存储写入是原子的，失败时旧档原样保留 */
export function saveTo(kv: KV, slot: Slot, state: GameState, label: string): boolean { return kv.set('slot:' + slot, pack(state, label)); }
/** 只清空一个手动槽；自动档与样稿续档不提供删除入口，避免误伤正在进行的局面 */
export function removeManual(kv: KV, slot: Slot): boolean {
  if (slot === 'auto' || slot === 'sample') return false;
  kv.remove('slot:' + slot);
  return true;
}
/** 等单栏删除在两处落定；失败时由双写存储回退旧档，界面不得宣称删除成功 */
export async function removeManualSettled(kv: KV & { settle?(key: string): Promise<boolean> }, slot: Slot): Promise<boolean> {
  if (!removeManual(kv, slot)) return false;
  return kv.settle ? kv.settle('slot:' + slot) : true;
}
export function loadFrom(kv: KV, slot: Slot): SaveFile | null {
  const t = kv.get('slot:' + slot);
  if (!t) return null;
  try { return deserialize(t); } catch { return null; }
}
