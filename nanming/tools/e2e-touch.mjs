/* 南明 · 触屏端到端测试骨架：node tools/e2e-touch.mjs（先 npm run build）。规格 D 阶段继续扩充。
 * 在 hasTouch 的浏览器上下文里验证：输入方式切换（A2-8）、触屏两段确认（A2-5）、长按说明（A2-4）、
 * 捏合缩放与缩放按钮（A2-2、A2-3）、窗口缩放与旋转时的布局档位（A3-1、A-V8）。
 * 端口：NM_TOUCH_PORT（默认 8273）。 */
import { serve } from './serve.mjs';
import pw from './pw.mjs';

const PORT = Number(process.env.NM_TOUCH_PORT) || 8273;
let pass = 0, fail = 0;
const check = (name, ok, detail) => { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (detail ? '  [' + detail + ']' : '')); } };

const server = await serve(PORT);
const browser = await pw.launch();
console.log('浏览器：' + pw.browserName + '（触屏）');
const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: false, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const wait = ms => page.waitForTimeout(ms);
const visible = sel => page.locator(sel).first().isVisible().catch(() => false);
const cdp = pw.browserName === 'chromium' ? await ctx.newCDPSession(page) : null;
const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })) });
/** 长按：按住 ms 毫秒再松开 */
async function longPress(x, y, ms = 650) { await touch('touchStart', [[x, y]]); await wait(ms); await touch('touchEnd', []); }
const center = async sel => { const b = await page.locator(sel).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
/** 城在屏上的位置 */
const nodeXY = id => page.evaluate(id => { const m = NM.map; const r = m.canvas.getBoundingClientRect(); const p = window.NM_nodePt(id); const q = m.toScreen(p[0], p[1]); return [r.left + q[0], r.top + q[1]]; }, id);

try {
  await page.goto(`http://127.0.0.1:${PORT}/?sample`);
  await page.evaluate(() => { try { localStorage.clear(); localStorage.setItem('nanming:hint', '9'); } catch { /* */ } });
  await page.reload();
  await wait(1200);

  console.log('布局档位（A-V8）');
  const expectTier = p => p.evaluate(() => { const w = innerWidth, h = innerHeight, c = matchMedia('(pointer: coarse)').matches; return Math.min(w, h) < 600 ? 'phone' : w < 1100 || c ? 'tablet' : w >= 1380 ? 'wide' : 'desk'; });
  const sizes = [[1440, 900], [1280, 720], [1024, 768], [768, 1024], [844, 390], [390, 844], [1180, 820]];
  const seen = new Set();
  // 鼠标设备（wide、desk 可达）与触屏设备（主要输入为触屏时归 tablet）各走一遍
  const mctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const mp = await mctx.newPage();
  mp.on('pageerror', e => errors.push('[鼠标页] ' + e.message));
  await mp.goto(`http://127.0.0.1:${PORT}/?sample`); await mp.waitForTimeout(800);
  for (const [p, tag] of [[mp, '鼠标'], [page, '触屏']]) {
    for (const [w, h] of sizes) {
      await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(150);
      const got = await p.evaluate(() => document.documentElement.dataset.layout), want = await expectTier(p);
      seen.add(got);
      check(`A3-1 ${tag} ${w}×${h} 档位为 ${want}`, got === want, got);
    }
  }
  await mctx.close();
  check('A-V8 缩放与旋转中四档都切换到过', seen.size === 4, [...seen].join(','));
  check('A3-3 面板套上外壳形态（本期为侧栏）', await page.evaluate(() => document.querySelector('#panel')?.dataset.form === 'side'));

  console.log('开局（触屏）');
  await page.evaluate(() => NM.start(NM_presets.createGame('hongguang'), false));
  await wait(1200);
  await page.touchscreen.tap(600, 500);
  await wait(200);
  check('A2-8 点按之后 data-input 为 touch', await page.evaluate(() => document.documentElement.dataset.input) === 'touch');
  check('A2-3 触屏下显示地图缩放按钮', await visible('#zoom-in') && await visible('#zoom-out'));
  const z0 = await page.evaluate(() => NM.map.cam.z);
  await page.locator('#zoom-in').tap(); await wait(300);
  check('A2-3 点缩放按钮即放大（与 + 键同一命令）', await page.evaluate(() => NM.map.cam.z) > z0);

  if (cdp) {
    const za = await page.evaluate(() => NM.map.cam.z);
    await touch('touchStart', [[500, 400], [700, 400]]);
    for (let i = 1; i <= 6; i++) { await touch('touchMove', [[500 - i * 15, 400], [700 + i * 15, 400]]); await wait(16); }
    await touch('touchEnd', []);
    await wait(200);
    check('A2-2 双指捏合放大地图', await page.evaluate(() => NM.map.cam.z) > za * 1.1);
    const c0 = await page.evaluate(() => ({ ...NM.map.cam }));
    await touch('touchStart', [[600, 400]]);
    for (let i = 1; i <= 6; i++) { await touch('touchMove', [[600 + i * 20, 400]]); await wait(16); }
    await touch('touchEnd', []);
    await wait(200);
    check('A2-2 单指拖动平移地图', await page.evaluate(c => NM.map.cam.x < c.x - 1, c0));

    console.log('长按说明（A2-4）');
    const rep = await center('#btn-report');
    const repHidden = await page.evaluate(() => document.querySelector('#report').classList.contains('hidden'));
    await longPress(rep[0], rep[1]);
    await wait(150);
    check('A2-4 长按带说明的按钮：显示说明', await visible('#gtip') && /军情/.test(await page.locator('#gtip').innerText()));
    check('A2-4 长按不算点按：按钮功能没有触发', await page.evaluate(h => document.querySelector('#report').classList.contains('hidden') === h, repHidden));
    await wait(400);
    check('A2-4 松手后说明保留', await visible('#gtip'));
    await page.touchscreen.tap(560, 640); await wait(200);
    check('A2-4 点按别处说明收起', !(await visible('#gtip')));
  } else console.log('  （非 Chromium：跳过 CDP 多点触控项）');

  console.log('选目标两段确认（A2-5）');
  const pick = await page.evaluate(() => {
    const s = NM.s;
    for (const a of Object.values(s.armies)) {
      if (a.faction !== s.player || a.progress > 0) continue;
      const t = Object.keys(s.cities).find(n => n !== a.location && s.cities[n].controller === s.player && (() => { const m = NM.marchInfo(a.id, n); return m.path && !m.blocked.length && m.rel === 'friend'; })());
      if (t) return { army: a.id, node: t };
    }
    return null;
  });
  check('找到可调动的本方军与目标城', !!pick);
  if (pick) {
    await page.evaluate(id => NM.selectArmy(id), pick.army);
    await wait(500);
    await page.locator('#ring-march').tap();
    await wait(300);
    check('环形菜单“出征”进入选目标状态', await visible('#targetbar'));
    await page.evaluate(n => NM.map.focus(n, 2.4), pick.node);
    await wait(1500);
    const n0 = await page.evaluate(() => NM.orders.length);
    const [x, y] = await nodeXY(pick.node);
    await page.touchscreen.tap(x, y); await wait(300);
    check('A2-5 第一次点按：只预览（显示路线与小卡），不下令', await page.evaluate(n => NM.orders.length === n && !!NM.targetCb, n0) && await visible('#tooltip'),
      await page.evaluate(() => NM.orders.length));
    check('A2-5 预览小卡写明“再点一次”', /再点一次/.test(await page.locator('#tooltip').innerText().catch(() => '')));
    check('A2-5 预览时画出路线', await page.evaluate(() => !!NM.map.view.targeting?.path?.length));
    await page.touchscreen.tap(x, y); await wait(400);
    check('A2-5 再点同一目标：确认出征', await page.evaluate(([n, id]) => NM.orders.length > n && NM.orders.some(o => o.kind === 'army' && o.army === id), [n0, pick.army]));
    check('确认后退出选目标状态', !(await visible('#targetbar')));
  }

  console.log('鼠标回来（A2-8 混合输入）');
  await page.mouse.move(300, 300); await page.mouse.move(320, 310);
  await wait(100);
  check('A2-8 鼠标移动后 data-input 切回 mouse', await page.evaluate(() => document.documentElement.dataset.input) === 'mouse');
  check('A2-3 鼠标输入时缩放按钮隐藏', !(await visible('#zoom-in')));

  check('全程没有页面错误', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  check('触屏测试没有中途出错', false, String(e?.stack ?? e));
} finally {
  await browser.close();
  server.close();
}
console.log(`\n通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
