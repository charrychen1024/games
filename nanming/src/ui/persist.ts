/* 存档双写（规格 C2-1、C2-2）：localStorage 与 IndexedDB 各存一份。
 * 写：同步写 localStorage（界面立刻能读），IndexedDB 在后台排队写。
 * 启动：先异步校对两处——一处缺失或损坏就用另一处补；都在而不同时，存档槽取 savedAt 较新的一份，其余键以 localStorage 为准。
 * 存档格式不变（src/core/save.ts）；本模块只是一个 KV 包装。
 *
 * 接入（主控合并后）：main.ts 里 `const kv = await openPersistentKV(browserKV())`，把 kv 交给 App 代替 browserKV()；
 * 首次存档成功后调用 requestPersist(kv)。 */
import { deserialize, type KV } from '../core/save';

/** 异步键值存储（IndexedDB 或测试用的内存版） */
export interface AsyncKV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  entries(): Promise<[string, string][]>;
}

export function memoryAsyncKV(init: Record<string, string> = {}): AsyncKV & { map: Map<string, string> } {
  const map = new Map(Object.entries(init));
  return {
    map,
    get: async k => map.get(k) ?? null,
    set: async (k, v) => void map.set(k, v),
    remove: async k => void map.delete(k),
    entries: async () => [...map],
  };
}

const STORE = 'kv';
const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

/** 打开 IndexedDB；不支持或被禁用（部分隐私模式）时返回 null */
export async function idbKV(name = 'nanming', idb: IDBFactory | undefined = globalThis.indexedDB): Promise<AsyncKV | null> {
  if (!idb) return null;
  let db: IDBDatabase;
  try {
    const open = idb.open(name, 1);
    open.onupgradeneeded = () => { if (!open.result.objectStoreNames.contains(STORE)) open.result.createObjectStore(STORE); };
    db = await Promise.race([req(open), new Promise<never>((_, no) => setTimeout(() => no(new Error('IndexedDB 打开超时')), 3000))]);
  } catch { return null; }
  const tx = (mode: IDBTransactionMode) => db.transaction(STORE, mode).objectStore(STORE);
  const done = (t: IDBObjectStore) => new Promise<void>((ok, no) => { t.transaction.oncomplete = () => ok(); t.transaction.onerror = () => no(t.transaction.error); t.transaction.onabort = () => no(t.transaction.error); });
  // 每笔操作都有超时：iOS 后台冻结或数据库挂起时，旧写法会让整条写入链永远排下去，
  // 确认按钮永久禁用、后续各槽一并堵死（2026-12-05 审查）
  const guard = <T>(p: Promise<T>, ms = 5000) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('IndexedDB 操作超时')), ms))]);
  return {
    get: async k => (await guard(req(tx('readonly').get(k))) as string | undefined) ?? null,
    set: async (k, v) => { const s = tx('readwrite'); s.put(v, k); await guard(done(s)); },
    remove: async k => { const s = tx('readwrite'); s.delete(k); await guard(done(s)); },
    entries: async () => {
      const s = tx('readonly');
      // 也要套超时：数据库挂起时旧写法让 openDualKV 永不返回，首屏只剩「载入太久」，重试照样卡（2026-12-06 代码审查 M4）
      const [keys, vals] = await guard(Promise.all([req(s.getAllKeys()), req(s.getAll())]));
      return keys.map((k, i) => [String(k), vals[i] as string]);
    },
  };
}

/** 存档槽的写入时刻（毫秒）；不是存档槽返回 null，存档损坏返回 -Infinity */
export function stamp(key: string, value: string): number | null {
  if (!key.startsWith('slot:')) return null;
  try { const t = Date.parse(deserialize(value).savedAt); return Number.isFinite(t) ? t : 0; } catch { return -Infinity; }
}

/** 存档槽的游戏进度（回合数）；不是存档槽或读不出返回 null。
 *  校对以进度为先、时刻为次：真实时钟可被回拨，只比 savedAt 会把两百月的长局判成旧档就地销毁（2026-12-05 审查） */
export function progressOf(key: string, value: string): number | null {
  if (!key.startsWith('slot:')) return null;
  try { return deserialize(value).state.turn; } catch { return null; }
}

/** 存档槽里是哪一局（种子＋所扮势力）；读不出返回 null。
 *  用来分辨「同一局续存」与「换了一局」：前者不该顶掉「上一份」，后者必须留底（2026-12-06 代码审查 2.1、M2） */
