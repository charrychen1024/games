/* 南明 · 性能测量（规格 A4-7）：node tools/perf.mjs（先 npm run build）
 * 固定局面（弘光、种子 1）、1280×720、像素倍率 2。输出：
 *   首屏传输量（标题可交互前加载的 JS/CSS，按 gzip 计）、标题可交互时间、
 *   地图静止时每秒重画次数（标准画质 / 节能画质）、平移时单帧耗时（中位数、95 分位）、战斗中的帧率。
 * 结果写入 test-results/perf.json（PERF_OUT 可改）；PERF_LABEL 给这次测量起名，便于前后对比。
 * 端口：NM_PERF_PORT，默认 8252。
 * 限速模式（C-V3）：PERF_NET=fast4g（或 slow4g）只量首次、再次打开到标题可点击的时间，见下。
 * 平板替代指标（规格 D5-2）：PERF_VIEWPORT=1180x820 PERF_CPU=4 PERF_TOUCH=1 PERF_BATTLE=siege PERF_GATE=d5
 *   视口、CPU 降速倍数（CDP Emulation.setCPUThrottlingRate）、触屏上下文（平板档位）、量攻城战而非野战；门槛为平移 95 分位 ≤ 16ms、战场 ≥ 50fps。
 * 手机替代指标（规格 E5-3）：PERF_VIEWPORT=844x390 PERF_CPU=6 PERF_TOUCH=1 PERF_BATTLE=siege PERF_GATE=e5
 *   门槛为平移 95 分位 ≤ 24ms、攻城战场 ≥ 30fps，另查首屏 JS gzip ≤ 250KB。 */
import { serve } from './serve.mjs';
import pw from './pw.mjs';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.NM_PERF_PORT ?? (process.env.PERF_GATE === 'e5' ? 8314 : 8252));
const OUT = process.env.PERF_OUT ?? 'test-results/perf.json';
const LABEL = process.env.PERF_LABEL ?? 'run';
const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const base = `http://127.0.0.1:${PORT}/`;

const server = await serve(PORT);
const browser = await pw.chromium.launch({ headless: !process.env.HEADED });

/* ---------- 限速模式（验收 C-V3）：PERF_NET=fast4g ----------
 * 模拟“快速 4G”（Chrome 开发者工具同名预设：下行 9Mbps、上行 1.5Mbps、往返 165ms），量首次打开与再次打开（Service Worker 生效）到标题页可点击的时间。
 * 门槛：首次 ≤ 4 秒，再次 ≤ 1.5 秒；PERF_GATE=1 时不达标即非零退出。 */
