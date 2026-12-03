/* 浏览器存储：把规则核心的 KV 接口接到 localStorage（核心不碰页面，见规格 A1-6） */
import { memoryKV, deserialize, loadFrom, SLOTS, type KV, type Slot, type SaveFile } from '../core/save';

/** 界面用的存档存储：volatile 为真表示刷新即失；settle 为双写存储的“写入落定”（见 persist.ts） */
export type AppKV = KV & { volatile?: boolean; settle?(key: string): Promise<boolean> };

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

/* 全部存档打包成一个文件（规格 C2-6：换域名时旧站“一键导出”、新站“导入存档”） */
export const BUNDLE_FORMAT = 'nanming-saves';
export interface SaveBundle { format: typeof BUNDLE_FORMAT; exportedAt: string; app?: string; slots: Partial<Record<Slot, string>> }

/** 把各槽里存着的原文（已压缩）打包；没有任何存档时返回 null */
export function bundleSaves(kv: KV, app = ''): string | null {
  const slots: SaveBundle['slots'] = {};
  for (const s of SLOTS) { const t = kv.get('slot:' + s); if (t && loadFrom(kv, s)) slots[s] = t; }
  if (!Object.keys(slots).length) return null;
  return JSON.stringify({ format: BUNDLE_FORMAT, exportedAt: new Date().toISOString(), ...(app ? { app } : {}), slots } satisfies SaveBundle);
}

/** 读一个导入的文件：打包文件写回各槽（坏槽跳过），返回写入的槽；单个存档文件返回其内容，由界面直接读入 */
export function importSaveText(kv: KV, text: string): { kind: 'bundle'; slots: Slot[]; failed: Slot[] } | { kind: 'single'; file: SaveFile } {
  let b: SaveBundle | null = null;
  try { const j = JSON.parse(text); if (j && j.format === BUNDLE_FORMAT && j.slots && typeof j.slots === 'object') b = j; } catch { /* 不是打包文件 */ }
  if (!b) return { kind: 'single', file: deserialize(text) };
  const slots: Slot[] = [], failed: Slot[] = [];
  for (const s of SLOTS) {
    const t = b.slots[s];
    if (typeof t !== 'string') continue;
    try { deserialize(t); } catch { failed.push(s); continue; }
    if (kv.set('slot:' + s, t)) slots.push(s); else failed.push(s);
  }
  if (!slots.length && !failed.length) throw new Error('文件里没有存档');
  return { kind: 'bundle', slots, failed };
}
