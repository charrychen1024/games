/* 规则不变量的扫描框架（规格 B1-2）。
 * forAll(名称, 生成, 检查)：用种子生成随机局面参数，逐个检查；失败时自动缩小参数，抛出可直接复跑的最小反例。
 * 快速档（npm test）每条约 200 个局面；深度档（npm run soak，环境变量 NM_SOAK=1）每条不少于 5000 个。 */
import { makeRng, type Rng } from '../../src/core/rng';

export const SOAK = !!process.env.NM_SOAK;
/** 单条不变量的超时：深度档不设限 */
export const TIMEOUT = SOAK ? 6 * 3600_000 : 120_000;

export type Params = Record<string, unknown>;
export interface ForAllOpts<P extends Params> {
  /** 快速档局面数（缺省 200） */
  quick?: number;
  /** 深度档局面数（缺省 5000） */
  deep?: number;
  /** 起始种子：不同不变量各用一段，互不重叠 */
  seed?: number;
  /** 自定义缩小：给出若干“更小”的候选参数。缺省按数值字段向 0 缩小 */
  shrink?: (p: P) => P[];
  /** 缩小时最多再试几个候选（缺省 400；单个局面很慢时调小） */
  budget?: number;
  /** 数值字段的下限（缺省 0） */
  floor?: Partial<Record<keyof P, number>>;
}
export interface Failure<P> { case: number; params: P; why: string; shrunk: P; shrunkWhy: string; steps: number }

/** 检查结果：null / undefined 为通过，字符串为失败原因 */
export type Check<P> = (p: P) => string | null | undefined | void;

const run1 = <P>(check: Check<P>, p: P): string | null => {
  try { return check(p) || null; } catch (e) { return `抛出异常：${(e as Error)?.stack ?? e}`; }
};

/** 缺省缩小：每个数值字段依次试 下限、一半、减一成、减一 */
export function numericShrink<P extends Params>(p: P, floor: Partial<Record<keyof P, number>> = {}): P[] {
  const out: P[] = [];
  for (const k of Object.keys(p) as (keyof P)[]) {
    const v = p[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const lo = floor[k] ?? 0;
    if (v <= lo) continue;
    const cands = [lo, Math.floor((v + lo) / 2), Math.floor(v - (v - lo) / 10), v - 1].filter((x, i, a) => x >= lo && x < v && a.indexOf(x) === i);
    for (const c of cands) out.push({ ...p, [k]: c });
  }
  return out;
}

/** 缩小到局部最小：反复取第一个仍失败的更小候选 */
export function shrinkCase<P extends Params>(p: P, why: string, check: Check<P>, opts: ForAllOpts<P> = {}, budget = 400): { p: P; why: string; steps: number } {
  let cur = p, curWhy = why, steps = 0;
  for (let tries = 0; tries < budget;) {
    const cands = opts.shrink ? opts.shrink(cur) : numericShrink(cur, opts.floor);
    let moved = false;
    for (const c of cands) {
      tries++;
      const w = run1(check, c);
      if (w) { cur = c; curWhy = w; steps++; moved = true; break; }
      if (tries >= budget) break;
    }
    if (!moved) break;
  }
  return { p: cur, why: curWhy, steps };
}

export const caseCount = (opts: { quick?: number; deep?: number } = {}) => SOAK ? Math.max(opts.deep ?? 5000, opts.quick ?? 200) : opts.quick ?? 200;

/** 扫描：全部通过返回局面数；有反例时缩小并抛出错误，错误信息含复跑参数 */
export function forAll<P extends Params>(name: string, gen: (rng: Rng, i: number) => P, check: Check<P>, opts: ForAllOpts<P> = {}): number {
  const n = caseCount(opts);
  const base = opts.seed ?? 1;
  for (let i = 0; i < n; i++) {
    const p = gen(makeRng(base * 1_000_003 + i), i);
    const why = run1(check, p);
    if (!why) continue;
    const sh = shrinkCase(p, why, check, opts, opts.budget);
    const f: Failure<P> = { case: i, params: p, why, shrunk: sh.p, shrunkWhy: sh.why, steps: sh.steps };
    throw new Error(report(name, f));
  }
  if (SOAK) console.log(`[soak] ${name}：${n} 个局面全部通过`);
  return n;
}

function report<P>(name: string, f: Failure<P>): string {
  return [
    `不变量「${name}」不成立（第 ${f.case} 个局面）。`,
    `原局面：${JSON.stringify(f.params)}`,
    `原因：${f.why}`,
    `最小反例（缩小 ${f.steps} 步）：${JSON.stringify(f.shrunk)}`,
    `原因：${f.shrunkWhy}`,
  ].join('\n');
}

/** 从随机流里取一项 */
export const pick = <T>(rng: Rng, arr: readonly T[]): T => arr[Math.floor(rng.next() * arr.length)];