const NETS = { fast4g: { latency: 165, downloadThroughput: 9e6 / 8, uploadThroughput: 1.5e6 / 8 }, slow4g: { latency: 562.5, downloadThroughput: 1.6e6 / 8, uploadThroughput: 0.75e6 / 8 } };
if (process.env.PERF_NET) {
  const net = NETS[process.env.PERF_NET];
  if (!net) { console.log('PERF_NET 只认 ' + Object.keys(NETS).join(' / ')); process.exit(2); }
  const nctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  const open = async () => {
    const p = await nctx.newPage();
    const cdp = await nctx.newCDPSession(p);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, ...net });
    const t = Date.now();
    await p.goto(base, { waitUntil: 'commit' });
    await p.waitForSelector('#btn-new', { state: 'visible', timeout: 30000 });
    await p.locator('#btn-new').click({ trial: true });   // 可点击：可见、不被遮挡、能接收点击
    return { p, ms: Date.now() - t };
  };
  const first = await open();
  // 等 Service Worker 装好、资源进缓存，再关页重开
  await first.p.evaluate(() => navigator.serviceWorker?.ready.then(r => !!r.active)).catch(() => false);
  await first.p.waitForTimeout(1500);
  await first.p.close();
  const second = await open();
  const sw = await second.p.evaluate(() => !!navigator.serviceWorker?.controller);
  await second.p.close();
  const r = { label: LABEL, at: new Date().toISOString(), net: process.env.PERF_NET, firstOpenMs: first.ms, secondOpenMs: second.ms, swControlled: sw };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  let prev = {};
  try { prev = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { /* 首次 */ }
  prev['net:' + LABEL] = r;
  fs.writeFileSync(OUT, JSON.stringify(prev, null, 2));
  const ok1 = first.ms <= 4000, ok2 = second.ms <= 1500 && sw;
  console.log(`南明首屏 · ${process.env.PERF_NET}
  首次打开到标题可点击  ${first.ms}ms  ${ok1 ? '✓' : '✗'}（≤ 4000）
  再次打开（SW${sw ? '已接管' : '未接管'}）  ${second.ms}ms  ${ok2 ? '✓' : '✗'}（≤ 1500）
  → ${OUT}`);
  await browser.close();
  server.close();
  process.exit(process.env.PERF_GATE && !(ok1 && ok2) ? 1 : 0);
}
const [VW, VH] = (process.env.PERF_VIEWPORT ?? '1280x720').split('x').map(Number);
const CPU = Number(process.env.PERF_CPU ?? 1);
const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2, hasTouch: !!process.env.PERF_TOUCH });
// 外网字体会拖住 load 事件，且与本项目代码无关：一律拦掉
await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
const page = await ctx.newPage();
// 启动期主线程阻塞（2026-12-05 审查 D1）：地形着色曾整幅一次画完，占住主线程近半秒。
// 本机 Chrome 的 Long Tasks API 不出数据（300ms 忙循环也记不到），改用心跳：宏任务链量相邻两次心跳的间隔，
// 间隔就是主线程被占住的时间，与内核支不支持 longtask 无关。
await page.addInitScript(() => {
  window.__hb = { max: 0, gaps: [], until: 0 };
  const ch = new MessageChannel();
  let last = performance.now();
  ch.port1.onmessage = () => {
    const now = performance.now(), gap = now - last; last = now;
    if (gap > window.__hb.max) window.__hb.max = gap;
    if (gap >= 50) window.__hb.gaps.push(Math.round(gap));
    if (!window.__hb.until) ch.port2.postMessage(0);
  };
  ch.port2.postMessage(0);
});
if (CPU > 1) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: CPU });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
const wait = ms => page.waitForTimeout(ms);
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2) : null; };

