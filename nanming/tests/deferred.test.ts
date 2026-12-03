/* 按需加载的界面方法：占位先挂上，首次调用取来分包、换上真方法并执行（配合规格 A4-6） */
import { describe, it, expect } from 'vitest';
import { deferMethods } from '../src/ui/deferred';

describe('A1 按需加载的表单与弹窗', () => {
  it('A1-5 首次调用经占位载入并执行，之后直接是真方法', async () => {
    class C { n = 0; [k: string]: any }
    let loads = 0;
    const install = deferMethods(C.prototype as any, ['bump'], async () => { loads++; return [{ bump(this: C, k: number) { this.n += k; } }]; }, () => {});
    const c = new C();
    c.bump(2);
    await install();
    await Promise.resolve();
    expect(c.n).toBe(2);
    c.bump(3);
    expect(c.n).toBe(5);   // 已换上真方法：同步生效
    expect(loads).toBe(1);
  });
  it('A1-5 载入失败时回调提示，下次调用重试', async () => {
    class C { [k: string]: any }
    let fails = 0, tries = 0;
    deferMethods(C.prototype as any, ['open'], async () => { tries++; throw new Error('offline'); }, () => { fails++; });
    const c = new C();
    c.open(); await new Promise(r => setTimeout(r, 0));
    c.open(); await new Promise(r => setTimeout(r, 0));
    expect(fails).toBe(2);
    expect(tries).toBe(2);
  });
});
