import './assets/fonts/fonts.css';
import './ui/style.css';
import { App } from './ui/app';
import { browserKV } from './ui/storage';
import { saveMeta, loadFrom, type Slot } from './core/save';
import { runBoot, saveNote, LOAD_MAX_MS } from './ui/screens/loading';
import { versionLabel } from './ui/version';
import { loadPrefs, applyPrefs } from './ui/prefs';
import { installErrorHandler, recordError } from './ui/errors';

// 程序已跑到这里：把内联启动画面的进度条推到第一步完成（真实里程碑，不是伪造百分比）。
// 标题页画出来后由五步真实进度接手，数值只增不减（2026-12-06 真机反馈：要看得出在走）
{
  const bar = document.querySelector('#boot em') as HTMLElement | null;
  const lab = document.querySelector('#boot small');
  const track = document.querySelector('#boot i');
  if (bar) bar.style.width = '20%';
  if (lab) lab.textContent = '翻检旧档 · 1/5';
  track?.setAttribute('aria-valuenow', '1');
}

// 存档记下写入时的版本号（规格 C6-4）；设置先用上（C6-1），画质要在建地图之前定
saveMeta.app = versionLabel();
const prefs = loadPrefs();
applyPrefs(prefs);
const local = browserKV();
// 存档双写（规格 C2-1）：IndexedDB 校对异步进行，模块按需取来、不进首屏 JS。先建地图（地形图同时开始加载），
// 校对完再画标题页——“继续”才读得到从 IndexedDB 补回的存档
const dual = import('./ui/persist').then(m => m.openPersistentKV(local)).catch(() => null);
/** 启动失败／久无进展的兜底（2026-12-05 审查 D4）：不留一张永远转的「载入中」，
 *  写清原因，给「再试一次」与「清掉本机数据重来」两条出路。 */
function bootFail(why: string, detail?: string) {
  const boot = document.querySelector('#boot');
  if (!boot || boot.querySelector('.boot-fail')) return;
  try { recordError(local, detail ?? why, 'boot'); } catch { /* 存储不可用也要把话说出来 */ }
  boot.setAttribute('role', 'alert');
  boot.removeAttribute('aria-label');
  const box = document.createElement('div');
  box.className = 'boot-fail';
  const b = document.createElement('b'); b.textContent = why; b.className = 'boot-why';
  const p = document.createElement('p'); p.textContent = detail ? detail.slice(0, 200) : '';
  const again = document.createElement('button'); again.textContent = '再试一次'; again.onclick = () => location.reload();
  box.append(b, p, again);
  boot.querySelector('i')?.remove();
  boot.querySelector('small')?.remove();
  boot.querySelector('.boot-note')?.remove();   // 失败原因与重试优先于等待时的短内容（方案 5.6）
  boot.append(box);
}
// 启动期的错误在装好界面之前也可能发生：先记一笔并显示兜底，随后由 installErrorHandler 接管
const early = (e: unknown) => bootFail('游戏没能载入', e instanceof Error ? e.message : String(e));
window.addEventListener('error', ev => { if (ev.error || ev.message) early(ev.error ?? ev.message); });
window.addEventListener('unhandledrejection', ev => early(ev.reason));
let app: App;
try {
  app = new App(local, { title: false });
} catch (e) {
  bootFail('游戏没能载入', e instanceof Error ? e.message : String(e));
  throw e;
}
app.autoBattle = prefs.battle === 'auto';
// 未处理的错误：提示卡 + 本地记录（C6-2、C6-3），错误记录与存档分开存
installErrorHandler(app, browserKV());
// 迟迟没出现标题页或棋盘（画布取不到上下文、脚本卡住等）：给出兜底而不是干等。
// 第一屏最多等到 LOAD_MAX_MS 才放行，再加一秒多让玩家看清「地形未能载入」；所以要等过这段时间还没动才算卡死
// （原先的十二秒比它早，正常慢载会误报「载入太久」）
setTimeout(() => {
  if (!app.s && !document.querySelector('#title .title-in')) bootFail('载入太久，没能开始', '多半是浏览器不支持画布，或网络中断。可点「再试一次」，或换个浏览器。');
}, LOAD_MAX_MS + 2000);
(window as any).NM_saveApp = (slot: Slot = 'auto') => loadFrom(app.kv, slot)?.app;   // 自动化测试：存档里记下的版本号
void dual.then(async kv => {
  if (kv) app.kv = kv;
  if (app.s || document.querySelector('#title .title-in')) return;
  // 全部资源在第一屏等完（2026-12-06 主创要求）：标题页出来即可直接玩，不再出现第二张加载卡
  const auto = loadFrom(app.kv, 'auto');
  await runBoot(app.map, auto ? [saveNote(auto.label)] : []);
  if (!app.s && !document.querySelector('#title .title-in')) app.showTitle();
});
// 关页、切后台前把排队的双写发出去（2026-12-05 审查 A9）：不能指望 unload 里还能 await
const flushOut = () => { try { void app.kv.flush?.(); } catch { /* 关页途中失败就算了 */ } };
window.addEventListener('pagehide', flushOut);
document.addEventListener('visibilitychange', () => { if (document.hidden) flushOut(); });
// 新版上线后旧页面取不到已换名的资源：提示刷新，而不是报一串英文错误
window.addEventListener('vite:preloadError', (e) => {
  e.preventDefault();
  app.toast('游戏已更新，请刷新页面后继续（读“自动存档”即可接着玩）', 'info', 'alert');
});
