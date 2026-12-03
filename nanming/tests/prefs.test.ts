import { describe, it, expect, afterEach } from 'vitest';
import { loadPrefs, savePrefs, setPref, applyPrefs, DEFAULT_PREFS, PREFS_KEY } from '../src/ui/prefs';
import { quality, setQuality } from '../src/render/quality';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };

describe('C6-1 设置', () => {
  afterEach(() => setQuality('standard'));
  it('C6-1 没存过、存坏了都回到默认：标准画质、标准字号、每次询问', () => {
    expect(loadPrefs(mem())).toEqual(DEFAULT_PREFS);
    const s = mem(); s.setItem(PREFS_KEY, '{坏');
    expect(loadPrefs(s)).toEqual(DEFAULT_PREFS);
    s.setItem(PREFS_KEY, JSON.stringify({ quality: 'ultra', font: 'large' }));
    expect(loadPrefs(s)).toEqual({ ...DEFAULT_PREFS, font: 'large' });
    expect(loadPrefs(null)).toEqual(DEFAULT_PREFS);
  });
  it('C6-1 / C-V6 存下后再读仍在（刷新后保留），与存档分开存放', () => {
    const s = mem();
    savePrefs({ quality: 'eco', font: 'large', battle: 'auto' }, s);
    expect([...s.m.keys()]).toEqual(['nanming:settings']);
    expect(loadPrefs(s)).toEqual({ quality: 'eco', font: 'large', battle: 'auto' });
  });
  it('C6-1 画质接到 render/quality 的 setQuality，改一项即生效', () => {
    const s = mem();
    setPref('quality', 'eco', s);
    expect(quality()).toBe('eco');
    expect(loadPrefs(s).quality).toBe('eco');
    setPref('battle', 'auto', s);
    expect(loadPrefs(s)).toMatchObject({ quality: 'eco', battle: 'auto' });
  });
  it('C6-1 字号：大 在根上加 class 与缩放变量', () => {
    const cls = new Set<string>(), vars: Record<string, string> = {};
    const root = { classList: { toggle: (c: string, on: boolean) => void (on ? cls.add(c) : cls.delete(c)) }, style: { setProperty: (k: string, v: string) => void (vars[k] = v) } } as unknown as HTMLElement;
    applyPrefs({ ...DEFAULT_PREFS, font: 'large' }, root);
    expect(cls.has('font-large')).toBe(true);
    expect(Number(vars['--ui-font-scale'])).toBeGreaterThan(1);
    applyPrefs(DEFAULT_PREFS, root);
    expect(cls.has('font-large')).toBe(false);
    expect(vars['--ui-font-scale']).toBe('1');
  });
});
