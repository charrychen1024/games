/* 标题页加载进度（规格 C3-3）：程序、存档到了才有标题页；之后等字体、海岸线、地形图。
 * 2026-12-05 玩家意见：资源没加载完，「开始」应置灰。故加载完成后回调 onReady 放行按钮；
 * 地形取不到时不能把玩家永远挡在门外，超过 MAX_MS 也放行（地图先以纯色底显示）。
 * 2026-12-06 启动加载方案第五节：等待时给一则精选短内容（史事／识地／玩法），首条与内联启动画面同一条；
 * 前 8 秒不自动换，之后才可淡切，一轮最多 3 条；减少动态效果时不自动轮播。内容不延长等待，也不挡失败卡。 */
import { h } from '../dom';
import { LOAD_NOTES, FIRST_NOTE, NOTE_MS, nextNote, type LoadNote } from '../../data/onboarding';
import { isReduced } from '../motion';

export interface LoadFlags { fonts: boolean; land: boolean; relief: boolean }
export const LOAD_STEPS: [keyof LoadFlags | 'code' | 'saves', string][] = [['code', '程序'], ['saves', '存档'], ['fonts', '字体'], ['land', '海岸'], ['relief', '地形']];
/** 步骤的作品说法（显示用）与技术含义（无障碍描述里保留） */
export const LOAD_LABEL: Record<string, string> = { 程序: '展开舆图', 存档: '翻检旧档', 字体: '备妥笔墨', 海岸: '描定江海', 地形: '晕染山川' };
export const LOAD_TECH: Record<string, string> = { 程序: '程序', 存档: '存档', 字体: '字体', 海岸: '海岸数据', 地形: '地形图' };

/** 已完成几步、下一步叫什么（全完成时 next 为 null） */
export function loadProgress(f: LoadFlags): { done: number; total: number; next: string | null } {
  const ok = (k: string) => k === 'code' || k === 'saves' || f[k as keyof LoadFlags];
  const done = LOAD_STEPS.filter(([k]) => ok(k)).length;
  return { done, total: LOAD_STEPS.length, next: LOAD_STEPS.find(([k]) => !ok(k))?.[1] ?? null };
}

/** 字体已settled：加载失败也算数（回退系统宋体），不能因为一个 404 让玩家干等（2026-12-06 代码审查 2.4） */
export const fontsReady = () => { try { return document.fonts.status === 'loaded'; } catch { return true; } };

/** 地图资源状态：取到或取失败都算这一步结束 */
export interface LoadMap { landReady: boolean; reliefReady: boolean; landFailed?: boolean; reliefFailed?: boolean }
export const landDone = (m: LoadMap) => m.landReady || !!m.landFailed;
export const reliefDone = (m: LoadMap) => m.reliefReady || !!m.reliefFailed;

/** 资源是否已了结（到齐或失败）：回到标题页时据此直接放行，不再闪一下灰（2026-12-05） */
export const assetsReady = (map: LoadMap) => fontsReady() && landDone(map) && reliefDone(map);

/** 第一屏是否已超时放行过：放行后标题页不再重等一轮 15 秒（2026-12-06 代码审查 2.4） */
let bootGaveUp = false;
export const bootReleased = () => bootGaveUp;

/** 续档提要（第 5.5 节）：只用已读出的存档标签，不另跑局势分析 */
export const saveNote = (label: string): LoadNote => ({ id: 'n-save', kind: '续档提要', title: '旧档犹存', text: `${label}。继续后从上次月初局面接着游玩。` });

/** 进度条：每 150ms 看一次，全部完成后淡出并移除；返回元素（已在 DOM 外则自停）。
 *  extra 为本次会话才有的候选（续档提要），只进“换一条”与后续候选，不替换首条。 */
