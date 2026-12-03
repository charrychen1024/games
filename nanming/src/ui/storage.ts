/* 浏览器存储：把规则核心的 KV 接口接到 localStorage（核心不碰页面，见规格 A1-6） */
import { memoryKV, type KV } from '../core/save';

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
