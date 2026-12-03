/* 南明 · 画面回归（规格 A-V2）：固定种子、冻结时钟、简化演出，拍 10 个关键画面，与基准逐像素比对。
 * 用法（先 npm run build）：
 *   node tools/shot-regress.mjs base   拍基准，存入 test-results/regress-base/
 *   node tools/shot-regress.mjs        拍当前画面存入 test-results/regress-cur/，与基准比对，差异 ≥ 0.5% 的画面判为不通过
 * 端口：NM_REGRESS_PORT（默认 8242）。只拍部分画面：NM_REGRESS_ONLY=title,city
 * 定时器、requestAnimationFrame、Date 都由 Playwright 假时钟驱动，Math.random 换成固定种子，谷歌字体请求一律拦下（用本机后备字体），
 * 这样同一份代码前后两次拍出的画面逐像素一致。 */
import { serve } from './serve.mjs';
import pw from './pw.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const mode = process.argv[2] === 'base' ? 'base' : 'cmp';
const PORT = Number(process.env.NM_REGRESS_PORT ?? 8242);
const BASE = 'test-results/regress-base', CUR = 'test-results/regress-cur', DIFF = 'test-results/regress-diff';
const OUT = mode === 'base' ? BASE : CUR;
const LIMIT = 0.5;   // 百分比
const only = process.env.NM_REGRESS_ONLY?.split(',');
fs.mkdirSync(OUT, { recursive: true });

const server = await serve(PORT);
const browser = await pw.chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
await ctx.addInitScript(() => {
  // 固定种子的随机数（mulberry32）
  let a = 20261202;
  Math.random = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  try { localStorage.setItem('nanming:motion', 'reduced'); } catch { /* 无存储时照常 */ }
});
const page = await ctx.newPage();
await page.clock.install({ time: new Date('2026-12-02T08:00:00') });
await page.clock.pauseAt(new Date('2026-12-02T08:00:01'));   // 停住自然流逝，只由 runFor 推进
const errors = [];
page.on('pageerror', e => errors.push(e.message));
const run = ms => page.clock.runFor(ms);
const shots = [];
async function shot(name) {
  if (only && !only.includes(name)) return;
  await page.mouse.move(1439, 899);   // 鼠标挪到角落，不留悬停提示
  await run(50);
  const file = path.join(OUT, name + '.png');
  await page.screenshot({ path: file, animations: 'disabled', caret: 'hide' });
  shots.push(name);
}

await page.goto(`http://127.0.0.1:${PORT}/`);
// 等底图载入只用真实时间，不推假时钟：每次拍摄的假时间轴从同一刻起步
for (let t = 0; t < 20000 && !(await page.evaluate(() => !!window.NM?.map?.reliefReady).catch(() => false)); t += 100) await new Promise(r => setTimeout(r, 100));
// 冻结装饰时钟：行军虚线的流动相位、旗帜摆动等不随拍照时刻变化，同一份构建连拍两次差异近于 0
await page.evaluate(() => { NM.map.freezeDeco = 0; NM.map.invalidate(); });
await run(3500);
await shot('title');

await page.click('#btn-new'); await run(2000);
await shot('pick');

await page.click('#pick-hongguang'); await page.click('#pick-go'); await run(1500);
await page.click('#intro').catch(() => {}); await run(2500);
await shot('map');

await page.evaluate(() => { NM.map.focus('nanjing', 2); NM.selectNode('nanjing'); }); await run(1200);
await shot('city');

await page.evaluate(() => { const s = NM.s; const a = Object.values(s.armies).find(x => x.faction === s.player); NM.map.focus(a.location ?? a.node ?? 'nanjing', 2); NM.selectArmy(a.id); }); await run(1200);
await shot('army');

await page.evaluate(() => { NM.formRecruit('nanjing'); }); await run(1000);
await shot('form');
await page.evaluate(() => NM.closeModal()); await run(600);

await page.evaluate(() => NM.openDiplomacy()); await run(1000);
await shot('diplomacy');
await page.evaluate(() => NM.closeModal()); await run(600);

// 推进一个月：抉择选第一项，战斗交给部将，军情一路跳过，直到月报出现
await page.evaluate(() => { NM.autoBattle = true; });
await page.click('#btn-next');
let newsShot = false;   // 战报卡：本月第一张军情卡
for (let t = 0; t < 120000; t += 200) {
  const st = await page.evaluate(() => ({
    choice: !!document.querySelector('[data-choice]'),
    battle: !!document.querySelector('#battle .shud') && !document.querySelector('#battle')?.classList.contains('hidden'),
    skip: !!document.querySelector('#news-skip'),
    summary: !!document.querySelector('#summary-ok'),
    done: !NM.resolving,
  }));
  if (st.summary) { await run(1200); await shot('summary'); await page.click('#summary-ok'); await run(800); break; }
  if (st.choice) await page.click('[data-choice="0"]').catch(() => {});
  else if (st.battle) await page.evaluate(() => window.NM_siegeSkip?.());
  else if (st.skip) { if (!newsShot) { newsShot = true; await run(1500); await shot('card'); } await page.click('#news-skip').catch(() => {}); }
  else if (st.done) break;
  await run(200);
}
await run(1500);
await page.evaluate(() => { NM.map.view.selected = null; NM.map.view.selectedArmy = null; document.querySelector('#panel')?.classList.add('hidden'); NM.openReport(); }); await run(1200);
await shot('report');

// 攻城战场
await page.evaluate(() => { void window.NM_testBattle('siege', 'def'); }); await run(2500);
await shot('siege');

await browser.close(); server.close();
if (errors.length) console.log('页面报错：' + errors.join(' | '));

if (mode === 'base') { console.log(`基准已存入 ${BASE}/：${shots.join('、')}`); process.exit(errors.length ? 1 : 0); }

fs.mkdirSync(DIFF, { recursive: true });
let bad = 0;
for (const name of shots) {
  const fa = path.join(BASE, name + '.png');
  if (!fs.existsSync(fa)) { console.log(`  ? ${name}：没有基准`); bad++; continue; }
  const A = PNG.sync.read(fs.readFileSync(fa)), B = PNG.sync.read(fs.readFileSync(path.join(CUR, name + '.png')));
  if (A.width !== B.width || A.height !== B.height) { console.log(`  ✗ ${name}：尺寸不同`); bad++; continue; }
  const D = new PNG({ width: A.width, height: A.height });
  let n = 0;
  for (let i = 0; i < A.data.length; i += 4) {
    const d = Math.max(Math.abs(A.data[i] - B.data[i]), Math.abs(A.data[i + 1] - B.data[i + 1]), Math.abs(A.data[i + 2] - B.data[i + 2]));
    const off = d > 24;
    if (off) n++;
    D.data[i] = off ? 255 : A.data[i] >> 2; D.data[i + 1] = off ? 0 : A.data[i + 1] >> 2; D.data[i + 2] = off ? 0 : A.data[i + 2] >> 2; D.data[i + 3] = 255;
  }
  const p = n / (A.width * A.height) * 100;
  if (n) fs.writeFileSync(path.join(DIFF, name + '.png'), PNG.sync.write(D));
  const ok = p < LIMIT;
  if (!ok) bad++;
  console.log(`  ${ok ? '✓' : '✗'} ${name}  ${p.toFixed(3)}%`);
}
console.log(bad ? `画面回归：${bad} 个画面超出 ${LIMIT}%（差异图见 ${DIFF}/）` : `画面回归：${shots.length} 个画面全部通过`);
process.exit(bad || errors.length ? 1 : 0);
