/* 启动加载与首次入幕（Docs/启动加载与首次入幕引导方案-2026-12-05.md）：内容表、轮播规则、带版本号的引导状态 */
import { describe, it, expect } from 'vitest';
import { LOAD_NOTES, FIRST_NOTE, NOTE_MAX, NOTE_MS, nextNote, type LoadNote } from '../src/data/onboarding';
import { PROLOGUE, LOOP_STEPS, inputLine } from '../src/data/prologue';
import { NODE } from '../src/data/geography';
import { LOAD_STEPS, LOAD_LABEL, LOAD_TECH, saveNote } from '../src/ui/screens/loading';
import { readOnboard, writeOnboard, markPrologue, runKey, prologueSeen, legacyDone, tutFor, saveTut, hasAnySave, localStore, ONBOARD_KEY, HINT_KEY, type Store } from '../src/ui/onboard';
import { createGame } from '../src/data/scenario1644';

const memStore = (): Store => { const m = new Map<string, string>(); return { get: k => m.get(k) ?? null, set: (k, v) => { m.set(k, v); return true; } }; };

describe('启动短内容（方案第五、九节）', () => {
  it('首条与内联启动画面同一条，条目 id 不重复，正文两三行', () => {
    expect(LOAD_NOTES[0].id).toBe(FIRST_NOTE);
    expect(new Set(LOAD_NOTES.map(n => n.id)).size).toBe(LOAD_NOTES.length);
    for (const n of LOAD_NOTES) { expect([...n.text].length).toBeGreaterThanOrEqual(24); expect([...n.text].length).toBeLessThanOrEqual(64); }
  });
  it('识地条目的地名都在地图上', () => {
    for (const n of LOAD_NOTES.filter(x => x.node)) expect(NODE[n.node!]).toBeTruthy();
  });
  it('一轮最多 8 条、不重复、尽量换一类；看完即止', () => {
    const shown: string[] = [];
    for (let i = 0; i < 12; i++) { const n = nextNote(shown); if (!n) break; expect(shown).not.toContain(n.id); shown.push(n.id); }
    expect(shown.length).toBe(NOTE_MAX);
    expect(shown[0]).toBe(FIRST_NOTE);
    const kinds = shown.map(id => LOAD_NOTES.find(n => n.id === id)!.kind);
    expect(kinds[1]).not.toBe(kinds[0]);
    expect(nextNote(shown)).toBeNull();
  });
  it('续档提要只作候选：不替换首条，后续轮播才可能轮到', () => {
    const extra: LoadNote[] = [saveNote('弘光朝廷 · 甲申年五月')];
    expect(nextNote([], extra)!.id).toBe(FIRST_NOTE);
    const seen = [FIRST_NOTE];
    const picks = [nextNote(seen, extra)!]; seen.push(picks[0].id);
    picks.push(nextNote(seen, extra)!);
    expect(picks.map(p => p.id)).not.toContain(FIRST_NOTE);
    expect(extra[0].text).toContain('弘光朝廷');
    expect(NOTE_MS).toBe(2600);   // 定时轮播，与加载进度无关（2026-12-06 主创要求）
  });
  it('五步都有作品说法与技术含义', () => {
    for (const [, name] of LOAD_STEPS) { expect(LOAD_LABEL[name]).toBeTruthy(); expect(LOAD_TECH[name]).toBeTruthy(); }
  });
  it('触屏那句操作不提键鼠', () => {
    expect(inputLine(true)).not.toMatch(/键|滚轮|悬停/);
    expect(inputLine(false)).toContain('滚轮');
  });
});

describe('六幕入幕文案', () => {
  it('从开局局势过渡到每月操作，最后交代统一目标', () => {
    expect(PROLOGUE.map(act => act.title)).toEqual(['甲申之变', '天下分立', '发展城池', '运筹一月', '攻城略地', '统一天下']);
    expect(PROLOGUE[0].text).toContain('甲申年五月');
    expect(PROLOGUE[2].text).toContain('方针');
    expect(LOOP_STEPS.map(s => s.label)).toEqual(['读军情', '下命令', '结束本月']);
    expect(PROLOGUE[4].text).toContain('出征');
    const goal = PROLOGUE[5];
    expect(goal.context).toContain('1662 年末');
    expect(goal.text).toContain('覆亡或归附');
    expect(goal.cue).toContain('外交');
  });
});

