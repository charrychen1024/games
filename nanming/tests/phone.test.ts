/* 手机网页（规格 E）：画质自动降级、战斗速度档、首屏与详情的标注、手机样式只在 phone 档位生效 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { frameWatch, lowMemory, WINDOW_MS, SLOW_WINDOWS } from '../src/ui/layout/autoEco';
import { speedsOf, PHONE_UNIT_R, TOUCH_UNIT_R } from '../src/ui/battleTouch';

const root = path.join(__dirname, '..');
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');

describe('E5-2 画质自动降级', () => {
  it('E5-2 设备内存不足 4GB 才算低；deviceMemory 不可用时不判', () => {
    expect(lowMemory(2)).toBe(true);
    expect(lowMemory(3.9)).toBe(true);
    expect(lowMemory(4)).toBe(false);
    expect(lowMemory(8)).toBe(false);
    expect(lowMemory(undefined)).toBe(false);
  });
  it('第二轮审查问题 4：持续 5fps、10fps 也降画质，不受每窗 20 帧下限挡住', () => {
    const feed = (w: ReturnType<typeof frameWatch>, dt: number, ms: number) => { let hit = false; for (let t = 0; t < ms; t += dt) hit = w(dt) || hit; return hit; };
    for (const fps of [5, 10]) {
      const w = frameWatch();
      expect(feed(w, 1000 / fps, WINDOW_MS * (SLOW_WINDOWS - 0.5)), `${fps}fps 不到两窗`).toBe(false);
      expect(feed(w, 1000 / fps, WINDOW_MS), `${fps}fps 持续两窗`).toBe(true);
    }
  });
  it('第二轮审查问题 4：60fps 中一次长停顿、切后台的大间隔都不误判', () => {
    const w = frameWatch();
    for (let i = 0; i < 90; i++) expect(w(1000 / 60)).toBe(false);
    expect(w(5000)).toBe(false);
    for (let i = 0; i < 360; i++) expect(w(1000 / 60)).toBe(false);
    const pause = frameWatch();
    for (let i = 0; i < 180; i++) expect(pause(1000 / 60)).toBe(false);
    expect(pause(900)).toBe(false);
    for (let i = 0; i < 360; i++) expect(pause(1000 / 60)).toBe(false);
  });
  it('E5-2 连续两窗多数帧慢于 40ms 才算持续掉帧；偶尔一卡、切后台回来不算', () => {
    const feed = (w: ReturnType<typeof frameWatch>, dt: number, ms: number) => { let hit = false; for (let t = 0; t < ms; t += dt) hit = w(dt) || hit; return hit; };
    const w1 = frameWatch();
    expect(feed(w1, 16, WINDOW_MS * 3)).toBe(false);                    // 60 帧
    const w2 = frameWatch();
    expect(feed(w2, 60, WINDOW_MS * (SLOW_WINDOWS - 0.5))).toBe(false);  // 不到两窗
    expect(feed(w2, 60, WINDOW_MS)).toBe(true);                          // 满两窗
    const w3 = frameWatch();
    expect(feed(w3, 60, WINDOW_MS)).toBe(false);
    expect(feed(w3, 16, WINDOW_MS)).toBe(false);                         // 中间恢复一窗：重新计
    expect(feed(w3, 60, WINDOW_MS)).toBe(false);
    const w4 = frameWatch();
    for (let i = 0; i < 20; i++) expect(w4(5000)).toBe(false);          // 后台回来的大间隔不算
  });
});

describe('E4 手机战斗', () => {
  it('E4-3 手机多一档慢速 0.5×，排在最前（默认档）；电脑、平板照旧 1/2/4', () => {
    expect(speedsOf(true)).toEqual([0.5, 1, 2, 4]);
    expect(speedsOf(false)).toEqual([1, 2, 4]);
    expect(read('src/ui/rtBattle.ts')).toMatch(/speed = phone \? 0\.5 : 1/);
  });
  it('E4-2 手机点按半径 ≥ 24px，平板仍为 22px', () => {
    expect(PHONE_UNIT_R).toBeGreaterThanOrEqual(24);
    expect(TOUCH_UNIT_R).toBe(22);
  });
  it('E4-3 遇事自动暂停的四类缘故都有：战机、计策可用、城门将破、我军溃退', () => {
    const src = read('src/ui/rtBattle.ts');
    for (const k of ['战机：', '计策可用', '城门将破', '我军一营溃退']) expect(src).toContain(k);
  });
});

describe('E3-1 首屏与详情', () => {
  it('E3-1 城池、军队面板标了详情并挂上折叠；弹窗的说明段落归详情', () => {
    const city = read('src/ui/panels/city.ts'), army = read('src/ui/panels/army.ts'), misc = read('src/ui/dialogs/misc.ts');
    expect(city).toMatch(/detail\(h\('div', \{ class: 'cpips' \}/);
    expect(city).toContain("tierFold(sec, 'city')");
    expect(army).toContain("tierFold(sec, 'army')");
    expect(misc).toContain('tierFold(db,');
  });
  it('E3-1 E3-3 折叠只在 phone 生效；电脑、平板照旧全部显示', () => {
    const css = read('src/ui/styles/09-phone.css');
    for (const rule of css.split('\n').filter(l => l.includes('[data-tier="detail"]') && l.includes('display: none'))) expect(rule).toMatch(/^html\[data-layout="phone"\]/);
    expect(css).toMatch(/^\.tier-more \{ display: none; \}/m);
  });
});

describe('E-V6 手机样式不影响其他档位', () => {
  it('E-V6 09-phone.css 的规则都限定在 phone 档位（或只在手机出现的元素上）', () => {
    const css = read('src/ui/styles/09-phone.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const sels: string[] = [];
    // 粗分出每条规则的选择器（@media 块里的照样取）
    const split = (s: string) => { const out: string[] = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map(x => x.trim()).filter(Boolean); };
    for (const m of css.matchAll(/([^{}]+)\{[^{}]*\}/g)) { const s = m[1].trim(); if (s && !s.startsWith('@')) sels.push(...split(s)); }
    const ok = (s: string) => /^html(\[data-layout="phone"\]|\[data-rotate="lock"\]|:not\(\[data-layout="phone"\]\))/.test(s) || /^(\.tier-more|\.bpause|#rotate \.rot-lock|\.lg-ph|:root)/.test(s) || s.startsWith('@media');
    expect(sels.filter(s => !ok(s.replace(/^@media[^{]*\{\s*/, '')))).toEqual([]);
  });
});
