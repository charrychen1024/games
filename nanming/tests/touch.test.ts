/* 平板触屏（规格 D2、D4，验收 D-V3）：重叠选择、双指缩放中心、点按与拖动的区分、战场按钮条 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { resolveTap, AMBIG_PX, PICK_MAX, type Cand } from '../src/ui/panels/pickbar';
import { createGesture, type PtrEv } from '../src/ui/input/gesture';
import { preferUnit } from '../src/ui/battleTouch';
import { topLayer } from '../src/ui/input/back';
import { pxOf, scopeSelector } from '../src/ui/layout/fontFloor';
import { pixelRatio, quality } from '../src/render/quality';

const N = (id: string, d: number): Cand => ({ kind: 'node', id, d });
const A = (id: string, d: number): Cand => ({ kind: 'army', id, d });

describe('D-V3 重叠选择条', () => {
  it('D2-3 点按处没有目标：不选', () => {
    expect(resolveTap([])).toBeNull();
  });
  it('D2-3 只有一个目标，或最近的明显更近：直接选中', () => {
    expect(resolveTap([N('nanjing', 6)])).toEqual({ pick: N('nanjing', 6) });
    expect(resolveTap([N('nanjing', 3), N('zhenjiang', 3 + AMBIG_PX + 1)])).toEqual({ pick: N('nanjing', 3) });
  });
  it('D2-3 两座城重叠（远近相当）：弹出选择条列出两座，不猜', () => {
    const r = resolveTap([N('yangzhou', 9), N('guazhou', 12)]);
    expect(r && 'choose' in r && r.choose.map(c => c.id)).toEqual(['yangzhou', 'guazhou']);
  });
  it('D2-3 城与军挤在一起也列出；远的不列；最多列 6 项', () => {
    const r = resolveTap([A('a1', 4), N('nanjing', 8), N('far', 30)]);
    expect(r && 'choose' in r && r.choose.map(c => c.id)).toEqual(['a1', 'nanjing']);
    const many = Array.from({ length: 9 }, (_, i) => A('a' + i, i * 0.5));
    const m = resolveTap(many);
    expect(m && 'choose' in m && m.choose.length).toBe(PICK_MAX);
  });
});

describe('D-V3 手势', () => {
  const D = (id: number, x: number, y: number, t: number): PtrEv => ({ type: 'down', id, x, y, t, kind: 'touch' });
  const M = (id: number, x: number, y: number, t: number): PtrEv => ({ type: 'move', id, x, y, t, kind: 'touch' });
  const U = (id: number, x: number, y: number, t: number): PtrEv => ({ type: 'up', id, x, y, t, kind: 'touch' });
  it('D-V3 双指缩放以两指中点为中心，倍率为两指距离之比', () => {
    const g = createGesture();
    const out = [D(1, 100, 300, 0), D(2, 300, 300, 5), M(1, 50, 300, 20), M(2, 350, 300, 25)].flatMap(e => g.feed(e));
    const zs = out.filter(x => x.type === 'zoom') as { cx: number; cy: number; k: number }[];
    expect(zs.length).toBeGreaterThan(0);
    for (const z of zs) expect(z.cy).toBe(300);
    expect(zs.at(-1)!.cx).toBe(200);
    expect(zs.reduce((k, z) => k * z.k, 1)).toBeCloseTo(300 / 200, 5);
  });
  it('D-V3 点按与拖动区分：8px 内松开为点按，超出为平移', () => {
    const g0 = createGesture();
    const tap = [D(1, 0, 0, 0), M(1, 6, 5, 30), U(1, 6, 5, 80)].flatMap(e => g0.feed(e));
    const g = createGesture();
    const pan = [D(1, 0, 0, 0), M(1, 12, 0, 30), U(1, 12, 0, 80)].flatMap(e => g.feed(e));
    expect(tap.map(x => x.type)).toContain('tap');
    expect(pan.map(x => x.type)).not.toContain('tap');
    expect(pan.map(x => x.type)).toContain('pan');
  });
});

describe('D1-7 字号下限', () => {
  it('D1-7 只认像素字号；选择器逐项加上 tablet 档位前缀', () => {
    expect(pxOf('11px')).toBe(11);
    expect(pxOf('0.8em')).toBeNull();
    expect(scopeSelector('.a small, #b .c')).toBe('html[data-layout="tablet"] .a small, html[data-layout="tablet"] #b .c');
    expect(scopeSelector(':root .x')).toBe('html[data-layout="tablet"] .x');
  });
});

describe('D5-1 平板画质', () => {
  it('D5-1 默认标准画质，像素倍率上限为 2', () => {
    expect(quality()).toBe('standard');
    expect(pixelRatio(3)).toBe(2);
    expect(pixelRatio(2)).toBe(2);
  });
});

describe('D2-7 系统返回', () => {
  const none = { modal: false, forced: false, menu: false, target: false, panel: false, report: false };
  it('D2-7 依次关闭弹窗、菜单、选目标、抽屉；都没开时交给页面（提示再返回一次离开）', () => {
    expect(topLayer({ ...none, modal: true, panel: true, target: true })).toBe('modal');
    expect(topLayer({ ...none, menu: true, panel: true })).toBe('menu');
    expect(topLayer({ ...none, target: true, panel: true })).toBe('target');
    expect(topLayer({ ...none, panel: true, report: true })).toBe('panel');
    expect(topLayer({ ...none, report: true })).toBe('report');
    expect(topLayer(none)).toBeNull();
  });
  it('D2-7 史事决断未答时，返回不关它、也不关其下各层', () => {
    expect(topLayer({ ...none, modal: true, forced: true, panel: true })).toBe('blocked');
  });
});

describe('D4 战场触屏', () => {
  it('D4-4 点按处几营重叠：优先选我军中最近的一营', () => {
    const hits = [{ id: 'foe1', side: 'att', d: 3 }, { id: 'me2', side: 'def', d: 15 }, { id: 'me1', side: 'def', d: 9 }];
    expect(preferUnit(hits, 'def')).toBe('me1');
    expect(preferUnit(hits.filter(h => h.side === 'att'), 'def')).toBe('foe1');
    expect(preferUnit([], 'def')).toBeUndefined();
  });
  it('D4-3 触屏操作条：全选、排队、取消选择、暂停与速度都有 data-cmd 按钮；编队已去掉（2026-12-05 玩家意见）', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/ui/battleTouch.ts'), 'utf8');
    for (const id of ['b.all', 'b.queue', 'b.deselect', 'b.pause', 'b.speed']) expect(src).toContain(`'${id}'`);
    expect(src).not.toContain('b.grpGet');
    expect(src).not.toContain('bt-grp-');
  });
});
