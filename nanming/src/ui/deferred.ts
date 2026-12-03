/* 按需加载的界面方法（规格 A4-6 配合 A1）：表单与外交、人物等大弹窗不进首屏。
 * 先在 App 原型上挂同名占位：首次调用时取来分包、换上真方法再执行；首屏空闲时预取，多半在玩家点开之前就已换好，调用即同步。 */
type Fn = (...a: any[]) => any;

export function deferMethods(proto: Record<string, Fn>, names: readonly string[], load: () => Promise<Record<string, Fn>[]>, onFail: (self: any) => void) {
  let p: Promise<void> | null = null;
  const install = () => (p ??= load().then(ms => { for (const m of ms) Object.assign(proto, m); }).catch(e => { p = null; throw e; }));
  for (const n of names) {
    const stub = function (this: unknown, ...a: unknown[]) {
      install().then(() => { if (proto[n] !== stub) proto[n].apply(this, a); }, () => onFail(this));
    };
    proto[n] = stub;
  }
  if (typeof window !== 'undefined') {
    const idle = (window as any).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 1200));
    idle(() => { void install().catch(() => {}); }, { timeout: 2500 });
  }
  return install;
}