/* ---------- 首屏：标题可交互前取了哪些资源 ---------- */
const loaded = [];
page.on('response', r => { const u = r.url(); if (u.startsWith(base)) loaded.push(u.slice(base.length).split('?')[0] || 'index.html'); });
const t0 = Date.now();
await page.goto(base, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#btn-new', { state: 'visible' });
await page.waitForFunction(() => !!window.NM);
const titleMs = Date.now() - t0;
// 地形着色画完为止的长任务（含标题页之后的底图重画）
await page.waitForFunction(() => !!window.NM?.map?.reliefReady, null, { timeout: 20000 }).catch(() => {});
if (process.env.PERF_LT_PROBE) { await page.evaluate(() => { const t = performance.now(); while (performance.now() - t < 300) { /* 探针：确认心跳量得到阻塞 */ } }); await wait(100); }
const bootHb = await page.evaluate(() => { window.__hb.until = 1; return { max: Math.round(window.__hb.max), gaps: window.__hb.gaps }; });
const bootTasks = bootHb.gaps;
const bootLongMax = bootHb.max;
const firstLoad = [...new Set(loaded)];
const sizeOf = f => { try { const b = fs.readFileSync(path.join(DIST, f)); return { raw: b.length, gz: zlib.gzipSync(b, { level: 9 }).length }; } catch { return { raw: 0, gz: 0 }; } };
// 首屏必需：index.html 引用的入口脚本、modulepreload 与样式（空闲时预取的分包不算）
const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
const critical = [...html.matchAll(/<(?:script[^>]*\ssrc|link[^>]*\shref)="\.?\/?([^"]+\.(?:js|css))"/g)].map(m => m[1]);
const sum = (list, ext) => list.filter(f => f.endsWith(ext)).reduce((m, f) => { const s = sizeOf(f); return { raw: m.raw + s.raw, gz: m.gz + s.gz }; }, { raw: 0, gz: 0 });
const js = sum(critical, '.js'), css = sum(critical, '.css'), early = sum(firstLoad, '.js');
const allJs = fs.readdirSync(path.join(DIST, 'assets')).filter(f => f.endsWith('.js')).map(f => ({ f, ...sizeOf('assets/' + f) }));

/* ---------- 开局：固定局面 ---------- */
await page.evaluate(() => { NM.start(NM_presets.createGame('hongguang', 1), false); });
await wait(1500);
// 收起开局提示与月报，留下纯地图
await page.evaluate(() => { for (const id of ['#hint', '#report', '#panel']) document.querySelector(id)?.classList.add('hidden'); NM.map.view.selected = null; NM.map.view.selectedArmy = null; NM.map.view.beacon = null; });
// 计数：包住 map.render，记次数与耗时
await page.evaluate(() => {
  const m = NM.map, raw = m.render.bind(m);
  window.__perf = { n: 0, ms: [] };
  m.render = (t) => { const a = performance.now(); raw(t); window.__perf.n++; window.__perf.ms.push(performance.now() - a); };
});
const setQuality = q => page.evaluate(q => window.NM_quality?.set(q), q);
async function idleRate(ms = 3000) {
  await wait(600);
  await page.evaluate(() => { window.__perf.n = 0; window.__perf.ms = []; });
  await wait(ms);
  return page.evaluate(ms => +(window.__perf.n / (ms / 1000)).toFixed(1), ms);
}
await setQuality('standard');
const idleStd = await idleRate();
await setQuality('eco');
const idleEco = await idleRate();
await setQuality('standard');

/* ---------- 平移：每帧挪镜头，量 render 的耗时 ---------- */
const pan = await page.evaluate(touch => new Promise(res => {
  const m = NM.map; m.target = null;
  const x0 = m.cam.x; let k = 0;
  // 先预热几帧，再量 180 帧
  window.__perf.ms = [];
  const step = () => {
    k++;
    // 与手指拖动同一入口（map.pan）：按屏幕像素挪镜头
    if (touch) { const nx = x0 + Math.sin(k / 30) * 260; m.pan((m.cam.x - nx) * m.cam.z, -Math.cos(k / 30) * 1.5 * m.cam.z); }
    else { m.cam.x = x0 + Math.sin(k / 30) * 260; m.cam.y += Math.cos(k / 30) * 1.5; }
    m.invalidate?.();
    if (k === 20) window.__perf.ms = [];
    if (k < 200) requestAnimationFrame(step); else res(window.__perf.ms.slice());
  };
  requestAnimationFrame(step);
}), !!process.env.PERF_TOUCH);

/* ---------- 战斗：野战一场，量 3 秒帧率 ---------- */
let battleFps = null;
try {
  const kind = process.env.PERF_BATTLE === 'siege' ? 'siege' : 'field';
  await page.evaluate(k => { window.__b = NM_testBattle(k, k === 'siege' ? 'att' : 'def'); }, kind);
  await page.waitForSelector('#battle .shud', { state: 'visible', timeout: 30000 });
  await wait(1500);
  // 攻城：开战前有方略卡，点“亲自攻城”开打，再点全军进攻让营伍动起来
  if (kind === 'siege') { await page.click('#att-assault').catch(() => {}); await wait(500); await page.click('#all-assault').catch(() => {}); await wait(1500); }
  battleFps = await page.evaluate(() => new Promise(res => {
    let n = 0; const a = performance.now(); const gaps = []; let last = a;
    const f = (t) => { n++; gaps.push(t - last); last = t; if (t - a < 3000) requestAnimationFrame(f); else res({ fps: +(n / ((t - a) / 1000)).toFixed(1), longFrames: gaps.filter(g => g > 33).length }); };
    requestAnimationFrame(f);
  }));
  await page.evaluate(() => window.NM_siegeSkip?.());
} catch (e) { errors.push('battle: ' + e.message); }

const result = {
  label: LABEL, at: new Date().toISOString(), viewport: `${VW}x${VH}@2`, cpuThrottle: CPU, touch: !!process.env.PERF_TOUCH, battleKind: process.env.PERF_BATTLE === 'siege' ? 'siege' : 'field',
  firstLoad: { files: critical, jsRaw: js.raw, jsGzip: js.gz, cssGzip: css.gz, loadedBeforeInteractive: firstLoad.filter(f => /\.(js|css)$/.test(f)), jsGzipBeforeInteractive: early.gz },
  allJs,
  titleInteractiveMs: titleMs,
  idleRedrawsPerSec: { standard: idleStd, eco: idleEco },
  panFrameMs: { median: q(pan, 0.5), p95: q(pan, 0.95), n: pan.length },
  battle: battleFps,
  bootLongTaskMs: bootLongMax,
  bootLongTasks: bootTasks.filter(n => n >= 50),
  errors,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
let prev = {};
try { prev = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { /* 首次 */ }
prev[LABEL] = result; prev.latest = LABEL;
fs.writeFileSync(OUT, JSON.stringify(prev, null, 2));
const kb = n => (n / 1024).toFixed(1) + 'KB';
console.log(`南明性能 · ${LABEL}
  首屏 JS  ${kb(js.raw)}（gzip ${kb(js.gz)}）  CSS gzip ${kb(css.gz)}  （标题可交互前实际取到 JS gzip ${kb(early.gz)}，含空闲预取）
  标题可交互  ${titleMs}ms  启动最长任务 ${bootLongMax}ms（≥50ms 的 ${bootTasks.filter(n => n >= 50).length} 个）
  静止重画  标准 ${idleStd}/s  节能 ${idleEco}/s
  平移单帧  中位 ${result.panFrameMs.median}ms  95分位 ${result.panFrameMs.p95}ms
  战斗帧率  ${battleFps ? battleFps.fps + 'fps（长帧 ' + battleFps.longFrames + '）' : '—'}
  ${errors.length ? '报错：' + errors.join(' | ') : '无报错'}
  → ${OUT}`);
await browser.close();
server.close();
// A-V7 门槛：PERF_GATE=1 时不达标即非零退出
if (process.env.PERF_GATE === 'd5') {
  const bad = [];
  if (result.panFrameMs.p95 > 16) bad.push(`平移 95 分位 ${result.panFrameMs.p95}ms > 16`);
  if (!battleFps || battleFps.fps < 50) bad.push(`战场 ${battleFps?.fps ?? '—'}fps < 50`);
  if (bad.length) { console.log('  D5-2 未达标：' + bad.join('；')); process.exit(1); }
  console.log('  D5-2 达标');
} else if (process.env.PERF_GATE === 'e5') {
  const bad = [];
  if (result.panFrameMs.p95 > 24) bad.push(`平移 95 分位 ${result.panFrameMs.p95}ms > 24`);
  if (!battleFps || battleFps.fps < 30) bad.push(`攻城战场 ${battleFps?.fps ?? '—'}fps < 30`);
  if (js.gz > 250 * 1024) bad.push(`首屏 JS gzip ${kb(js.gz)} > 250KB`);
  if (bad.length) { console.log('  E5-3 未达标：' + bad.join('；')); process.exit(1); }
  console.log('  E5-3 达标');
} else if (process.env.PERF_GATE) {
  const bad = [];
  if (idleEco > 2) bad.push(`静止重画 ${idleEco}/s > 2`);
  if (result.panFrameMs.p95 > 12) bad.push(`平移 95 分位 ${result.panFrameMs.p95}ms > 12`);
  if (js.gz > 250 * 1024) bad.push(`首屏 JS gzip ${kb(js.gz)} > 250KB`);
  if (bootLongMax > 200) bad.push(`启动最长任务 ${bootLongMax}ms > 200（地形着色应分片）`);
  if (bad.length) { console.log('  未达标：' + bad.join('；')); process.exit(1); }
}
