/* 命令注册表（规格 A2-3、验收 A-V6） */
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { COMMANDS, keyMatches, dispatchKey, cmdAttr, type Handlers } from '../src/ui/input/commands';
import { ICONS } from '../src/ui/icons';

const ui = path.join(__dirname, '..', 'src', 'ui');
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const src = walk(ui).filter(f => f.endsWith('.ts') && !f.endsWith('commands.ts')).map(f => fs.readFileSync(f, 'utf8')).join('\n');

describe('A-V6 命令注册表', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('A-V6 每个命令都有名称、图标（图标库里有）与快捷键写法，编号不重复', () => {
    for (const c of COMMANDS) {
      expect(c.name.length, c.id).toBeGreaterThan(0);
      expect(ICONS[c.icon], `${c.id} 的图标 ${c.icon}`).toBeTruthy();
      expect(c.keys.length, c.id).toBeGreaterThan(0);
    }
    expect(new Set(COMMANDS.map(c => c.id)).size).toBe(COMMANDS.length);
  });

  it('A-V6 每个有快捷键的命令至少出现在一个屏幕按钮上（data-cmd）；没有按钮的只限键盘焦点轮换，须写明理由', () => {
    const missing = COMMANDS.filter(c => !c.noButton).filter(c => !new RegExp(`cmdAttr\\(\\s*'${c.id.replace('.', '\\.')}'`).test(src)).map(c => c.id);
    expect(missing).toEqual([]);
    expect(COMMANDS.filter(c => c.noButton).map(c => c.id).sort()).toEqual(['b.focus', 'b.next', 'city', 'focus']);
  });

  it('A2-3 地图原有的全部快捷键都在注册表里：R、L、M、H、1～9、+/-、Esc、Tab', () => {
    for (const k of ['r', 'R', 'l', 'L', 'm', 'M', 'h', 'H', '1', '5', '9', '+', '=', '-', 'Escape', 'Tab']) expect(keyMatches('map', { key: k }).length, k).toBeGreaterThan(0);
    expect(keyMatches('map', { key: 'x' })).toEqual([]);
  });

  it('A2-3 战场的全部快捷键都在注册表里：空格暂停、1/2/4 速度、Tab、Esc、Enter、战机 1～9、Shift 排队（编队已按玩家意见去掉）', () => {
    const ids = (k: string, ctrl = false) => keyMatches('battle', { key: k, ctrlKey: ctrl }).map(m => m.cmd.id);
    expect(ids(' ')).toEqual(['b.done', 'b.pause']);
    expect(ids('1')).toEqual(['b.moment', 'b.speed']);
    expect(ids('3')).toEqual(['b.moment']);
    expect(ids('5')).toEqual(['b.moment']);
    expect(ids('7', true)).toEqual(['b.moment']);
    expect(COMMANDS.some(c => c.id === 'b.grpSet' || c.id === 'b.grpGet')).toBe(false);
    expect(ids('Tab')).toEqual(['b.focus', 'b.next']);
    expect(ids('Escape')).toEqual(['b.done', 'b.deselect']);
    expect(ids('Enter')).toEqual(['b.done', 'b.focus']);
    expect(COMMANDS.find(c => c.id === 'b.queue')?.keys).toMatch(/Shift/);
    // ⌘ 与 Ctrl 同样：数字键不再触发编队
    expect(keyMatches('battle', { key: '6', metaKey: true }).map(m => m.cmd.id)).not.toContain('b.grpSet');
  });

  it('A2-3 同键多命令时取第一个当前可用的；都不可用则不执行', () => {
    const log: string[] = [];
    let forced = false, ready = true;
    const hs: Handlers = {
      choice: { when: () => forced, run: k => log.push('choice' + k) },
      dock: { when: () => ready, run: k => log.push('dock' + k) },
    };
    expect(dispatchKey('map', { key: '3' }, hs)).toBe('dock');
    forced = true;
    expect(dispatchKey('map', { key: '4' }, hs)).toBe('choice');
    forced = false; ready = false;
    expect(dispatchKey('map', { key: '5' }, hs)).toBeNull();
    expect(log).toEqual(['dock3', 'choice4']);
  });

  it('第二轮审查问题 3：旋转遮罩经统一命令入口阻断地图与战场全部快捷键，恢复后照常', () => {
    const log: string[] = [];
    const hs: Handlers = {
      report: { run: () => log.push('report') },
      'b.pause': { run: () => log.push('pause') },
      'b.all': { run: () => log.push('all') },
      cancel: { run: () => log.push('cancel') },
    };
    vi.stubGlobal('document', { documentElement: { dataset: { rotate: 'ask' } } });
    expect(dispatchKey('map', { key: 'r' }, hs)).toBeNull();
    expect(dispatchKey('map', { key: 'Escape' }, hs)).toBeNull();
    expect(dispatchKey('battle', { key: ' ' }, hs)).toBeNull();
    expect(dispatchKey('battle', { key: 'a' }, hs)).toBeNull();
    expect(log).toEqual([]);
    document.documentElement.dataset.rotate = '';
    expect(dispatchKey('map', { key: 'r' }, hs)).toBe('report');
    expect(dispatchKey('battle', { key: ' ' }, hs)).toBe('b.pause');
    expect(log).toEqual(['report', 'pause']);
  });

  it('A2-3 屏幕按钮标记', () => {
    expect(cmdAttr('report')).toEqual({ 'data-cmd': 'report' });
    expect(cmdAttr('dock', '3')).toEqual({ 'data-cmd': 'dock', 'data-arg': '3' });
  });
});