export function runOf(key: string, value: string): string | null {
  if (!key.startsWith('slot:')) return null;
  try { const s = deserialize(value).state; return `${s.seed}|${s.player}`; } catch { return null; }
}

export interface DualKV extends KV {
  volatile?: boolean;
  /** 两处都写完（测试与页面关闭前用） */
  flush(): Promise<void>;
  /** 启动校对时从 IndexedDB 补回 localStorage 的键 */
  restored: string[];
  /** 后台写 IndexedDB 的最近一次错误 */
  lastError: unknown;
  /** 本次会话中被进度倒退的写入顶掉的槽（并发标签页等）：已留 `slot:x:prev` 副本，界面应告知玩家 */
  regressed: string[];
  /** 等这个键的写入落定：两处都没留住（localStorage 写满、IndexedDB 也失败）时为 false，此时读到的是上一份确实留住的值 */
  settle(key: string): Promise<boolean>;
}

/** 校对两处并返回双写的 KV。idb 为 null 时退化为只写 local */
export async function openDualKV(local: KV & { volatile?: boolean }, idb: AsyncKV | null): Promise<DualKV> {
  const restored: string[] = [];
  /** localStorage 写失败（满了）而 IndexedDB 收下的值：读时优先，免得读到旧档 */
  const shadow = new Map<string, string>();
  /** 两处都没写进去的键 */
  const failed = new Set<string>();
  /** 只在 IndexedDB 里确实留住的值（localStorage 写满时）：排队中的写入失败时退回这里，没有就退回 localStorage 的旧值 */
  const durable = new Map<string, string>();
  /** 每键操作序号：较早的异步结果不得覆盖较新的写入或删除 */
  const latest = new Map<string, number>();
  /** 最新操作是否依赖 IndexedDB 作为 durable 回退；local 成功或删除时不依赖 */
  const needsDurable = new Map<string, boolean>();
  let revision = 0;
  let chain: Promise<unknown> = Promise.resolve();
  /** 被取代的那份留作 `slot:x:prev`，两处都留。判据是「换了一局没有」，不是槽位类型：
   *  进度倒退（并发标签页、误覆盖）一律留并记 `regressed`；换成另一局（种子或所扮势力不同）也留，
   *  **自动栏与样稿栏同样留**——标题页导入别人的单档会直接写自动栏，原先不留底，长局就此消失
   *  （2026-12-06 代码审查 2.1）。同一局逐月续存则不动「上一份」，免得两三次续存就把真正要留的那局挤掉（M2）。 */
  const backup = (k: string, old: string, next: string) => {
    if (!k.startsWith('slot:') || k.endsWith(':prev')) return;
    const po = progressOf(k, old), pn = progressOf(k, next);
    if (po == null || pn == null) return;
    const back = po > pn, otherRun = runOf(k, old) !== runOf(k, next);
    if (!back && !otherRun) return;
    const pk = k + ':prev';
    if (local.get(pk) === old) return;
    local.set(pk, old);
    if (idb) chain = chain.then(() => idb.set(pk, old)).catch(e => { out.lastError = e; });
    if (back) out.regressed.push(k);
  };
  const out: DualKV = {
    regressed: [],
    volatile: !!local.volatile && !idb,
    restored, lastError: null,
    get: k => shadow.get(k) ?? local.get(k),
    set: (k, v) => {
      const rev = ++revision; latest.set(k, rev);
      const old = out.get(k);
      // 只反映「本次写入」是否倒退（2026-12-05 玩家实测：旧写法会话累积，一旦倒退过一次，
      // 此后每月自动存档都弹一次「覆盖进度」提示，极打扰）
      out.regressed = out.regressed.filter(x => x !== k);
      if (old != null && old !== v) backup(k, old, v);
      const ok = local.set(k, v);
      needsDurable.set(k, !ok);
      failed.delete(k);
      if (ok) { shadow.delete(k); durable.delete(k); } else if (idb) shadow.set(k, v);
      if (idb) chain = chain.then(() => idb.set(k, v)).then(() => { if (!ok && needsDurable.get(k)) durable.set(k, v); }, e => {
        out.lastError = e;
        if (latest.get(k) !== rev) return;
        // 最新一笔只靠 IndexedDB 而没收成：退回确实留住的一份（排队中、同样失败的中间值不算）
        if (!ok && shadow.get(k) === v) { const d = durable.get(k); if (d != null) shadow.set(k, d); else shadow.delete(k); failed.add(k); }
      });
      return ok || !!idb;
    },
    remove: k => {
      const rev = ++revision; latest.set(k, rev);
      needsDurable.set(k, false);
      const previous = out.get(k);
      shadow.delete(k); durable.delete(k); failed.delete(k); local.remove(k);
      const localGone = local.get(k) == null;
      if (!idb) { if (!localGone) failed.add(k); return; }
      chain = chain.then(() => idb.remove(k)).then(() => {
        if (latest.get(k) === rev && !localGone) failed.add(k);
      }, e => {
        out.lastError = e;
        if (latest.get(k) !== rev) return;
        failed.add(k);
        // 数据库里的旧值仍在：本次会话也退回旧档，不能出现“已删除”的假象
        if (previous != null) { shadow.set(k, previous); durable.set(k, previous); }
      });
    },
    keys: () => [...new Set([...local.keys(), ...shadow.keys()])],
    flush: () => chain.then(() => {}),
    // 落定确认也有兜底超时：数据库挂起时不得让确认按钮永远禁用（2026-12-05 审查）
    settle: k => Promise.race([
      chain.then(() => !failed.has(k)),
      new Promise<boolean>(ok => setTimeout(() => ok(false), 10000)),
    ]),
  };
  if (!idb) return out;
  let remote: [string, string][] = [];
  try { remote = await idb.entries(); } catch (e) { out.lastError = e; return out; }
  const rmap = new Map(remote);
  /** 校对时被取代的那一份留作副本：时钟回拨、并发标签页、误判都不至于让进度无处可寻（2026-12-05 审查） */
  const keepPrev = (k: string, v: string) => {
    if (!k.startsWith('slot:') || k.endsWith(':prev')) return;
    const pk = k + ':prev';
    if (local.get(pk) === v) return;
    local.set(pk, v);
    chain = chain.then(() => idb!.set(pk, v)).catch(e => { out.lastError = e; });
  };
  for (const k of new Set([...local.keys(), ...rmap.keys()])) {
    const a = local.get(k), b = rmap.get(k) ?? null;
    if (a === b) continue;
    let useRemote = a == null;
    if (a != null && b != null) {
      // 先比游戏进度，进度相同再比写入时刻
      const pa = progressOf(k, a), pb = progressOf(k, b);
      if (pa != null && pb != null && pa !== pb) useRemote = pb > pa;
      else {
        const sa = stamp(k, a), sb = stamp(k, b);
        useRemote = sa != null && sb != null && sb > sa;
      }
    }
    if (useRemote && b != null) {
      if (a != null) keepPrev(k, a);
      if (!local.set(k, b)) { shadow.set(k, b); durable.set(k, b); }
      restored.push(k);
    }
    else if (a != null) {
      if (b != null) keepPrev(k, b);
      chain = chain.then(() => idb.set(k, a)).catch(e => { out.lastError = e; });
    }
  }
  await out.flush();
  return out;
}

