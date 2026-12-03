import './assets/fonts/fonts.css';
import './ui/style.css';
import { App } from './ui/app';
import { browserKV } from './ui/storage';
import { saveMeta, loadFrom, type Slot } from './core/save';
import { versionLabel } from './ui/version';
import { loadPrefs, applyPrefs } from './ui/prefs';
import { installErrorHandler } from './ui/errors';

// 存档记下写入时的版本号（规格 C6-4）；设置先用上（C6-1），画质要在建地图之前定
saveMeta.app = versionLabel();
const prefs = loadPrefs();
applyPrefs(prefs);
const local = browserKV();
// 存档双写（规格 C2-1）：IndexedDB 校对异步进行，模块按需取来、不进首屏 JS。先建地图（地形图同时开始加载），
// 校对完再画标题页——“继续”才读得到从 IndexedDB 补回的存档
const dual = import('./ui/persist').then(m => m.openPersistentKV(local)).catch(() => null);
const app = new App(local, { title: false });
app.autoBattle = prefs.battle === 'auto';
// 未处理的错误：提示卡 + 本地记录（C6-2、C6-3），错误记录与存档分开存
installErrorHandler(app, browserKV());
(window as any).NM_saveApp = (slot: Slot = 'auto') => loadFrom(app.kv, slot)?.app;   // 自动化测试：存档里记下的版本号
void dual.then(kv => {
  if (kv) app.kv = kv;
  if (!app.s && !document.querySelector('#title .title-in')) app.showTitle();
});
// 新版上线后旧页面取不到已换名的资源：提示刷新，而不是报一串英文错误
window.addEventListener('vite:preloadError', (e) => {
  e.preventDefault();
  app.toast('游戏已更新，请刷新页面后继续（读“自动存档”即可接着玩）', 'info', 'alert');
});