describe('引导状态（方案 4.3、8.4）', () => {
  it('默认没看过；看完与跳过都记为已看过', () => {
    const st = memStore();
    expect(readOnboard(st).prologue).toBe('');
    expect(prologueSeen(false, st)).toBe(false);
    markPrologue('skipped', st);
    expect(prologueSeen(false, st)).toBe(true);
    expect(readOnboard(st).prologue).toBe('skipped');
  });
  it('老玩家：有存档、或旧键记着完成过，都不补播序章', () => {
    const st = memStore();
    expect(prologueSeen(true, st)).toBe(true);
    st.set(HINT_KEY, '9');
    expect(legacyDone(st)).toBe(true);
    expect(prologueSeen(false, st)).toBe(true);
  });
  it('本机存档只看自动档与三个手动栏', () => {
    expect(hasAnySave({ get: () => null })).toBe(false);
    expect(hasAnySave({ get: k => (k === 'slot:2' ? 'x' : null) })).toBe(true);
    expect(hasAnySave({ get: k => (k === 'slot:sample' ? 'x' : null) })).toBe(false);
  });
  it('教学进度绑定开局：换势力、换种子都不沿用', () => {
    const st = memStore();
    const a = createGame('hongguang', 7), b = createGame('qing', 7), c = createGame('hongguang', 8);
    saveTut(a, 2, false, null, st);
    expect(tutFor(a, false, st).step).toBe(2);
    expect(tutFor(b, true, st).step).toBe(0);
    expect(tutFor(c, true, st).step).toBe(0);
    expect(runKey(a)).not.toBe(runKey(c));
  });
  it('同一开局刷新后接着走；有进展的旧局收起；新开局从头', () => {
    const st = memStore();
    const s = createGame('hongguang', 3);
    saveTut(s, 3, false, 'yangzhou', st);
    const t = tutFor(s, false, st);
    expect(t.step).toBe(3); expect(t.hit).toBe('yangzhou');
    const old = { ...s, seed: 99, turn: 5 };
    expect(tutFor(old, false, st).step).toBe(9);
    expect(tutFor(old, true, st).step).toBe(0);
  });
  it('完成或关掉才写旧键；中途步骤不写', () => {
    const st = memStore();
    const s = createGame('hongguang', 1);
    saveTut(s, 1, false, null, st);
    expect(st.get(HINT_KEY)).toBeNull();
    saveTut(s, 4, true, 'nanjing', st);
    expect(st.get(HINT_KEY)).toBe('9');
    expect(tutFor(s, false, st)).toMatchObject({ step: 4, loop: true });
  });
  it('版本升级：保留“看过序章”，旧教学步骤作废', () => {
    const st = memStore();
    st.set(ONBOARD_KEY, JSON.stringify({ v: 0, prologue: 'seen', tut: { run: 'x', step: 2, loop: false } }));
    const o = readOnboard(st);
    expect(o.prologue).toBe('seen'); expect(o.tut).toBeUndefined();
    writeOnboard({ prologue: 'seen' }, st);
    expect(JSON.parse(st.get(ONBOARD_KEY)!).v).toBe(1);
  });
  it('坏数据不挡开局', () => {
    const st = memStore();
    st.set(ONBOARD_KEY, '{坏');
    expect(readOnboard(st).prologue).toBe('');
  });
  it('存储被禁用：本次会话仍记得，写入返回 false', () => {
    // node 里没有 localStorage：localStore 退回内存
    expect(localStore.set('nanming:test-onboard', '1')).toBe(false);
    expect(localStore.get('nanming:test-onboard')).toBe('1');
  });
});