export const LOAD_MAX_MS = 15000;
export function loadBar(map: LoadMap, onReady?: () => void, extra: LoadNote[] = []): HTMLElement {
  const t0 = Date.now();
  let fired = false;
  const ready = () => { if (!fired) { fired = true; onReady?.(); } };
  const bar = h('i'), label = h('small');
  // 进度条自己才是 progressbar，短内容另放一块（读屏才不会把内容当作进度条的装饰略过）
  const track = h('div', { class: 't-track', id: 'load-track', role: 'progressbar', 'aria-label': '载入进度' }, h('div', { class: 't-load-bar' }, bar), label);
  const el = h('div', { class: 't-load', id: 'load-bar' }, track);
  // 短内容：资源已到齐（从对局回到标题）就不放，免得一闪而过
  const shown: string[] = [];
  let note: HTMLElement | null = null, noteTimer = 0;
  const paint = (n: LoadNote) => {
    if (!note) return;
    note.dataset.note = n.id;
    (note.querySelector('.t-note-kind') as HTMLElement).textContent = n.kind;
    (note.querySelector('b') as HTMLElement).textContent = n.title;
    (note.querySelector('p') as HTMLElement).textContent = n.text;
  };
  const advance = () => {
    const n = nextNote(shown, extra);
    if (!n || !note) return;
    shown.push(n.id);
    requestAnimationFrame(() => { paint(n); if (!isReduced()) note?.animate?.([{ opacity: 0.25 }, { opacity: 1 }], { duration: 260 }); });
    arm();
  };
  const arm = () => {
    clearTimeout(noteTimer);
    if (isReduced() || !note || !nextNote(shown, extra)) return;
    noteTimer = window.setTimeout(() => { if (note?.isConnected) advance(); }, NOTE_MS);
  };
  if (!assetsReady(map)) {
    const first = LOAD_NOTES.find(n => n.id === FIRST_NOTE) ?? LOAD_NOTES[0];
    shown.push(first.id);
    note = h('div', { class: 't-note', id: 'load-note', 'data-note': first.id },
      h('span', { class: 't-note-kind' }, first.kind), h('b', null, first.title), h('p', null, first.text));
    el.append(note);   // 进度在上、短内容在下：先看见“在走”，再给东西读（2026-12-06 真机反馈）
    arm();
  }
  const stop = () => { clearTimeout(noteTimer); noteTimer = 0; };
  const tick = () => {
    const p = loadProgress({ fonts: fontsReady(), land: landDone(map), relief: reliefDone(map) });
    bar.style.width = Math.round(p.done / p.total * 100) + '%';
    track.setAttribute('aria-valuenow', String(p.done)); track.setAttribute('aria-valuemax', String(p.total));
    const tech = p.next ? LOAD_TECH[p.next] : '';
    label.textContent = p.next ? `${LOAD_LABEL[p.next]} · ${p.done}/${p.total}` : '载入完成';
    track.setAttribute('aria-label', p.next ? `载入进度 ${p.done}/${p.total}：${LOAD_LABEL[p.next]}（${tech}）` : '载入完成');
    if (!p.next) { ready(); stop(); el.classList.add('done'); el.dataset.done = '1'; setTimeout(() => el.remove(), 700); return; }
    if (Date.now() - t0 > LOAD_MAX_MS) { ready(); stop(); label.textContent = `${LOAD_LABEL[p.next ?? '地形']}未能载入，可先开始`; el.classList.add('done'); el.dataset.done = '1'; setTimeout(() => el.remove(), 1200); return; }
    setTimeout(() => { if (el.isConnected || !el.dataset.started) { el.dataset.started = '1'; tick(); } }, 150);
  };
  tick();
  return el;
}

/** 第一屏（内联启动画面）包办全部加载（2026-12-06 主创要求）：字体、海岸、地形都在这一屏等完，
 *  标题页出来即可直接玩，不再出现第二张加载卡。进度按真实五步走，短内容自动轮播、不给按钮。
 *  超过 LOAD_MAX_MS 也放行（地形先以纯色底显示），并把话说清楚。 */
export function runBoot(map: LoadMap, extra: LoadNote[] = []): Promise<void> {
  const boot = document.querySelector('#boot');
  if (!boot) return Promise.resolve();
  const bar = boot.querySelector('em') as HTMLElement | null;
  const track = boot.querySelector('i');
  const label = boot.querySelector('small');
  const note = boot.querySelector('#boot-note') as HTMLElement | null;
  const shown: string[] = note?.dataset.note ? [note.dataset.note] : [];
  let timer = 0;
  const paint = (n: LoadNote) => {
    if (!note) return;
    note.dataset.note = n.id;
    (note.querySelector('b') as HTMLElement).textContent = n.title;
    (note.querySelector('p') as HTMLElement).textContent = n.text;
  };
  const arm = () => {
    clearTimeout(timer);
    if (isReduced() || !note || !nextNote(shown, extra)) return;
    timer = window.setTimeout(() => {
      const n = nextNote(shown, extra);
      if (!n || !note?.isConnected) return;
      shown.push(n.id);
      paint(n);
      if (!isReduced()) note.animate?.([{ opacity: 0.25 }, { opacity: 1 }], { duration: 260 });
      arm();
    }, NOTE_MS);   // 定时轮播，与加载进度无关（2026-12-06 主创要求）
  };
  arm();
  const t0 = Date.now();
  return new Promise(resolve => {
    const finish = (why?: string) => {
      clearTimeout(timer);
      if (why && label) label.textContent = why;
      // 让玩家看清最后一步再换页，别一闪
      setTimeout(resolve, why ? 1100 : 220);
    };
    const tick = () => {
      if (!boot.isConnected) { clearTimeout(timer); resolve(); return; }   // 已被失败卡或标题页接管
      const p = loadProgress({ fonts: fontsReady(), land: landDone(map), relief: reliefDone(map) });
      if (bar) bar.style.width = Math.round(p.done / p.total * 100) + '%';
      track?.setAttribute('aria-valuenow', String(p.done));
      if (label) label.textContent = p.next ? `${LOAD_LABEL[p.next]} · ${p.done}/${p.total}` : '载入完成';
      track?.setAttribute('aria-label', p.next ? `载入进度 ${p.done}/${p.total}：${LOAD_LABEL[p.next]}（${LOAD_TECH[p.next]}）` : '载入完成');
      // 取失败的也算了结，但要说清是哪一项没成（2026-12-06 代码审查 2.4：字体失败也写「地形未能载入」）
      if (!p.next) {
        const missed = [!map.reliefReady && map.reliefFailed ? '地形' : '', !map.landReady && map.landFailed ? '海岸' : ''].filter(Boolean);
        finish(missed.length ? `${missed.join('与')}未能载入，可先开始` : undefined);
        return;
      }
      if (Date.now() - t0 > LOAD_MAX_MS) { bootGaveUp = true; finish(`${LOAD_LABEL[p.next]}未能载入，可先开始`); return; }
      setTimeout(tick, 120);
    };
    tick();
  });
}
