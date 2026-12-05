/* 浏览器存储：把规则核心的 KV 接口接到 localStorage（核心不碰页面，见规格 A1-6） */
import { memoryKV, deserialize, SLOTS, type KV, type Slot, type SaveFile } from '../core/save';

/** 界面用的存档存储：volatile 为真表示刷新即失；settle 为双写存储的“写入落定”（见 persist.ts） */
export type AppKV = KV & { volatile?: boolean; settle?(key: string): Promise<boolean>; regressed?: string[];
  /** IndexedDB 最近一次写入的异常（2026-12-05 审查 A9）：长期失败要告知玩家，不能静默退化成单写 */
  lastError?: unknown;
  /** 把排队的写入尽量发出去（关页、切后台时调） */
  flush?(): Promise<void> };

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
  // 读不出的槽也一并带走原文：损坏的存档至少还能换台机器抢救，不能连导出通道都堵死（2026-12-05 审查）
  for (const s of SLOTS) { const t = kv.get('slot:' + s); if (t) slots[s] = t; }
  if (!Object.keys(slots).length) return null;
  return JSON.stringify({ format: BUNDLE_FORMAT, exportedAt: new Date().toISOString(), ...(app ? { app } : {}), slots } satisfies SaveBundle);
}

/** 打包文件里会覆盖到哪些槽（供界面先问一声，2026-12-05 审查：导入直接盖掉长局，零确认） */
export function bundleSlots(text: string): Slot[] | null {
  try {
    const j = JSON.parse(text);
    if (!j || j.format !== BUNDLE_FORMAT || !j.slots || typeof j.slots !== 'object') return null;
    return SLOTS.filter(s => typeof j.slots[s] === 'string');
  } catch { return null; }
}

/** 读一个导入的文件：打包文件写回各槽（坏槽跳过），返回写入的槽；单个存档文件返回其内容，由界面直接读入。
 *  逐槽等两处落定后才算成功——旧写法只看 kv.set 的返回值，落盘失败仍报「已导入」（2026-12-05 审查） */
export async function importSaveText(kv: AppKV, text: string): Promise<{ kind: 'bundle'; slots: Slot[]; failed: Slot[] } | { kind: 'single'; file: SaveFile }> {
  const list = bundleSlots(text);
  if (!list) return { kind: 'single', file: deserialize(text) };
  const b = JSON.parse(text) as SaveBundle;
  const slots: Slot[] = [], failed: Slot[] = [];
  for (const s of list) {
    const t = b.slots[s]!;
    try { deserialize(t); } catch { failed.push(s); continue; }
    const key = 'slot:' + s;
    if (!kv.set(key, t)) { failed.push(s); continue; }
    const ok = kv.settle ? await kv.settle(key) : true;
    if (ok) slots.push(s); else failed.push(s);
  }
  if (!slots.length && !failed.length) throw new Error('文件里没有存档');
  return { kind: 'bundle', slots, failed };
}
