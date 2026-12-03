/* 存档：带版本号的 JSON。只在月与月之间存档；跨月的行军、围城、交涉都在局势里。 */
import type { GameState } from './types';
import LZ from 'lz-string';
const { compressToUTF16, decompressFromUTF16 } = LZ;

export const SAVE_FORMAT = 'nanming-save';
export const SAVE_VERSION = 1;

export interface SaveFile { format: string; version: number; savedAt: string; label: string; state: GameState }

/** set 返回是否写入成功 */
export interface KV { get(key: string): string | null; set(key: string, value: string): boolean; remove(key: string): void; keys(): string[] }

export function memoryKV(): KV {
  const m = new Map<string, string>();
  return { get: k => m.get(k) ?? null, set: (k, v) => { m.set(k, v); return true; }, remove: k => void m.delete(k), keys: () => [...m.keys()] };
}

/** 浏览器本地存储；不可用时退回内存（隐私模式等），此时 volatile 为真，界面应告知玩家刷新即失 */
export function browserKV(prefix = 'nanming:'): KV & { volatile?: boolean } {
  try {
    const ls = globalThis.localStorage;
    const probe = prefix + '__probe';
    ls.setItem(probe, '1'); ls.removeItem(probe);
    return {
      get: k => { try { return ls.getItem(prefix + k); } catch { return null; } },
      set: (k, v) => { try { ls.setItem(prefix + k, v); return true; } catch { return false; /* 存储已满或被禁用 */ } },
      remove: k => { try { ls.removeItem(prefix + k); } catch { /* ignore */ } },
      keys: () => { try { return Object.keys(ls).filter(k => k.startsWith(prefix)).map(k => k.slice(prefix.length)); } catch { return []; } },
    };
  } catch { return { ...memoryKV(), volatile: true }; }
}

export function serialize(state: GameState, label: string): string {
  const f: SaveFile = { format: SAVE_FORMAT, version: SAVE_VERSION, savedAt: new Date().toISOString(), label, state };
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
  if (f.version > SAVE_VERSION) throw new Error('存档来自更新的版本');
  f = migrate(f);
  if (!f.state || typeof f.state.turn !== 'number' || !f.state.cities) throw new Error('存档内容不完整');
  return f;
}

/** sample：样稿、试玩的续档，与正篇的自动存档分开，免得试一场守城就丢了长期战役的进度 */
export const SLOTS = ['auto', '1', '2', '3', 'sample'] as const;
export type Slot = typeof SLOTS[number];

/** 写入失败返回 false；浏览器存储写入是原子的，失败时旧档原样保留 */
export function saveTo(kv: KV, slot: Slot, state: GameState, label: string): boolean { return kv.set('slot:' + slot, pack(state, label)); }
export function loadFrom(kv: KV, slot: Slot): SaveFile | null {
  const t = kv.get('slot:' + slot);
  if (!t) return null;
  try { return deserialize(t); } catch { return null; }
}
