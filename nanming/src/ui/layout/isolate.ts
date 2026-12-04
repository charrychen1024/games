/* 背景不可交互（2026-12-04 独立审查问题 3）：前景一层（选势力、旋转遮罩）打开时，把同层其余元素设为 inert，
 * Tab 与读屏都进不去；还原时只还原自己设的，已经 inert 的（外层设的）不动，可以嵌套。 */
export interface Inertable { hasAttribute(a: string): boolean; toggleAttribute(a: string, on: boolean): boolean }

export function isolate<T extends Inertable>(siblings: Iterable<T>, keep: T[]): () => void {
  const set: T[] = [];
  for (const el of siblings) if (!keep.includes(el) && !el.hasAttribute('inert')) { el.toggleAttribute('inert', true); set.push(el); }
  return () => { for (const el of set) el.toggleAttribute('inert', false); };
}