/** 便捷入口：浏览器里打开双写存储 */
export async function openPersistentKV(local: KV & { volatile?: boolean }, dbName = 'nanming'): Promise<DualKV> {
  return openDualKV(local, await idbKV(dbName));
}

/* ---------- C2-2 持久存储 ---------- */

export type PersistResult = 'granted' | 'denied' | 'unsupported';
export interface PersistRecord { result: PersistResult; at: string }
const PERSIST_KEY = 'persist';

/** 上次申请持久存储的结果；没申请过返回 null */
export function persistState(kv: KV): PersistRecord | null {
  try { const r = JSON.parse(kv.get(PERSIST_KEY) ?? 'null'); return r && typeof r.result === 'string' ? r : null; } catch { return null; }
}

/** 申请持久存储并记下结果。已申请过就直接返回记录（force 时重新申请，如玩家添加到主屏幕后） */
export async function requestPersist(kv: KV, storage: StorageManager | undefined = globalThis.navigator?.storage, force = false): Promise<PersistResult> {
  const prev = persistState(kv);
  if (prev && !force) return prev.result;
  let result: PersistResult = 'unsupported';
  if (storage?.persist) {
    try { result = (await storage.persisted?.()) || (await storage.persist()) ? 'granted' : 'denied'; } catch { result = 'denied'; }
  }
  kv.set(PERSIST_KEY, JSON.stringify({ result, at: new Date().toISOString() } satisfies PersistRecord));
  return result;
}
