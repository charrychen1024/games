/* 查找 Playwright：依次尝试 PLAYWRIGHT_CORE 环境变量、项目依赖 playwright-core / playwright、
 * 本机 Homebrew 下 agent-browser 自带的 playwright-core。都找不到时给出安装提示。
 * 选浏览器（规格 C4-2）：PW_BROWSER=chromium（默认）| webkit | firefox，用 pw.launch() 启动所选浏览器；
 * 需要先装对应内核：npx playwright-core install webkit（或 firefox、chromium）。 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const candidates = [
  process.env.PLAYWRIGHT_CORE,
  'playwright-core',
  'playwright',
  '/opt/homebrew/lib/node_modules/agent-browser/node_modules/playwright-core',
].filter(Boolean);
let pw = null;
for (const c of candidates) { try { pw = require(c); break; } catch { /* 试下一个 */ } }
if (!pw) {
  console.error('找不到 Playwright。请先安装：npm i -D playwright-core && npx playwright-core install chromium\n或设置 PLAYWRIGHT_CORE=<playwright-core 所在目录>。');
  process.exit(2);
}
// Playwright 自带的浏览器缺失（缓存被清理等）时，改用本机安装的 Google Chrome
const launch0 = pw.chromium.launch.bind(pw.chromium);
pw.chromium.launch = async (opts = {}) => {
  try { return await launch0(opts); }
  catch (e) {
    if (!/Executable doesn't exist/.test(String(e?.message)) || opts.channel) throw e;
    console.error('（Playwright 自带浏览器缺失，改用本机 Chrome）');
    return launch0({ ...opts, channel: 'chrome' });
  }
};

export const BROWSERS = ['chromium', 'webkit', 'firefox'];
/** 所选浏览器名；写错时报错退出，不悄悄退回 Chromium */
export const browserName = (process.env.PW_BROWSER || 'chromium').toLowerCase();
if (!BROWSERS.includes(browserName)) { console.error(`PW_BROWSER=${browserName} 不认识，可选：${BROWSERS.join(' / ')}`); process.exit(2); }

/** 启动所选浏览器；WebKit、Firefox 内核缺失时提示安装命令 */
pw.launch = async (opts = {}) => {
  try { return await pw[browserName].launch(opts); }
  catch (e) {
    if (browserName !== 'chromium' && /Executable doesn't exist/.test(String(e?.message))) {
      console.error(`缺少 ${browserName} 内核。请运行：npx playwright-core install ${browserName}`);
      process.exit(2);
    }
    throw e;
  }
};
pw.browserName = browserName;
export default pw;
