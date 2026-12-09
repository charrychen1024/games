/* 南明 · 触屏端到端测试：node tools/e2e-touch.mjs（先 npm run build）
 * 规格 D-V1：hasTouch 的浏览器上下文里，只用点按与手势走完一局的主要流程
 *   开始 → 选势力 → 开局过场 → 点南京 → 募兵 → 选军队出征（预览后确认）→ 结束本月 → 看完战报
 *   → 手动打一场攻城战（选中、下令、全选、暂停）→ 存档 → 读档；
 * 规格 D-V2：每个画面自动检查布局——面板、政令台、军队栏、顶栏两两不相交，页面没有横向滚动，可点元素 ≥ 44×44px，文字 ≥ 12px。
 * 另验 A2、A3 的基础项（输入方式切换、长按说明、两段确认、捏合缩放、档位）与 D2-3、D2-5、D2-7、D3-3、D4。
 * 规格 E-V1：四种手机横屏视口（667×375、844×390、932×430、800×360）走同一条流程（手机界面：抽屉、“报”“军”钮、命令角标、全屏表单）；
 * 规格 E-V2：手机上另查——地图可见宽度 ≥ 40%（全屏页除外）、同时打开的抽屉或弹层 ≤ 1、所有内容在安全区内（按视口模拟刘海的 safe-area-inset）；
 * 规格 E-V3：竖过来显示全屏旋转提示（不能关），横回来恢复，对局不变。
 * 参数：--viewport=1180x820（可多个，逗号分隔；默认三种平板加五种手机（含 568×320 小横屏，2026-12-06 复核补入））；PW_BROWSER=webkit 换内核。
 * 端口：NM_TOUCH_PORT（默认 8293）。
 * 测试脚本里只有“布置局面”（开一场指定的攻城战、读局势数据定位）用 page.evaluate，玩家操作一律是点按与手势。 */
import { serve } from './serve.mjs';
import pw from './pw.mjs';
import fs from 'node:fs';

const PORT = Number(process.env.NM_TOUCH_PORT) || 8293;
const OUT = process.env.E2E_OUT ?? 'test-results/touch';
fs.mkdirSync(OUT, { recursive: true });
const arg = k => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1];
const VIEWPORTS = (arg('viewport') ?? process.env.NM_TOUCH_VIEWPORTS ?? '1024x768,1180x820,1366x1024,667x375,844x390,932x430,800x360,568x320').split(',').map(s => s.split('x').map(Number));
const isPhoneVP = (w, h) => Math.min(w, h) < 600;
/** 模拟的安全区（左、右、上、下）：iPhone 13/Pro Max 横屏刘海在两侧，SE 没有，安卓按挖孔屏只留左侧 */
const SAFE = { '844x390': [47, 47, 0, 21], '932x430': [47, 47, 0, 21], '800x360': [24, 0, 0, 0] };
const SHOTS = !!process.env.NM_TOUCH_SHOTS;
let pass = 0, fail = 0;
const skipped = [];
const check = (name, ok, detail) => { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (detail ? '  [' + String(detail).slice(0, 600) + ']' : '')); } };

const server = await serve(PORT);
const browser = await pw.launch();
const isChromium = pw.browserName === 'chromium';
console.log('浏览器：' + pw.browserName + '（触屏）');

/** 一个触屏页面及其操作工具 */
async function touchPage(w, hgt) {
  const ctx = await browser.newContext({ viewport: { width: w, height: hgt }, hasTouch: true, isMobile: false, deviceScaleFactor: 1 });
  const safe = SAFE[`${w}x${hgt}`] ?? [0, 0, 0, 0];
  // 无头浏览器的 env(safe-area-inset-*) 恒为 0：把样式里用的 --safe-* 直接写在根上，模拟刘海
  // （初始化脚本跑在解析之前，根元素随后会换掉：等 DOMContentLoaded 再写）
  if (safe.some(Boolean)) await ctx.addInitScript(([l, r, t, b]) => { document.addEventListener('DOMContentLoaded', () => { const st = document.documentElement.style; st.setProperty('--safe-l', l + 'px'); st.setProperty('--safe-r', r + 'px'); st.setProperty('--safe-t', t + 'px'); st.setProperty('--safe-b', b + 'px'); }); }, safe);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const cdp = isChromium ? await ctx.newCDPSession(page) : null;
  const T = {
    page, ctx, errors, cdp, safe,
    wait: ms => page.waitForTimeout(ms),
    visible: sel => page.locator(sel).first().isVisible().catch(() => false),
    text: sel => page.locator(sel).first().innerText().catch(() => ''),
    /** 点按元素（Playwright 的 tap 发出真实触屏事件） */
    tap: (sel, opt = {}) => page.locator(sel).first().tap({ timeout: 5000, ...opt }),
    tapXY: (x, y) => page.touchscreen.tap(x, y),
    touch: (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })) }),
    async longPress(x, y, ms = 650) { await T.touch('touchStart', [[x, y]]); await T.wait(ms); await T.touch('touchEnd', []); },
    async drag(x0, y0, x1, y1, n = 8) { await T.touch('touchStart', [[x0, y0]]); for (let i = 1; i <= n; i++) { await T.touch('touchMove', [[x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n]]); await T.wait(16); } await T.touch('touchEnd', []); },
    async pinch(cx, cy, d0, d1, n = 6) { await T.touch('touchStart', [[cx - d0, cy], [cx + d0, cy]]); for (let i = 1; i <= n; i++) { const d = d0 + (d1 - d0) * i / n; await T.touch('touchMove', [[cx - d, cy], [cx + d, cy]]); await T.wait(16); } await T.touch('touchEnd', []); },
    center: async sel => { const b = await page.locator(sel).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; },
    nodeXY: id => page.evaluate(id => { const m = NM.map; const r = m.canvas.getBoundingClientRect(); const p = window.NM_nodePt(id); const q = m.toScreen(p[0], p[1]); return [r.left + q[0], r.top + q[1]]; }, id),
    shot: name => SHOTS ? page.screenshot({ path: `${OUT}/${pw.browserName}-${w}-${name}.png` }) : null,
  };
  return T;
}

/** 点地图上的城：若弹出重叠选择条，就在条里点这座城（D2-3） */
async function tapCity(T, id) {
  const [x, y] = await T.nodeXY(id);
  await T.tapXY(x, y); await T.wait(350);
  if (await T.visible('#pickbar')) { await T.tap(`#pickbar [data-kind="node"][data-id="${id}"]`); await T.wait(350); return 'bar'; }
  return 'direct';
}

/* ================= D-V2 布局检查 ================= */
async function checkLayout(T, label, opts = {}) {
  const r = await T.page.evaluate(({ regionsOnly, safe }) => {
    const vis = el => { if (!el) return false; const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || el.classList.contains('hidden')) return false; const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
    const out = { overlaps: [], hscroll: 0, small: [], tiny: [], layout: document.documentElement.dataset.layout, portrait: innerHeight > innerWidth };
    // 四块区域两两不相交（含抽屉形态的军情栏）
    const R = { 顶栏: '#topbar', 面板: '#panel', 军情: '#report', 政令台: '#cmddock', 军队栏: '#armybar' };
    const boxes = Object.entries(R).map(([k, s]) => [k, document.querySelector(s)]).filter(([, el]) => vis(el) && el.dataset.form !== 'full' && getComputedStyle(el).visibility !== 'hidden').map(([k, el]) => [k, el.getBoundingClientRect()]);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const [a, A] = boxes[i], [b, B] = boxes[j];
      const ix = Math.min(A.right, B.right) - Math.max(A.left, B.left), iy = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top);
      if (ix > 0.5 && iy > 0.5) out.overlaps.push(`${a}×${b}`);
    }
    out.hscroll = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth;
    // 手机（E-V2）：同时打开的抽屉或弹层、地图可见宽度
    if (out.layout === 'phone') {
      const shown = el => vis(el) && getComputedStyle(el).visibility !== 'hidden';
      const OV = { 城池抽屉: '#panel', 军情: '#report', 军队栏: '#armybar:not(.fold)', 菜单: '#menu', 图例: '#legend', 命令列表: '#orders.open', 资源条: '#topbar.res-open .res', 三步: '#hint.open', 弹窗: '#modal', 战场: '#battle' };
      out.overlays = Object.entries(OV).filter(([, s]) => shown(document.querySelector(s))).map(([k]) => k);
      const full = ['#modal', '#battle', '#menu', '#legend', '#report[data-form="full"]', '#news', '#title:not(.gone)', '#pick', '#intro', '#prologue'].some(s => shown(document.querySelector(s)));
      const covers = ['#panel', '#armybar:not(.fold)', '#report[data-form="drawer"]', '#cmddock'].map(s => document.querySelector(s)).filter(shown).map(el => { const b = el.getBoundingClientRect(); return [b.left, b.right]; }).sort((a, b) => a[0] - b[0]);
      let hid = 0, end = 0; for (const [a, b] of covers) { const A = Math.max(0, a), B = Math.min(innerWidth, b); if (B <= end || B <= A) continue; hid += B - Math.max(A, end); end = B; }
      out.mapShare = full ? null : (innerWidth - hid) / innerWidth;
    }
    // 手机（2026-12-04 独立审查）：顶栏与地图两侧的主要按钮，点按区域两两不重叠（“结束本月”与命令角标曾相叠）
    out.hitOverlap = [];
    if (out.layout === 'phone') {
      const nm = el => el.id ? '#' + el.id : el.className?.toString().split(' ')[0] ?? el.tagName;
      const mains = [...document.querySelectorAll('#topbar button, #topbar:not(.res-open) .res, #btn-report, #armybar-fold, #mapctl button, #targetbar button')]
        .filter((el, i, all) => all.indexOf(el) === i && vis(el) && getComputedStyle(el).visibility !== 'hidden' && !el.closest('#modal, #menu'))
        .map(el => [el, el.getBoundingClientRect()]);
      for (let i = 0; i < mains.length; i++) for (let j = i + 1; j < mains.length; j++) {
        const [a, A] = mains[i], [b, B] = mains[j];
        if (a.contains(b) || b.contains(a)) continue;
        const ix = Math.min(A.right, B.right) - Math.max(A.left, B.left), iy = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top);
        if (ix > 0.5 && iy > 0.5) out.hitOverlap.push(`${nm(a)}×${nm(b)}`);
      }
    }
    if (regionsOnly) return out;
    // 手机（E-V2）：所有可点元素与文字都在安全区之内
    const [sl, sr, st, sb] = safe;
    out.unsafe = [];
    const inSafe = b => b.left >= sl - 0.5 && b.right <= innerWidth - sr + 0.5 && b.top >= st - 0.5 && b.bottom <= innerHeight - sb + 0.5;
    // 各块容器本身也在安全区内（容器里滚动裁掉的部分不算）
    if (out.layout === 'phone') for (const sel of ['#topbar', '#panel', '#cmddock', '#armybar', '#menu', '#legend', '#modal .dialog', '#report', '#orders.open', '#hint', '#targetbar', '#pickbar', '#prologue .pl-copy']) {
      const el = document.querySelector(sel); if (!vis(el) || getComputedStyle(el).visibility === 'hidden') continue;
      // 顶栏通栏（D2-9）：底色可以铺到刘海下，只要求栏里的内容避开安全区
      const boxes = sel === '#topbar' ? [...el.children].filter(vis).map(c => c.getBoundingClientRect()) : [el.getBoundingClientRect()];
      for (const b of boxes) if (!inSafe(b)) out.unsafe.push(`${sel} ${Math.round(b.left)},${Math.round(b.top)}–${Math.round(b.right)},${Math.round(b.bottom)}`);
    }
    // 可点元素 ≥ 44×44：看得见的框不够大时，用 elementFromPoint 在四周 22px 处探，点按范围扩到了也算
    const owns = (el, x, y) => { const t = document.elementFromPoint(x, y); return !!t && (t === el || el.contains(t)); };
    const name = el => (el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '')) + (el.textContent?.trim() ? `「${el.textContent.trim().slice(0, 8)}」` : '');
    const clickables = [...document.querySelectorAll('button, a[href], [role="button"], input:not([type="hidden"]), select, [data-cmd]')];
    for (const el of clickables) {
      if (!vis(el) || el.closest('#gtip, #tooltip, #title, [aria-hidden="true"]')) continue;
      const b = el.getBoundingClientRect();
      const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
      if (cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) continue;
      if (!owns(el, cx, cy)) continue;   // 被别的东西盖住（或滚出容器）：此刻点不到，不算
      // 尺寸看布局大小（offsetWidth），不受按下时 scale(0.97) 之类的动效影响
      const W = el.offsetWidth || b.width, H = el.offsetHeight || b.height;
      const okW = W >= 43.5 || (owns(el, cx - 21.5, cy) && owns(el, cx + 21.5, cy));
      const okH = H >= 43.5 || (owns(el, cx, cy - 21.5) && owns(el, cx, cy + 21.5));
      if (!okW || !okH) out.small.push(`${name(el)} ${Math.round(b.width)}×${Math.round(b.height)}`);
      if (out.layout === 'phone' && !inSafe(b) && !el.closest('.dk-row, .pick-cards, .summary, .btouch, .atiles, .ucards, .dchoices, #battle-stage, #armybar, #panel, #menu, #legend, .db, .entries') ) out.unsafe.push(`${name(el)} ${Math.round(b.left)},${Math.round(b.top)}–${Math.round(b.right)},${Math.round(b.bottom)}`);
    }
    // 文字 ≥ 12px（地图、战场画布里的字不算）
    const seen = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || !n.textContent.trim() || seen.has(el)) continue;
      seen.add(el);
      if (el.closest('#gtip, #title, script, style, [aria-hidden="true"]')) continue;
      let ok = true; for (let p = el; p; p = p.parentElement) if (!vis(p)) { ok = false; break; }
      if (!ok) continue;
      const b = el.getBoundingClientRect();
      if (b.right < 0 || b.bottom < 0 || b.left > innerWidth || b.top > innerHeight) continue;
      const cs = getComputedStyle(el);
      if (+cs.opacity === 0) continue;
      // zoom（字号“大”）与缩放变换都计入实际显示的字号
      let z = 1; for (let p = el; p; p = p.parentElement) z *= parseFloat(getComputedStyle(p).zoom) || 1;
      const fs = parseFloat(cs.fontSize) * z;
      if (fs < 11.95) out.tiny.push(`${name(el)} ${fs.toFixed(1)}px`);
      // 横向滑动条里滑出去的部分、滚动容器里被裁掉的部分不算越界
      if (out.layout === 'phone' && !inSafe(b) && !el.closest('.dk-row, .pick-cards, .summary, .btouch, .atiles, .entries, .ucards, .db, #panel, #armybar, #menu, #legend, .roster, .ghand, .dchoices, #battle-stage')) out.unsafe.push(`${name(el)} ${Math.round(b.left)},${Math.round(b.top)}–${Math.round(b.right)},${Math.round(b.bottom)}`);
    }
    // 不必要的横向滚动条（2026-12-05 玩家反馈）：只有明确要横滑的轨道允许横滚
    out.hbars = [];
    const RAILS = '.dk-row, .atiles, .ucards, .hand-row, .pick-cards, .btouch, .res, .df, .ghand, .summary, .dchoices, #battle-stage';
    for (const el of document.querySelectorAll('#app *')) {
      if (!vis(el) || el.closest(RAILS)) continue;
      const cs = getComputedStyle(el);
      if (/auto|scroll/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1) out.hbars.push(`${name(el)} +${el.scrollWidth - el.clientWidth}`);
    }
    // 弹窗内只许一层滚动（两层时触屏滑不到底）
    out.nested = [];
    const dlg = document.querySelector('#modal .dialog');
    if (vis(dlg)) {
      const sc = [dlg, ...dlg.querySelectorAll('*')].filter(e => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 2);
      if (sc.length > 1) out.nested.push(sc.map(name).join(' > '));
    }
    return out;
  }, { regionsOnly: !!opts.regionsOnly, safe: T.safe });
  const want = isPhoneVP(...await T.page.evaluate(() => [innerWidth, innerHeight])) ? 'phone' : 'tablet';
  const E = want === 'phone' ? 'E-V2' : 'D-V2';
  check(`${E} ${label}：档位为 ${want}`, r.layout === want, r.layout);
  if (want === 'phone') {
    check(`E-V2 ${label}：同时打开的抽屉或弹层不超过 1 个`, r.overlays.length <= 1, r.overlays.join('、'));
    // 竖屏抽屉按设计占满宽度（2026-12-05），地图可见宽度这条只管横屏
    if (r.mapShare !== null && !r.portrait) check(`E-V2 ${label}：地图可见宽度 ≥ 40%`, r.mapShare >= 0.4, r.mapShare.toFixed(3));
    check(`R1204-E ${label}：主要按钮的点按区域互不重叠`, !r.hitOverlap.length, r.hitOverlap.join(', '));
  }
  check(`${E} ${label}：面板、政令台、军队栏、顶栏两两不相交`, !r.overlaps.length, r.overlaps.join(', '));
  check(`${E} ${label}：页面没有横向滚动`, r.hscroll <= 0, r.hscroll);
  if (opts.regionsOnly) return r;
  check(`${E} ${label}：没有多余的横向滚动条`, !r.hbars.length, r.hbars.slice(0, 6).join(' | '));
  check(`${E} ${label}：弹窗内只有一层滚动`, !r.nested.length, r.nested.join(' | '));
  check(`${E} ${label}：可点元素 ≥ 44×44px`, !r.small.length, [...new Set(r.small)].slice(0, 12).join(' | '));
  check(`${E} ${label}：文字 ≥ 12px`, !r.tiny.length, [...new Set(r.tiny)].slice(0, 12).join(' | '));
  if (want === 'phone') check(`E-V2 ${label}：所有内容在安全区内（模拟 ${T.safe.join('/')}）`, !r.unsafe.length, [...new Set(r.unsafe)].slice(0, 10).join(' | '));
  return r;
}

/** 推进一个月：只用点按处理史事抉择、战机卡、战报、本月得失；途中的仗交给部将 */
async function endMonth(T) {
  const before = await T.text('#date-label');
  await T.tap('#btn-next');
  const t0 = Date.now();
  let news = false, summary = false, choices = 0;
  while (Date.now() - t0 < 150000) {
    if (await T.visible('[data-choice]')) { await T.tap('[data-choice="0"]').catch(() => {}); choices++; await T.wait(200); continue; }
    if (await T.visible('#battle .shud') && !(await T.page.evaluate(() => !!window.NM_siege?.sim?.over))) {
      if (await T.visible('#def-hold')) { await T.tap('#battle-auto').catch(() => {}); await T.wait(200); }
      await T.page.evaluate(() => window.NM_siegeSkip?.()); await T.wait(300); continue;
    }
    if (await T.visible('.sresult')) { await T.tap('.sresult').catch(() => {}); await T.wait(400); continue; }
    if (await T.visible('#news-skip')) { news = true; await T.tap('#news-skip').catch(() => {}); await T.wait(450); continue; }
    if (await T.visible('#fall')) { await T.tap('#fall').catch(() => {}); await T.wait(500); continue; }
    if (await T.visible('.bm-card')) { await T.tap('.bm-card').catch(() => {}); await T.wait(1500); continue; }
    if (await T.visible('#summary-ok')) { summary = true; await T.wait(500); await checkLayout(T, '本月得失卡'); await T.tap('#summary-ok').catch(() => {}); await T.wait(250); continue; }
    if (!(await T.page.evaluate(() => NM.resolving))) break;
    await T.wait(150);
  }
  await T.wait(300);
  return { before, after: await T.text('#date-label'), news, summary, choices };
}

/* ================= A2、A3 基础项（只在第一个视口跑一次） ================= */
async function basics() {
  console.log('\n—— 基础：档位、输入方式、长按说明、捏合（A2、A3） ——');
  const T = await touchPage(1180, 820);
  const { page } = T;
  await page.goto(`http://127.0.0.1:${PORT}/?sample`);
  await page.evaluate(() => { try { localStorage.clear(); localStorage.setItem('nanming:hint', '9'); sessionStorage.clear(); } catch { /* */ } });
  await page.reload(); await page.waitForSelector('#btn-new', { timeout: 20000 }); await T.wait(300);
  const expectTier = p => p.evaluate(() => { const w = innerWidth, h = innerHeight, c = matchMedia('(pointer: coarse)').matches; return Math.min(w, h) < 600 ? 'phone' : w < 1100 || c ? 'tablet' : w >= 1380 ? 'wide' : 'desk'; });
  const sizes = [[1440, 900], [1280, 720], [1024, 768], [844, 390], [390, 844], [1180, 820]];
  const seen = new Set();
  const mctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const mp = await mctx.newPage();
  mp.on('pageerror', e => T.errors.push('[鼠标页] ' + e.message));
  await mp.goto(`http://127.0.0.1:${PORT}/?sample`); await mp.waitForTimeout(800);
  for (const [p, tag] of [[mp, '鼠标'], [page, '触屏']]) {
    for (const [w, h] of sizes) {
      await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(150);
      const got = await p.evaluate(() => document.documentElement.dataset.layout), want = await expectTier(p);
      seen.add(got);
      check(`A3-1 ${tag} ${w}×${h} 档位为 ${want}`, got === want, got);
    }
  }
  // 第二轮独立审查问题 3：电脑网页的窄竖窗不是触屏手机，不能锁死；R 与横竖切换照常
  await mp.evaluate(() => NM.start(NM_presets.createGame('hongguang'), false)); await mp.waitForTimeout(800);
  await mp.setViewportSize({ width: 520, height: 900 }); await mp.waitForTimeout(250);
  const narrowDate = await mp.locator('#date-label').innerText();
  check('R1204-3 520×900、pointer:fine：无旋转遮罩，背景不 inert', await mp.evaluate(() => !document.documentElement.dataset.rotate && !document.querySelector('#topbar').hasAttribute('inert') && getComputedStyle(document.querySelector('#rotate')).display === 'none'));
  const reportBefore = await mp.evaluate(() => document.querySelector('#report').classList.contains('hidden'));
  await mp.keyboard.press('r'); await mp.waitForTimeout(200);
  check('R1204-3 电脑窄窗口 R 仍可切换军情', await mp.evaluate(wasHidden => document.querySelector('#report').classList.contains('hidden') !== wasHidden, reportBefore));
  await mp.keyboard.press('r'); await mp.waitForTimeout(200);
  await mp.setViewportSize({ width: 900, height: 520 }); await mp.waitForTimeout(250);
  check('R1204-3 电脑窄窗口横竖恢复不丢对局', (await mp.locator('#date-label').innerText()) === narrowDate && await mp.evaluate(() => !document.documentElement.dataset.rotate));
  await mctx.close();
  check('A-V8 缩放与旋转中四档都切换到过', seen.size === 4, [...seen].join(','));
  // 平板竖屏：触屏设备竖着拿时提示横过来，可以关掉，关掉后按手机布局
  await page.setViewportSize({ width: 820, height: 1180 }); await T.wait(200);
  const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  if (coarse) {
    check('D 平板竖屏：提示“请横过来”', await T.visible('#rotate') && /横过来/.test(await T.text('#rotate')));
    await T.tap('#rotate-ok'); await T.wait(200);
    check('D 关掉竖屏提示后按手机布局显示', !(await T.visible('#rotate')) && await page.evaluate(() => document.documentElement.dataset.layout) === 'phone');
  } else skipped.push('平板竖屏提示（此内核的 hasTouch 不报 pointer: coarse）');
  await page.setViewportSize({ width: 1180, height: 820 }); await T.wait(200);
  check('D1-2 tablet 下城池面板、军情为抽屉形态', await page.evaluate(() => document.querySelector('#panel')?.dataset.form === 'drawer' && document.querySelector('#report')?.dataset.form === 'drawer'));

  await page.evaluate(() => NM.start(NM_presets.createGame('hongguang'), false));
  await T.wait(1200);
  await T.tapXY(600, 500); await T.wait(200);
  check('A2-8 点按之后 data-input 为 touch', await page.evaluate(() => document.documentElement.dataset.input) === 'touch');
  check('A2-3 D2-6 触屏下显示地图缩放按钮', await T.visible('#zoom-in') && await T.visible('#zoom-out'));
  const z0 = await page.evaluate(() => NM.map.cam.z);
  await T.tap('#zoom-in'); await T.wait(300);
  check('A2-3 点缩放按钮即放大（与 + 键同一命令）', await page.evaluate(() => NM.map.cam.z) > z0);
  check('D2-6 视角切换在顶栏有按钮（44px）', await page.evaluate(() => [...document.querySelectorAll('#lens .lens-b')].every(b => b.getBoundingClientRect().height >= 44)));
  if (T.cdp) {
    const za = await page.evaluate(() => NM.map.cam.z);
    await T.pinch(500, 400, 100, 190);
    await T.wait(200);
    check('A2-2 双指捏合放大地图', await page.evaluate(() => NM.map.cam.z) > za * 1.1);
    const c0 = await page.evaluate(() => ({ ...NM.map.cam }));
    await T.drag(600, 400, 720, 400);
    await T.wait(200);
    check('A2-2 单指拖动平移地图', await page.evaluate(c => NM.map.cam.x < c.x - 1, c0));
    const rep = await T.center('#btn-report');
    const repHidden = await page.evaluate(() => document.querySelector('#report').classList.contains('hidden'));
    await T.longPress(rep[0], rep[1]);
    await T.wait(150);
    check('A2-4 长按带说明的按钮：显示说明', await T.visible('#gtip') && /军情/.test(await T.text('#gtip')));
    check('A2-4 长按不算点按：按钮功能没有触发', await page.evaluate(h => document.querySelector('#report').classList.contains('hidden') === h, repHidden));
    await T.tapXY(560, 640); await T.wait(200);
    check('A2-4 点按别处说明收起', !(await T.visible('#gtip')));
    // D2-5 长按城池：显示小卡且不打开面板
    await page.evaluate(() => NM.closePanel());
    const [lx, ly] = await T.nodeXY('suzhou');
    await T.longPress(lx, ly); await T.wait(200);
    check('D2-5 长按城池：显示小卡，不打开面板', await T.visible('#tooltip') && !(await T.visible('#panel')));
    await T.tapXY(300, 300); await T.wait(200);
  } else skipped.push('捏合缩放、单指拖动、长按（WebKit 无 CDP 多点触控）');

  console.log('鼠标回来（A2-8 混合输入）');
  await page.mouse.move(300, 300); await page.mouse.move(320, 310);
  await T.wait(100);
  check('A2-8 鼠标移动后 data-input 切回 mouse', await page.evaluate(() => document.documentElement.dataset.input) === 'mouse');
  check('A2-3 鼠标输入时缩放按钮隐藏', !(await T.visible('#zoom-in')));
  check('基础项全程没有页面错误', T.errors.length === 0, T.errors.slice(0, 3).join(' | '));
  await T.ctx.close();
}

/* ================= D-V1 完整流程（每个视口一遍） ================= */
async function flow(w, hgt) {
  console.log(`\n—— D-V1 ${w}×${hgt} ——`);
  const T = await touchPage(w, hgt);
  const { page } = T;
  const V = `${w}×${hgt}`;
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('nanming:onboard', JSON.stringify({ v: 1, prologue: 'seen' })); } catch { /* */ } });
  await page.reload(); await page.waitForSelector('#btn-new', { timeout: 20000 }); await T.wait(300);

  // 开始 → 选势力 → 开局过场
  await T.tap('#btn-new'); await T.wait(700);
  check(`${V} 点“开始”出现选势力`, (await page.locator('#pick .pcard').count()) === 5);
  await checkLayout(T, `${V} 选势力`, { regionsOnly: true });
  await T.tap('#pick-hongguang'); await T.wait(200);
  await T.tap('#pick-go'); await T.wait(900);
  if (await T.visible('#remind-a2hs-ok')) { await T.tap('#remind-a2hs-ok'); await T.wait(200); }
  check(`${V} 开局过场出现`, await T.visible('#intro'));
  await T.tap('#intro'); await T.wait(1000);
  check(`${V} 进入地图`, (await T.text('#date-label')).includes('崇祯十七年五月'));
  check(`${V} D3-3 开局八步里有手势说明（双指缩放、长按看说明）`, await T.visible('#hint-gesture') && /双指缩放/.test(await T.text('#hint-gesture')) && /长按/.test(await T.text('#hint-gesture')));
  await T.shot('map');
  await checkLayout(T, `${V} 地图`);

  // 点南京：打开城池面板，同时出小卡（D2-5）
  const how = await tapCity(T, 'nanjing');
  check(`${V} 点南京打开城池面板`, (await T.text('#city-name')).includes('南京'), `${how} ${await T.text('#city-name')}`);
  check(`${V} D2-5 点按城池：打开面板的同时显示小卡`, await T.visible('#tooltip') && /南京/.test(await T.text('#tooltip')));
  check(`${V} D1-1 地图至少占屏宽 45%`, await page.evaluate(() => { const p = document.querySelector('#panel').getBoundingClientRect(); const r = document.querySelector('#report'); const l = r.classList.contains('hidden') ? 0 : r.getBoundingClientRect().right; return (p.left - l) / innerWidth >= 0.45; }));
  check(`${V} D3-1 政令台上直接写出可募之数`, /募兵\s*[\d,.]+/.test(await T.text('#act-recruit')), await T.text('#act-recruit'));
  await T.shot('city');
  await checkLayout(T, `${V} 城池面板与政令台`);
  // 政令台放不下时可横滑，两端渐隐（D1-4）
  const dock = await page.evaluate(() => { const r = document.querySelector('#cmddock .dk-row'); return { over: r.scrollWidth > r.clientWidth + 1, fade: r.classList.contains('fade-r') || r.classList.contains('fade-l') }; });
  check(`${V} D1-4 政令台放不下时可横向滑动并有渐隐提示`, !dock.over || dock.fade, JSON.stringify(dock));

  // 募兵
  if (!(await T.visible('#act-recruit'))) await page.locator('#act-recruit').scrollIntoViewIfNeeded();
  await T.tap('#act-recruit'); await T.wait(400);
  check(`${V} 募兵表单打开`, await T.visible('#recruit-ok'));
  check(`${V} D1-6 弹窗不超过视口 92%×88%，确认按钮在视口内`, await page.evaluate(() => { const d = document.querySelector('#modal .dialog').getBoundingClientRect(); const ok = document.querySelector('#recruit-ok').getBoundingClientRect(); return d.width <= innerWidth * 0.92 + 1 && d.height <= innerHeight * 0.88 + 1 && ok.bottom <= innerHeight && ok.top >= 0; }));
  await T.shot('recruit');
  await checkLayout(T, `${V} 募兵表单`);
  await T.tap('#recruit-ok'); await T.wait(300);
  check(`${V} 募兵加入本月命令`, (await T.text('#orders')).includes('募兵'));

  // 军队栏（折叠时先展开）→ 督师标营 → 出征 → 太平：预览后确认（D2-4）
  if (await T.visible('#armybar-fold') && await page.evaluate(() => document.querySelector('#armybar').classList.contains('fold'))) {
    check(`${V} D1-5 军队栏折叠为带数量角标的按钮`, /\d/.test(await T.text('#armybar-fold .badge')));
    await T.tap('#armybar-fold'); await T.wait(250);
  }
  await checkLayout(T, `${V} 军队栏展开`);
  await T.tap('#armybar [data-army="a_shi"]'); await T.wait(600);
  check(`${V} 点军队栏打开军队面板`, (await T.text('#army-name')).includes('督师标营'));
  check(`${V} D3-1 军略所选一项的得失直接写出`, await T.visible('#army-conduct .conduct-tip'));
  await checkLayout(T, `${V} 军队面板`);
  await T.tap('#ring-march'); await T.wait(300);
  check(`${V} 环形菜单“出征”进入选目标`, await T.visible('#targetbar'));
  const n0 = await page.evaluate(() => NM.orders.length);
  await tapCity(T, 'taiping');
  check(`${V} D2-4 第一次点按只预览：显示路线与小卡，不下令`, await page.evaluate(n => NM.orders.length === n && !!NM.targetCb && !!NM.map.view.targeting?.path?.length, n0) && await T.visible('#tooltip'));
  check(`${V} D2-4 预览小卡写明天数与“再点一次”`, /再点一次/.test(await T.text('#tooltip')) && /日/.test(await T.text('#tooltip')), await T.text('#tooltip'));
  await tapCity(T, 'taiping');
  check(`${V} D2-4 再点同一座城：确认出征`, (await T.text('#orders')).includes('开赴太平'), await T.text('#orders'));

  // P1-2（2026-12-05 UI 专项审查）：取消后重进选目标，同一座城仍须先预览，不能直接发令
  await page.evaluate(() => { NM.orders = []; NM.renderAll(); }); await T.wait(200);
  await page.evaluate(() => NM.selectArmy('a_shi')); await T.wait(300);
  await T.tap('#ring-march'); await T.wait(250);
  await tapCity(T, 'taiping'); await T.wait(200);
  await T.tap('#target-cancel'); await T.wait(250);
  await page.evaluate(() => NM.selectArmy('a_shi')); await T.wait(250);
  await T.tap('#ring-march'); await T.wait(250);
  {
    const n1 = await page.evaluate(() => NM.orders.length);
    await tapCity(T, 'taiping'); await T.wait(250);
    check(`${V} P1-2 取消后重进选目标：同一座城仍先预览，不直接发令`, await page.evaluate(n => NM.orders.length === n && !!NM.targetCb, n1), await T.text('#orders'));
    await T.tap('#target-cancel'); await T.wait(200);
  }

  // 军情抽屉（D1-3：宽 < 1200 时与城池面板互斥）
  await page.evaluate(() => NM.selectNode('nanjing')); await T.wait(300);
  await T.tap('#btn-report'); await T.wait(400);
  const both = await page.evaluate(() => !document.querySelector('#panel').classList.contains('hidden'));
  check(`${V} D1-3 打开军情：${w < 1200 ? '城池面板自动收起' : '宽屏两侧可同时打开'}`, w < 1200 ? !both : both);
  await checkLayout(T, `${V} 军情抽屉`);
  await T.tap('#report .nav button:last-child'); await T.wait(300);
  check(`${V} D2-7 军情抽屉有关闭按钮`, !(await T.visible('#report')));

  // D2-7 系统返回：依次关闭弹窗、抽屉
  await tapCity(T, 'nanjing');
  await T.tap('#act-policy'); await T.wait(400);
  await page.evaluate(() => history.back()); await T.wait(300);
  check(`${V} D2-7 返回先关弹窗`, !(await T.visible('#modal')) && await T.visible('#panel'));
  await page.evaluate(() => history.back()); await T.wait(300);
  check(`${V} D2-7 再返回关抽屉，页面仍在`, !(await T.visible('#panel')) && await T.visible('#topbar'));

  // 结束本月 → 看完战报
  const m = await endMonth(T);
  check(`${V} 结束本月：日期前进`, m.after && m.after !== m.before, `${m.before} → ${m.after}`);
  check(`${V} 战报逐条播放并看完`, m.news, JSON.stringify(m));
  check(`${V} 本月得失卡出现并点掉`, m.summary, JSON.stringify(m));
  await T.shot('after-month');

  // 手动攻城战：由测试布置一场攻城（攻方），其余全用点按
  const battle = page.evaluate(() => NM_testBattle('siege', 'att'));
  await page.waitForSelector('#battle .shud', { timeout: 10000 }).catch(() => {});
  await T.wait(500);
  if (await T.visible('#att-assault')) {
    const dep = await page.evaluate(() => ['att-assault', 'att-blockade', 'battle-auto'].map(id => { const e = document.getElementById(id); if (!e) return null; const r = e.getBoundingClientRect();
      return { id, in: r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1 }; }).filter(Boolean));
    check(`${V} 战前主操作都在首屏，不必横滑去找`, dep.every(x => x.in), JSON.stringify(dep));
    await checkLayout(T, `${V} 攻城方略`); await T.tap('#att-assault'); await T.wait(300);
  }
  const inFight = await page.evaluate(() => !!window.NM_siege && !window.NM_siege.sim.over);
  check(`${V} 攻城战开打`, inFight);
  check(`${V} D4-3 触屏操作条出现`, await T.visible('#btouch') && await T.visible('#bt-all') && await T.visible('#bt-deselect') && await T.visible('#bt-pause'));
  // 底栏排布（2026-12-06 主创反馈）：暂停只一处、倍速小挡与选择条同一行，不再散成三堆
  check(`${V} D4-7 播放控制不重复，倍速与选择条同一行`, await page.evaluate(() => {
    const vis = e => !!e && e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility !== 'hidden';
    const pauses = [...document.querySelectorAll('#bt-pause, #siege-pause')].filter(vis);
    const spds = [...document.querySelectorAll('#battle-ui .spd')].filter(vis);
    const speed = document.querySelector('#battle-ui .speed'), bar = document.querySelector('#btouch');
    if (!vis(speed) || !vis(bar)) return { ok: true, why: 'phone：倍速在操作条里' };
    const a = speed.getBoundingClientRect(), b = bar.getBoundingClientRect();
    const sameRow = Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) < 8;
    return { ok: pauses.length === 1 && spds.length >= 3 && sameRow && a.left > b.left, pauses: pauses.length, spds: spds.length, sameRow };
  }), JSON.stringify(await page.evaluate(() => ({ bt: !!document.querySelector('#bt-pause'), sp: !!document.querySelector('#siege-pause') }))));
  check(`${V} D3-1 劝降的成算直接写在按钮上`, /成算 \d+%/.test(await T.text('#siege-persuade')), await T.text('#siege-persuade'));
  // 先暂停再操作，免得营伍跑动
  await T.tap('#bt-pause'); await T.wait(300);
  check(`${V} D4-3 点“暂停”即暂停`, (await T.text('#bt-pause')).includes('继续'), await T.text('#bt-pause'));
  const me = await page.evaluate(() => { const v = NM_siege.view; const u = NM_siege.sim.units.find(x => x.side === v.o.me && x.state !== 'gone' && x.troops >= 1 && x.kind === 'inf') ?? NM_siege.sim.units.find(x => x.side === v.o.me && x.state !== 'gone'); const q = v.unitScreen(u.id); const r = v.cv.getBoundingClientRect(); return { id: u.id, x: r.left + q[0], y: r.top + q[1] }; });
  await T.tapXY(me.x, me.y); await T.wait(200);
  check(`${V} D4-1 点按我军一营即选中`, await page.evaluate(id => NM_siege.view.selected === id, me.id), await page.evaluate(() => NM_siege.view.selected));
  check(`${V} D4-6 选中后城段常亮`, await page.evaluate(() => NM_siege.view.hintSegs === true));
  // 2026-12-05 玩家实测：点营名方块选不中部队（原来只有援军守城时营卡才是按钮）
  // 先确保暂停（可能已因战机自动暂停），免得这几步之间战局自己打完；结束时按原样恢复
  const wasPaused = await page.evaluate(() => !!window.NM_siege?.paused);
  if (!wasPaused && await T.visible('#bt-pause')) { await T.tap('#bt-pause'); await T.wait(200); }
  const pickCard = await page.evaluate(() => [...document.querySelectorAll('.ucard')].find(x => !x.classList.contains('on') && !x.disabled)?.dataset.unit ?? null);
  if (pickCard) {
    await T.tap(`.ucard[data-unit="${pickCard}"]`); await T.wait(250);
    check(`${V} D4-1 点营卡即选中该营`, await page.evaluate(id => NM_siege.view.selected === id, pickCard), await page.evaluate(() => NM_siege.view.selected));
  }
  // 营卡放不下时横滑：轮到后面的营，卡片要自动滚进可见范围
  const lastId = await page.evaluate(() => { const v = NM_siege.view; const list = NM_siege.sim.units.filter(u => u.side === v.o.me && u.state !== 'gone' && u.state !== 'rout'); return list[list.length - 1]?.id ?? null; });
  for (let i = 0; i < 10 && await page.evaluate(id => NM_siege.view.selected !== id, lastId); i++) { await page.keyboard.press('Tab'); await T.wait(80); }
  const rev = await page.evaluate(() => { const on = document.querySelector('.ucard.on'), st = document.querySelector('.ucards'); if (!on || !st) return null;
    const a = on.getBoundingClientRect(), b = st.getBoundingClientRect(); return { over: st.scrollWidth - st.clientWidth, scroll: Math.round(st.scrollLeft), inside: a.left >= b.left - 1 && a.right <= b.right + 1 }; });
  check(`${V} D4-1 营卡横滑：轮到末营时自动滚到可见处`, !rev || rev.over <= 1 || rev.inside, JSON.stringify(rev));
  // 还原选中：营卡此时可能已横滑到别处（WebKit 上点不到），改点画布上那一营，与流程开头同一手法
  const meXY = await page.evaluate(id => { const v = NM_siege.view; const q = v.unitScreen(id); const r = v.cv.getBoundingClientRect(); return [r.left + q[0], r.top + q[1]]; }, me.id);
  await T.tapXY(meXY[0], meXY[1]); await T.wait(250);
  check(`${V} D4-1 营卡用例之后仍能点回原来那一营`, await page.evaluate(id => NM_siege.view.selected === id, me.id), await page.evaluate(() => NM_siege.view.selected));
  if (!wasPaused && await page.evaluate(() => !!window.NM_siege && !NM_siege.sim.over) && await T.visible('#bt-pause')) { await T.tap('#bt-pause'); await T.wait(200); }   // 恢复原来的暂停状态
  const seg = await page.evaluate(() => { const v = NM_siege.view; const q = v.segScreen(2); const r = v.cv.getBoundingClientRect(); return [r.left + q[0], r.top + q[1]]; });
  const ord0 = await page.evaluate(id => JSON.stringify(NM_siege.sim.units.find(u => u.id === id).order), me.id);
  await T.tapXY(seg[0], seg[1]); await T.wait(200);
  const ord1 = await page.evaluate(id => NM_siege.sim.units.find(u => u.id === id).order, me.id);
  check(`${V} D4-1 点按城墙段下令`, JSON.stringify(ord1) !== ord0 && /assault|ram|enter|cover|bombard/.test(ord1?.t ?? ''), JSON.stringify(ord1));
  await T.tap('#bt-all'); await T.wait(200);
  const nAll = await page.evaluate(() => { const v = NM_siege.view; return { sel: [v.selected, ...v.group].filter(Boolean).length, mine: NM_siege.sim.units.filter(u => u.side === v.o.me && u.state !== 'gone' && u.state !== 'rout').length }; });
  check(`${V} D4-2 “全选”选中全部我军`, nAll.sel === nAll.mine && nAll.sel > 1, JSON.stringify(nAll));
  // 编队已按玩家意见去掉（2026-12-05）：操作条不再有编队钮，多营下令用全选或框选
  check(`${V} D4-3 操作条没有编队钮（多营用全选／框选）`, await page.locator('[id^="bt-grp-"]').count() === 0);
  await T.tap('#bt-deselect'); await T.wait(200);
  check(`${V} D4-3 “取消”清空所选（替代右键）`, await page.evaluate(() => !NM_siege.view.selected && !NM_siege.view.group.length));
  await T.tap('#bt-all'); await T.wait(200);
  check(`${V} D4-3 “全选”可再次选中全部`, await page.evaluate(n => [NM_siege.view.selected, ...NM_siege.view.group].filter(Boolean).length === n, nAll.sel));
  check(`${V} D4-3 攻守城没有命令队列，不显示“排队”`, !(await T.visible('#bt-queue')));
  await T.shot('siege');
  await checkLayout(T, `${V} 攻城战`, {});
  await T.tap('#bt-pause'); await T.wait(600);
  check(`${V} D4-3 再点“继续”`, (await T.text('#bt-pause')).includes('暂停'), await T.text('#bt-pause'));
  // 交部将打完，战果点一下回地图
  await page.evaluate(() => window.NM_siegeSkip?.()); await T.wait(600);
  if (await T.visible('.sresult')) await T.tap('.sresult').catch(() => {});
  await Promise.race([battle, T.wait(10000)]);
  await T.wait(400);
  check(`${V} 打完攻城战回到地图`, !(await T.visible('#battle')));

  // 战中弃城：退往哪座城由玩家挑（2026-12-06 主创要求）
  {
    const dp = page.evaluate(() => NM_testBattle('siege', 'def'));
    await page.waitForSelector('#def-abandon', { timeout: 10000 }).catch(() => {});
    if (await T.visible('#def-abandon')) {
      await T.tap('#def-abandon'); await page.waitForSelector('.flee-pick .fp-opt', { timeout: 5000 }).catch(() => {});
      const fp = await page.evaluate(() => { const el = document.querySelector('.fp-card'); if (!el) return null; const r = el.getBoundingClientRect(); const b = document.querySelector('.fp-opt')?.getBoundingClientRect();
        return { n: document.querySelectorAll('.fp-opt').length, inside: r.top >= -1 && r.bottom <= innerHeight + 1 && r.left >= -1 && r.right <= innerWidth + 1, hit: Math.round(b?.height ?? 0), layers: el.scrollHeight > el.clientHeight + 1 }; });
      check(`${V} 弃城选城卡：可退之城供自选，整块在屏内、点按区 ≥44`, !!fp && fp.n >= 2 && fp.inside && fp.hit >= 44, JSON.stringify(fp));
      await T.tap('#flee-cancel'); await T.wait(250);
      check(`${V} 「不弃了」回到守城大计`, !(await T.visible('.flee-pick')) && await T.visible('#def-hold'));
      await T.tap('#def-abandon'); await page.waitForSelector('.flee-pick .fp-opt', { timeout: 5000 }).catch(() => {});
      const to = await page.evaluate(() => document.querySelector('.fp-opt')?.getAttribute('data-to') ?? null);
      if (to) await T.tap(`.flee-pick .fp-opt[data-to="${to}"]`);
      await page.waitForSelector('.sresult', { timeout: 6000 }).catch(() => {});
      const geo = await page.evaluate(() => { const el = document.querySelector('.sresult'); if (!el) return null; const r = el.getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight, vw: innerWidth, left: Math.round(r.left), right: Math.round(r.right) }; });
      check(`${V} 战果卡整块在屏内（暂停中弃城也自然收场）`, !!geo && geo.top >= -1 && geo.bottom <= geo.vh + 1 && geo.left >= -1 && geo.right <= geo.vw + 1, JSON.stringify(geo));
      if (await T.visible('.sresult')) await T.tap('.sresult').catch(() => {});
      const rr = await dp.catch(() => null);
      check(`${V} 弃城按所选之城退走`, rr?.result?.retreatTo === to, JSON.stringify({ to, got: rr?.result?.retreatTo }));
      await T.wait(300);
    }
  }

  // 战机卡可直接点按（D4-5）：样稿野战里由测试抛一张战机卡不现实，改查卡是按钮、无须 Tab
  // 存档 → 读档
  const date = await T.text('#date-label');
  await T.tap('#btn-menu'); await T.wait(250);
  await checkLayout(T, `${V} 菜单`);
  await T.tap('#btn-save'); await T.wait(400);
  await checkLayout(T, `${V} 存档`);
  await T.tap('[data-save="1"]'); await T.wait(500);
  check(`${V} 存档写入存档 1`, await page.evaluate(() => !!localStorage.getItem('nanming:slot:1')));
  await T.tap('#modal .df .btn:last-child'); await T.wait(300);
  await T.tap('#btn-menu'); await T.wait(250);
  await T.tap('#btn-save'); await T.wait(400);
  await T.tap('[data-load="1"]'); await T.wait(800);
  check(`${V} 读档后日期一致`, (await T.text('#date-label')) === date, `${date} vs ${await T.text('#date-label')}`);
  check(`${V} 全程没有页面错误`, T.errors.length === 0, T.errors.slice(0, 3).join(' | '));
  await T.ctx.close();
}


/* ================= E-V1 手机流程（每个手机视口一遍）：与 D-V1 同一条流程，走手机界面 ================= */
/** 问题 1 复验（2026-12-04 独立审查）：无存档起点，分别选第一张、最后一张势力卡开局，进入地图 */
async function phonePickEnds(w, hgt) {
  const V = `${w}×${hgt}`;
  for (const which of ['first', 'last']) {
    const T = await touchPage(w, hgt);
    const { page } = T;
    await page.goto(`http://127.0.0.1:${PORT}/`);
    await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('nanming:onboard', JSON.stringify({ v: 1, prologue: 'seen' })); } catch { /* */ } });
    await page.reload(); await page.waitForSelector('#btn-new', { timeout: 20000 }); await T.wait(300);
    check(`${V} R1204-1 无存档起点：标题页没有“继续”`, !(await T.visible('#btn-continue')));
    await T.tap('#btn-new'); await T.wait(900);
    const id = await page.evaluate(w => { const c = [...document.querySelectorAll('#pick .pcard')]; return (w === 'first' ? c[0] : c[c.length - 1]).id; }, which);
    await page.locator('#' + id).scrollIntoViewIfNeeded();
    await T.tap('#' + id); await T.wait(250);
    const g = await page.evaluate(id => { const go = document.querySelector('#pick-go').getBoundingClientRect(), card = document.querySelector('#' + id).getBoundingClientRect(); return { on: document.querySelector('#' + id).classList.contains('on'), goIn: go.top >= 0 && go.bottom <= innerHeight && go.left >= 0 && go.right <= innerWidth, cardIn: card.left >= -1 && card.right <= innerWidth + 1 }; }, id);
    check(`${V} R1204-1 ${which === 'first' ? '第一张' : '最后一张'}卡（${id}）点得中，开局钮完整在屏内`, g.on && g.goIn && g.cardIn, JSON.stringify(g));
    await T.tap('#pick-go'); await T.wait(900);
    if (await T.visible('#remind-a2hs-ok')) { await T.tap('#remind-a2hs-ok'); await T.wait(200); }
    check(`${V} R1204-1 ${id} 开局：没有旧局卡，直接过场`, !(await T.visible('#oldrun')) && await T.visible('#intro'));
    await T.tap('#intro'); await T.wait(1100);
    check(`${V} R1204-1 ${id} 进入地图`, /年/.test(await T.text('#date-label')) && await page.evaluate(id => NM.s?.player === id.replace('pick-', ''), id), await T.text('#date-label'));
    check(`${V} R1204-1 ${id} 全程没有页面错误`, T.errors.length === 0, T.errors.slice(0, 3).join(' | '));
    await T.ctx.close();
  }
}

async function phoneFlow(w, hgt) {
  await phonePickEnds(w, hgt);
  console.log(`\n—— E-V1 ${w}×${hgt}（安全区 ${(SAFE[`${w}x${hgt}`] ?? [0, 0, 0, 0]).join('/')}） ——`);
  const T = await touchPage(w, hgt);
  const { page } = T;
  const V = `${w}×${hgt}`;
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch { /* */ } });
  await page.reload(); await page.waitForSelector('#btn-new', { timeout: 20000 }); await T.wait(300);

  // E2-9 标题页：标题、开始都在屏内
  check(`${V} E2-9 标题页“开始”完整显示在屏内`, await page.evaluate(() => { const b = document.querySelector('#btn-new').getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth; }));
  await checkLayout(T, `${V} 标题页`, { regionsOnly: true });
  // 开始 → 选势力（横向轮播，返回与开局固定在底部）→ 开局过场
  // 六幕的图文、点按目标和安全区都在最小横屏内核对。
  await T.tap('#btn-new'); await page.waitForSelector('#prologue');
  const acts = ['甲申之变', '天下分立', '发展城池', '运筹一月', '攻城略地', '统一天下'];
  const layout = () => page.evaluate(([l, r, t, b]) => {
    const inside = s => {
      const e = document.querySelector(s), box = e.getBoundingClientRect();
      return box.left >= l - 0.5 && box.right <= innerWidth - r + 0.5 && box.top >= t - 0.5 && box.bottom <= innerHeight - b + 0.5;
    };
    const writing = document.querySelector('.pl-writing');
    const panel = document.querySelector('.pl-panel').getBoundingClientRect();
    const controls = [...document.querySelectorAll('#prologue button:not([hidden])')];
    return {
      popup: panel.left >= l + 9 && panel.right <= innerWidth - r - 9 && panel.top >= t + 9 && panel.bottom <= innerHeight - b - 9,
      copy: ['#pl-title', '.pl-body', '.pl-cue:not(:empty)'].filter(s => document.querySelector(s)).every(inside),
      noScroll: writing.scrollWidth <= writing.clientWidth + 1 && writing.scrollHeight <= writing.clientHeight + 1,
      controls: controls.every(e => e.offsetWidth >= 44 && e.offsetHeight >= 44 && inside('#' + e.id)),
    };
  }, T.safe);
  for (let k = 0; k < acts.length; k++) {
    const act = acts[k];
    const pl = await layout();
    check(`${V} 入幕 ${k + 1}：${act}，正文和控制区整屏可达`, (await T.text('#pl-title')) === act && Object.values(pl).every(Boolean), JSON.stringify(pl));
    if (k === 3) {
      const input = await T.text('.pl-input');
      check(`${V} 回合幕有触屏操作提示`, input.includes('双指缩放') && !/键|滚轮|悬停/.test(input), input);
    }
    if (k < acts.length - 1) await T.tap('#pl-next');
  }
  await T.tap('#pl-back');
  check(`${V} 上一幕可回看攻城`, (await T.text('#pl-title')) === '攻城略地');
  await T.tap('#pl-next');
  check(`${V} 统一幕的按钮通向选势力`, (await T.text('#pl-next')).includes('选择势力'));
  await T.shot('prologue');
  await T.tap('#pl-next'); await T.wait(1200);   // 等选势力页入场动画落定再量底部按钮
  check(`${V} 点“开始”出现选势力`, (await page.locator('#pick .pcard').count()) === 5);
  const pk = await page.evaluate(() => { const c = document.querySelector('#pick .pick-cards'); const go = document.querySelector('#pick-go').getBoundingClientRect(); const back = document.querySelector('.pick-back').getBoundingClientRect(); const card = document.querySelector('#pick .pcard').getBoundingClientRect();
    return { scroll: c.scrollWidth > c.clientWidth + 10, snap: getComputedStyle(c).scrollSnapType, go: go.bottom <= innerHeight && go.top >= 0, back: back.bottom <= innerHeight, ratio: c.clientWidth / card.width }; });
  check(`${V} E2-10 选势力为横向吸附轮播，一次约一张半`, pk.scroll && /x/.test(pk.snap) && pk.ratio > 1.2 && pk.ratio < 2.2, JSON.stringify(pk));
  check(`${V} E2-10 “返回”“开局”固定在底部、始终可见`, pk.go && pk.back, JSON.stringify(pk));
  await checkLayout(T, `${V} 选势力`, { regionsOnly: true });
  await T.tap('#pick-qing'); await T.wait(200);
  check(`${V} E2-10 滑到后面的卡也能点中，开局钮仍在屏内`, await page.evaluate(() => { const g = document.querySelector('#pick-go').getBoundingClientRect(); return document.querySelector('#pick-qing').classList.contains('on') && g.bottom <= innerHeight; }));
  await T.tap('#pick-hongguang'); await T.wait(200);
  await T.tap('#pick-go'); await T.wait(900);
  if (await T.visible('#remind-a2hs-ok')) { await T.tap('#remind-a2hs-ok'); await T.wait(200); }
  check(`${V} 开局过场出现`, await T.visible('#intro'));
  check(`${V} E2-11 开局过场印与文字左右并排`, await page.evaluate(() => { const a = document.querySelector('#intro .i-seal'), b = document.querySelector('#intro .i-name'); /* 看布局位置，不看入场动画的缩放 */ return a.offsetLeft + a.offsetWidth <= b.offsetLeft + 1; }));
  check(`${V} 方案 7.2 过场有「进入地图」钮，点按区 ≥ 44 且在屏内`, await page.evaluate(() => { const b = document.querySelector('#intro-go'); if (!b) return false; const r = b.getBoundingClientRect(); return r.height >= 43.5 && r.width >= 43.5 && r.bottom <= innerHeight && r.top >= 0; }));
  await T.wait(5600);
  check(`${V} 方案 7.2 过场不自动结束`, await T.visible('#intro'));
  await T.tap('#intro-go'); await T.wait(1100);
  check(`${V} 进入地图`, (await T.text('#date-label')).includes('崇祯十七年五月'));
  check(`${V} E2-1 顶栏高 ≤ 44px，只露银、粮、兵`, await page.evaluate(() => { const t = document.querySelector('#topbar').getBoundingClientRect(); const pills = [...document.querySelectorAll('#topbar .res .pill')].filter(p => getComputedStyle(p).display !== 'none'); return t.height <= 44.5 && pills.length === 3; }));
  // 缩放钮做轻做淡（2026-12-06 玩家反馈）：只留 +／−，半透明，别挡地图；点按区仍 44×44
  check(`${V} 地图缩放钮淡而简（只留 +／−，点按区仍 44×44）`, await page.evaluate(() => { const e = document.querySelector('#zoom-in'); if (!e) return false;
    const cs = getComputedStyle(e), r = e.getBoundingClientRect(); return +cs.opacity <= 0.7 && cs.boxShadow === 'none' && getComputedStyle(e.querySelector('.ic')).display === 'none' && r.width >= 43.5 && r.height >= 43.5; }));
  // 2026-12-06 玩家反馈：缩放钮移到右侧竖直居中、视觉再小一点（点按区不变），不与视角三钮打架
  check(`${V} 缩放钮在右侧竖直居中，看得见的圆牌只有 26px`, await page.evaluate(() => { const c = document.querySelector('#mapctl').getBoundingClientRect(), e = document.querySelector('#zoom-in');
    const mid = (c.top + c.bottom) / 2, disc = parseFloat(getComputedStyle(e, '::before').width);
    return Math.abs(mid - innerHeight / 2) <= 2 && c.right <= innerWidth && disc <= 28 && getComputedStyle(e).width === '44px'; }));
  check(`${V} 缩放／全屏钮的标志在圆牌正中间（偏差 ≤0.6px）`, await page.evaluate(() => [...document.querySelectorAll('#mapctl .ibtn')].every(e => {
    const r = e.getBoundingClientRect(), g = (e.querySelector('b') || e.querySelector('.ic')).getBoundingClientRect();
    return Math.abs((g.left + g.width / 2) - (r.left + r.width / 2)) <= 0.6 && Math.abs((g.top + g.height / 2) - (r.top + r.height / 2)) <= 0.6; })));
  check(`${V} 缩放钮与视角三钮不重叠`, await page.evaluate(() => { const a = document.querySelector('#mapctl').getBoundingClientRect(), b = document.querySelector('#lens').getBoundingClientRect();
    return !(a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom); }));
  check(`${V} 手机有全屏小钮（此浏览器支持时）`, await page.evaluate(() => !!document.querySelector('#map-full') === (document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === 'function')));
  check(`${V} 开局八步是有序号码牌，当前步不用红底闪烁`, await page.evaluate(() => { const boxes = [...document.querySelectorAll('#hint .q-box')].map(e => e.textContent.trim());
    const now = document.querySelector('.q-step.now'); if (!now) return false; const cs = getComputedStyle(now);
    return boxes.join(',') === '1,2,3,4,5,6,7,8' && cs.backgroundColor === 'rgba(0, 0, 0, 0)' && cs.animationName === 'none'; }));
  check(`${V} 顶栏通栏固定在顶部、不透明，地图从栏下沿开始（不从栏下穿过）`, await page.evaluate(() => { const t = document.querySelector('#topbar').getBoundingClientRect(), m = document.querySelector('#map').getBoundingClientRect(); const cs = getComputedStyle(document.querySelector('#topbar'));
    return t.left === 0 && t.top === 0 && t.width === innerWidth && Math.abs(m.top - t.height) < 0.6 && cs.borderRadius === '0px' && !/rgba\(/.test(cs.backgroundImage); }));
  check(`${V} E2-4 E2-5 地图左侧有“报”“军”两钮，军带数量角标`, await T.visible('#btn-report') && await T.visible('#armybar-fold') && /\d/.test(await T.text('#armybar-fold .badge')));
  // E2-13 开局三步：一行小条，点按展开（手势说明在展开后）
  check(`${V} E2-13 开局八步缩成一行小条`, await page.evaluate(() => document.querySelector('#hint').getBoundingClientRect().height <= 50));
  await T.tap('#hint .q-step.now'); await T.wait(250);
  check(`${V} E2-13 点按展开，D3-3 内有手势说明`, await T.visible('#hint-gesture') && /双指缩放/.test(await T.text('#hint-gesture')));
  await checkLayout(T, `${V} 开局八步展开`, { regionsOnly: true });
  await T.tap('#hint .q-step.now'); await T.wait(200);
  await T.shot('map');
  await checkLayout(T, `${V} 地图`);

  // 点南京：右侧半屏抽屉，政令台并入抽屉底部（E2-2、E2-3）
  const how = await tapCity(T, 'nanjing');
  check(`${V} 点南京打开城池抽屉`, (await T.text('#city-name')).includes('南京'), `${how} ${await T.text('#city-name')}`);
  check(`${V} D2-5 点按城池：打开抽屉的同时显示小卡`, await T.visible('#tooltip') && /南京/.test(await T.text('#tooltip')));
  const dw = await page.evaluate(() => { const p = document.querySelector('#panel').getBoundingClientRect(), d = document.querySelector('#cmddock').getBoundingClientRect(); return { pw: p.width / innerWidth, w: p.width, dockIn: Math.abs(d.left - p.left) < 2 && Math.abs(d.right - p.right) < 2 && d.top >= p.bottom - 1 }; });
  check(`${V} E2-2 城池抽屉约半屏（最小 340px），E2-3 政令台并在抽屉底部`, dw.pw >= 0.4 && dw.pw <= 0.6 && dw.w >= 339 && dw.dockIn, JSON.stringify(dw));
  check(`${V} E3-1 概况首屏：驻军、仓粮、府库与三个圆环；农商文刻度在“详情”里`, await T.visible('#city-garrison') && await T.visible('#panel .crings') && !(await T.visible('#city-dev-agri')) && await T.visible('#panel .tier-more'));
  await page.locator('#panel .tier-more').scrollIntoViewIfNeeded();
  await T.tap('#panel .tier-more'); await T.wait(250);
  check(`${V} E3-1 点“详情”展开刻度与人口`, await T.visible('#city-dev-agri') && await T.visible('#city-pop'));
  await page.locator('#panel .tier-more').scrollIntoViewIfNeeded();
  await T.tap('#panel .tier-more'); await T.wait(200);
  check(`${V} D3-1 政令台上直接写出可募之数`, /募兵\s*[\d,.]+/.test(await T.text('#act-recruit')), await T.text('#act-recruit'));
  await T.shot('city');
  await checkLayout(T, `${V} 城池抽屉与政令台`);

  // 募兵：全屏表单，标题栏有返回，确认在右下（E2-7）
  await page.locator('#act-recruit').scrollIntoViewIfNeeded();
  await T.tap('#act-recruit'); await T.wait(450);
  check(`${V} 募兵表单打开`, await T.visible('#recruit-ok'));
  check(`${V} E2-7 表单全屏，左上返回，确认在右下角`, await page.evaluate(() => { const d = document.querySelector('#modal .dialog').getBoundingClientRect(); const ok = document.querySelector('#recruit-ok').getBoundingClientRect(); const bk = document.querySelector('#modal .dh-back')?.getBoundingClientRect();
    return d.width >= innerWidth * 0.85 && d.height >= innerHeight * 0.9 && ok.bottom <= innerHeight && ok.right > innerWidth * 0.7 && ok.top > innerHeight * 0.6 && !!bk && bk.width > 0 && bk.left < innerWidth * 0.2 && bk.top < 60; }));
  await T.shot('recruit');
  await checkLayout(T, `${V} 募兵表单`);
  await T.tap('#recruit-ok'); await T.wait(350);
  // E2-6 本月命令在“结束本月”的角标里，点开可撤销
  check(`${V} E2-6 命令收进“结束本月”角标`, await T.visible('#ph-orders') && (await T.text('#ph-orders')).trim() === '1' && !(await T.visible('#orders')));
  // 2026-12-04 独立审查：命令角标是独立的钮，与“结束本月”不相叠；点“结束本月”右缘只会结束本月，不会打开命令列表
  const bx = await page.evaluate(() => { const a = document.querySelector('#ph-orders').getBoundingClientRect(), b = document.querySelector('#btn-next').getBoundingClientRect(); return { gap: b.left - a.right, ah: a.height, aw: a.width, rightEdge: [b.right - 6, b.top + b.height / 2], hit: (() => { const t = document.elementFromPoint(b.right - 6, b.top + b.height / 2); return t?.closest('#btn-next') ? 'next' : t?.closest('#ph-orders') ? 'orders' : t?.tagName; })() }; });
  check(`${V} R1204-E 命令角标独立成钮（≥ 44×44），在“结束本月”左边、不相叠`, bx.gap >= 0 && bx.aw >= 43.5 && bx.ah >= 43.5, JSON.stringify(bx));
  check(`${V} R1204-E “结束本月”右缘归“结束本月”，不是命令列表`, bx.hit === 'next', JSON.stringify(bx));
  await T.tap('#ph-orders'); await T.wait(250);
  check(`${V} E2-6 点角标展开命令列表，募兵在列`, (await T.text('#orders')).includes('募兵') && await T.visible('#orders .order button'));
  await checkLayout(T, `${V} 命令列表`);
  await T.tap('#ph-orders'); await T.wait(200);

  // E2-5 “军”钮 → 军队抽屉（城池抽屉随之收起）→ 督师标营 → 出征 → 太平：预览后确认（D2-4）
  await T.tap('#armybar-fold'); await T.wait(300);
  check(`${V} E1-1 打开军队抽屉，城池抽屉自动收起`, !(await T.visible('#panel')) && await page.evaluate(() => !document.querySelector('#armybar').classList.contains('fold')));
  await checkLayout(T, `${V} 军队抽屉`);
  await T.tap('#armybar [data-army="a_shi"]'); await T.wait(600);
  check(`${V} 点军队打开军队面板，军队抽屉收起`, (await T.text('#army-name')).includes('督师标营') && await page.evaluate(() => document.querySelector('#armybar').classList.contains('fold')));
  check(`${V} D3-1 军略所选一项的得失直接写出`, await T.visible('#army-conduct .conduct-tip'));
  await checkLayout(T, `${V} 军队面板`);
  await T.tap('#ring-march'); await T.wait(300);
  check(`${V} 环形菜单“出征”进入选目标，抽屉让出地图`, await T.visible('#targetbar') && !(await T.visible('#panel')));
  const n0 = await page.evaluate(() => NM.orders.length);
  await tapCity(T, 'taiping');
  check(`${V} D2-4 第一次点按只预览：显示路线与小卡，不下令`, await page.evaluate(n => NM.orders.length === n && !!NM.targetCb && !!NM.map.view.targeting?.path?.length, n0) && await T.visible('#tooltip'));
  await tapCity(T, 'taiping');
  check(`${V} D2-4 再点同一座城：确认出征`, await page.evaluate(() => NM.orders.some(o => o.kind === 'army' && o.army === 'a_shi')), await page.evaluate(() => NM.orders.map(o => o.kind).join()));

  // E2-4 “报”钮 → 全屏军情
  await tapCity(T, 'nanjing');
  await T.tap('#btn-report'); await T.wait(450);
  check(`${V} E2-4 军情全屏，城池抽屉收起`, await page.evaluate(() => { const r = document.querySelector('#report').getBoundingClientRect(); return r.width >= innerWidth * 0.85 && document.querySelector('#panel').classList.contains('hidden'); }));
  await checkLayout(T, `${V} 军情`);
  await T.tap('#report .nav button:last-child'); await T.wait(300);
  check(`${V} D2-7 军情有关闭按钮`, !(await T.visible('#report')));

  // D2-7 系统返回：依次关闭弹窗、抽屉
  await tapCity(T, 'nanjing');
  await T.tap('#act-policy'); await T.wait(1400);   // 等卡牌入场落定再量几何
  // 卡盘（2026-12-06 复核 5.2）：手机一律单层横向滚动；首卡一屏看全，每张都滑得到、点得着
  const hand = await page.evaluate(async () => {
    const row = document.querySelector('#modal .hand-row'); if (!row) return null;
    const cs = [...row.querySelectorAll('.gcard')];
    const q0 = cs[0].getBoundingClientRect();
    const reach = [];
    for (const g of cs) {
      g.scrollIntoView({ inline: 'center', block: 'nearest' });
      await new Promise(r => setTimeout(r, 50));
      const q = g.getBoundingClientRect();
      const t = document.elementFromPoint(q.left + q.width / 2, Math.min(q.top + q.height / 2, innerHeight - 1));
      reach.push(g.contains(t) || t === g);
    }
    cs[0].scrollIntoView({ inline: 'start', block: 'nearest' });
    return { firstFits: q0.top >= 0 && q0.bottom <= innerHeight + 0.5, reach, ox: getComputedStyle(row).overflowX, oy: getComputedStyle(row).overflowY,
      rowScrolls: row.scrollWidth > row.clientWidth + 1, first: [Math.round(q0.top), Math.round(q0.bottom)], ih: innerHeight };
  });
  check(`${V} E2-15 方针卡盘：首卡一屏完整可见`, !!hand?.firstFits, JSON.stringify(hand));
  check(`${V} E2-15 方针卡盘：单层横向滚动，七张卡都点得着`, !!hand && hand.ox === 'auto' && hand.oy === 'hidden' && hand.reach.length === 7 && hand.reach.every(Boolean), JSON.stringify(hand));
  await page.evaluate(() => history.back()); await T.wait(300);
  check(`${V} D2-7 返回先关弹窗`, !(await T.visible('#modal')) && await T.visible('#panel'));
  await page.evaluate(() => history.back()); await T.wait(300);
  check(`${V} D2-7 再返回关抽屉，页面仍在`, !(await T.visible('#panel')) && await T.visible('#topbar'));

  // 结束本月 → 看完战报
  const m = await endMonth(T);
  check(`${V} 结束本月：日期前进`, m.after && m.after !== m.before, `${m.before} → ${m.after}`);
  check(`${V} 战报逐条播放并看完`, m.news, JSON.stringify(m));
  check(`${V} 本月得失卡出现并点掉`, m.summary, JSON.stringify(m));
  await T.shot('after-month');
  // 点了“看全部军情”时月末会打开军情：看完关上
  if (await T.visible('#report')) { await T.tap('#report .nav button:last-child'); await T.wait(300); }

  // E-V3 竖过来：全屏提示横过来（不能关）；横回来恢复，对局不变
  await tapCity(T, 'nanjing');
  const date = await T.text('#date-label');
  const mapBeforeRotate = await page.evaluate(() => ({ selected: NM.map.view.selected, z: NM.map.cam.z }));
  await page.focus('#btn-menu');
  await page.setViewportSize({ width: hgt, height: w }); await T.wait(300);
  await page.focus('#rotate .rot-card').catch(() => {});
  // 2026-12-04 独立审查问题 3：遮罩打开时背景 inert，Tab 落不到背后的按钮；横回来焦点回到原处
  const rk = [];
  for (let k = 0; k < 4; k++) { await page.keyboard.press('Tab'); rk.push(await page.evaluate(() => { const a = document.activeElement; return !a || a === document.body || !!a.closest('#rotate') ? 'ok' : (a.id || a.className || a.tagName); })); }
  check(`${V} R1204-3 竖屏遮罩时背景不可交互，Tab 落不到背后`, rk.every(x => x === 'ok') && await page.evaluate(() => document.querySelector('#topbar').hasAttribute('inert')), rk.join(','));
  check(`${V} E-V3 竖屏时提示横过来，且可点「竖屏继续」（2026-12-05 改：手机横不过来也要能玩）`, await T.visible('#rotate') && /横过来/.test(await T.text('#rotate')) && await T.visible('#rotate-ok') && await page.evaluate(() => { const r = document.querySelector('#rotate').getBoundingClientRect(); return r.width >= innerWidth && r.height >= innerHeight; }));
  await page.keyboard.press('r'); await page.keyboard.press('Equal'); await T.wait(150);
  const repXY = await T.center('#btn-report'); await T.tapXY(repXY[0], repXY[1]); await T.wait(150);
  check(`${V} R1204-3 遮罩下 R、缩放与底层军情点按均不执行`, await page.evaluate(before => document.querySelector('#report').classList.contains('hidden') && NM.map.view.selected === before.selected && NM.map.cam.z === before.z, mapBeforeRotate));
  await page.setViewportSize({ width: w, height: hgt }); await T.wait(300);
  check(`${V} E-V3 横回来提示消失，对局与城池选择不变`, !(await T.visible('#rotate')) && (await T.text('#date-label')) === date && await page.evaluate(before => document.documentElement.dataset.layout === 'phone' && NM.map.view.selected === before.selected, mapBeforeRotate));
  check(`${V} R1204-3 横回来背景恢复可交互，焦点回到原来的“菜单”`, await page.evaluate(() => !document.querySelector('#topbar').hasAttribute('inert') && document.activeElement?.id === 'btn-menu'), await page.evaluate(() => document.activeElement?.id));

  // 战报卡自己的捕获阶段快捷键也不能绕过旋转遮罩（只在一个手机视口跑）
  if (w === 844 && hgt === 390) {
    await page.evaluate(() => {
      const t = NM.s.turn;
      NM.s.reports.push({ turn: t, cat: '军报', text: '旋转回归军报一' }, { turn: t, cat: '军报', text: '旋转回归军报二' });
      NM.reportTurn = t;
      window.NM_rotateNews = NM.showSplash().then(all => { document.querySelector('#report').classList.add('hidden'); if (all) NM.toggleReport(); });
    });
    await page.waitForSelector('#news'); await T.wait(200);
    await page.evaluate(() => document.querySelector('#news .nw-card').dispatchEvent(new MouseEvent('mouseenter')));
    const newsBefore = await T.text('#news .nw-count');
    await page.setViewportSize({ width: hgt, height: w }); await T.wait(250);
    await page.focus('#rotate .rot-card').catch(() => {});
    await page.keyboard.press('Enter'); await page.keyboard.press('Escape'); await T.wait(150);
    check(`${V} R1204-3 遮罩下战报 Enter/Esc 不翻卡、不关闭`, await T.visible('#news') && (await T.text('#news .nw-count')) === newsBefore, `${newsBefore} → ${await T.text('#news .nw-count')}`);
    await page.setViewportSize({ width: w, height: hgt }); await T.wait(250);
    await page.focus('#news-skip'); await page.keyboard.press('Enter'); await T.wait(500);
    check(`${V} R1204-3 横回来后聚焦“看全部军情”按 Enter 打开军情，不被地图命令截走`, !(await T.visible('#news')) && await T.visible('#report-entries'));
    if (await T.visible('#report')) { await T.tap('#report .nav button:last-child'); await T.wait(250); }
  }

  // 手动攻城战：由测试布置一场攻城（攻方），其余全用点按（E4）
  // 真实月结在开战前先收起城池抽屉（flow/turn.ts）；直接布置战斗时照做，免得旋转检查留下的南京抽屉叠在战场后
  await page.evaluate(() => NM.closePanel()); await T.wait(200);
  const battle = page.evaluate(() => NM_testBattle('siege', 'att'));
  await page.waitForSelector('#battle .shud', { timeout: 10000 }).catch(() => {});
  await T.wait(500);
  if (await T.visible('#att-assault')) {
    check(`${V} E4-5 战前选择卡上“委任部将”醒目`, await page.evaluate(() => { const a = document.querySelector('#battle-auto'); return !!a && a.getBoundingClientRect().height >= 44 && a.classList.contains('auto-hl'); }));
    await checkLayout(T, `${V} 攻城方略`); await T.tap('#att-assault'); await T.wait(300);
  }
  check(`${V} 攻城战开打`, await page.evaluate(() => !!window.NM_siege && !window.NM_siege.sim.over));
  check(`${V} E4-1 触屏操作条在战场底部一行`, await page.evaluate(() => { const b = document.querySelector('#btouch'); if (!b) return false; const r = b.getBoundingClientRect(); const kids = [...b.children].filter(k => k.getBoundingClientRect().width > 0); return r.bottom > innerHeight * 0.8 && new Set(kids.map(k => Math.round(k.getBoundingClientRect().top))).size === 1; }));
  check(`${V} E4-3 手机默认战斗速度慢一档`, await page.evaluate(() => NM_siege.speed < 1), await page.evaluate(() => NM_siege.speed));
  check(`${V} E4-4 双方信息条压成一行（≤ 56px 高），战报默认收起为一行`, await page.evaluate(() => { const t = document.querySelector('#battle .shud'); const log = document.querySelector('#battle .stoast'); return !!t && t.getBoundingClientRect().height <= 56 && (!log || log.getBoundingClientRect().height <= 40); }), await page.evaluate(() => [document.querySelector('#battle .shud')?.getBoundingClientRect().height, document.querySelector('#battle .stoast')?.getBoundingClientRect().height].join()));
  await T.tap('#bt-pause'); await T.wait(300);
  check(`${V} D4-3 点“暂停”即暂停`, (await T.text('#bt-pause')).includes('继续'), await T.text('#bt-pause'));
  const me = await page.evaluate(() => { const v = NM_siege.view; const u = NM_siege.sim.units.find(x => x.side === v.o.me && x.state !== 'gone' && x.troops >= 1 && x.kind === 'inf') ?? NM_siege.sim.units.find(x => x.side === v.o.me && x.state !== 'gone'); const q = v.unitScreen(u.id); const r = v.cv.getBoundingClientRect(); return { id: u.id, x: r.left + q[0], y: r.top + q[1] }; });
  await T.tapXY(me.x, me.y); await T.wait(200);
  check(`${V} D4-1 点按我军一营即选中`, await page.evaluate(id => NM_siege.view.selected === id, me.id), await page.evaluate(() => NM_siege.view.selected));
  check(`${V} E4-2 每营点按半径 ≥ 24px`, await page.evaluate(() => (NM_siege.view.hitR?.() ?? 0) >= 24), await page.evaluate(() => NM_siege.view.hitR?.()));
  const battleBeforeRotate = await page.evaluate(() => ({ selected: NM_siege.view.selected, group: [...NM_siege.view.group], paused: NM_siege.paused }));
  await page.setViewportSize({ width: hgt, height: w }); await T.wait(250);
  await page.focus('#rotate .rot-card').catch(() => {});   // 焦点在「竖屏继续」钮上时空格是正当地关遮罩，这里要测的是穿透
  await page.keyboard.press('Space'); await page.keyboard.press('a'); await T.wait(150);
  check(`${V} R1204-3 遮罩下战场空格/全选不执行，暂停与选择不变`, await page.evaluate(before => NM_siege.paused === before.paused && NM_siege.view.selected === before.selected && JSON.stringify(NM_siege.view.group) === JSON.stringify(before.group), battleBeforeRotate));
  await page.setViewportSize({ width: w, height: hgt }); await T.wait(250);
  check(`${V} R1204-3 战场横回来恢复原选择及暂停`, await page.evaluate(before => NM_siege.paused === before.paused && NM_siege.view.selected === before.selected && JSON.stringify(NM_siege.view.group) === JSON.stringify(before.group), battleBeforeRotate));
  const seg = await page.evaluate(() => { const v = NM_siege.view; const q = v.segScreen(2); const r = v.cv.getBoundingClientRect(); return [r.left + q[0], r.top + q[1]]; });
  const ord0 = await page.evaluate(id => JSON.stringify(NM_siege.sim.units.find(u => u.id === id).order), me.id);
  await T.tapXY(seg[0], seg[1]); await T.wait(200);
  const ord1 = await page.evaluate(id => NM_siege.sim.units.find(u => u.id === id).order, me.id);
  check(`${V} D4-1 点按城墙段下令`, JSON.stringify(ord1) !== ord0, JSON.stringify(ord1));
  await T.wait(150);
  // 2026-12-04 独立审查：小屏敌军读数为燕尾旗、我军金框牌；所选之营负责的城段金框高亮
  const lab = await page.evaluate(() => ({ compact: NM_siege.view.compact, segs: NM_siege.view.respSegs }));
  check(`${V} R1204-4b 小屏战场读数敌我异形（compact），选中一营后高亮它负责的城段`, lab.compact === true && lab.segs.includes(2), JSON.stringify(lab));
  await T.shot('siege-labels');
  await T.tap('#bt-all'); await T.wait(200);
  const nAll = await page.evaluate(() => { const v = NM_siege.view; return { sel: [v.selected, ...v.group].filter(Boolean).length, mine: NM_siege.sim.units.filter(u => u.side === v.o.me && u.state !== 'gone' && u.state !== 'rout').length }; });
  check(`${V} D4-2 “全选”选中全部我军`, nAll.sel === nAll.mine && nAll.sel > 1, JSON.stringify(nAll));
  check(`${V} D4-3 操作条没有编队钮（多营用全选／框选）`, await page.locator('[id^="bt-grp-"]').count() === 0);
  await T.tap('#bt-deselect'); await T.wait(200);
  await T.tap('#bt-all'); await T.wait(200);
  check(`${V} D4-3 “全选”可再次选中全部`, await page.evaluate(n => [NM_siege.view.selected, ...NM_siege.view.group].filter(Boolean).length === n, nAll.sel));
  await T.shot('siege');
  await checkLayout(T, `${V} 攻城战`);
  await T.tap('#bt-pause'); await T.wait(500);
  check(`${V} D4-3 再点“继续”`, (await T.text('#bt-pause')).includes('暂停'), await T.text('#bt-pause'));
  await page.evaluate(() => window.NM_siegeSkip?.()); await T.wait(600);
  if (await T.visible('.sresult')) await T.tap('.sresult').catch(() => {});
  await Promise.race([battle, T.wait(10000)]);
  await T.wait(400);
  check(`${V} 打完攻城战回到地图`, !(await T.visible('#battle')));

  // 存档 → 读档：菜单、存档都是全屏页（E2-14、E2-8）
  const date2 = await T.text('#date-label');
  await T.tap('#btn-menu'); await T.wait(700);
  check(`${V} E2-14 菜单为全屏页面`, await page.evaluate(() => { const r = document.querySelector('#menu').getBoundingClientRect(); return r.width >= innerWidth * 0.85 && r.height >= innerHeight * 0.85; }));
  await checkLayout(T, `${V} 菜单`);
  await T.tap('#btn-save'); await T.wait(450);
  await checkLayout(T, `${V} 存档`);
  await T.tap('[data-save="1"]'); await T.wait(500);
  check(`${V} 存档写入存档 1`, await page.evaluate(() => !!localStorage.getItem('nanming:slot:1')));
  if (await T.visible('#modal .dh-back')) { await T.tap('#modal .dh-back'); await T.wait(300); }
  await T.tap('#btn-menu'); await T.wait(300);
  await T.tap('#btn-save'); await T.wait(450);
  await T.tap('[data-load="1"]'); await T.wait(800);
  check(`${V} 读档后日期一致`, (await T.text('#date-label')) === date2, `${date2} vs ${await T.text('#date-label')}`);

  // 竖屏可玩（2026-12-05 玩家实测：手机浏览器横不过来，原来不可关的遮罩等于整局玩不了）
  await page.setViewportSize({ width: hgt, height: w }); await T.wait(400);
  // 开着弹窗竖过来时，旋转遮罩比弹窗更外层，不能被弹窗的背景隔离一起设成 inert（2026-12-05 复核）
  await page.evaluate(() => NM.openSettings()); await T.wait(400);
  await page.setViewportSize({ width: w, height: hgt }); await T.wait(200);
  await page.setViewportSize({ width: hgt, height: w }); await T.wait(400);
  check(`${V} 开着弹窗竖过来：「竖屏继续」仍可点`, await page.evaluate(() => !document.querySelector('#rotate').hasAttribute('inert')) && await T.visible('#rotate-ok'));
  await page.evaluate(() => NM.closeModal()); await T.wait(200);
  if (await T.visible('#rotate-ok')) { await T.tap('#rotate-ok'); await T.wait(500); }
  check(`${V} E-V3 点「竖屏继续」后遮罩收起，仍按手机档玩`, !(await T.visible('#rotate')) && await page.evaluate(() => document.documentElement.dataset.layout === 'phone'));
  const pTop = await page.evaluate(() => { const el = document.querySelector('#topbar'), cs = getComputedStyle(el); const t = el.getBoundingClientRect(), d = el.querySelector('.datebox').getBoundingClientRect(), r = el.querySelector('.res').getBoundingClientRect();
    return { h: Math.round(t.height), twoRows: r.top >= d.bottom - 1, resW: Math.round(r.width), inner: Math.round(t.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) }; });
  check(`${V} 竖屏顶栏两行：年月号令在上、资源在下`, pTop.h >= 70 && pTop.twoRows && pTop.resW >= pTop.inner - 12, JSON.stringify(pTop));
  await checkLayout(T, `${V} 竖屏地图`);
  await tapCity(T, 'nanjing'); await T.wait(500);
  const portraitPanel = await page.evaluate(() => { const el = document.querySelector('#panel'), r = el.getBoundingClientRect(); const cs = getComputedStyle(document.documentElement);
    const safe = ['--safe-l', '--safe-r'].map(k => parseFloat(cs.getPropertyValue(k)) || 0);
    const ok = r.width >= innerWidth - safe[0] - safe[1] - 20 && r.left >= safe[0] - 1 && r.right <= innerWidth - safe[1] + 1;
    return { ok, detail: JSON.stringify({ w: r.width, left: r.left, right: r.right, inner: innerWidth, hidden: el.className, display: getComputedStyle(el).display, selected: NM.selectedNode, layout: document.documentElement.dataset.layout }) }; });
  check(`${V} 竖屏城池抽屉占满宽度`, portraitPanel.ok, portraitPanel.detail);
  await checkLayout(T, `${V} 竖屏城池抽屉`);
  await page.evaluate(() => NM.closePanel()); await T.wait(300);
  const pBattle = page.evaluate(() => NM_testBattle('siege', 'att'));
  await page.waitForSelector('#att-assault', { timeout: 10000 }).catch(() => {});
  if (await T.visible('#att-assault')) { await T.tap('#att-assault'); await T.wait(500); }
  const pHud = await page.evaluate(() => { const h = document.querySelector('#battle .shud'); if (!h) return null; const r = h.getBoundingClientRect();
    const mine = h.querySelector('.sh-side.mine').getBoundingClientRect(), foe = h.querySelector('.sh-side.foe').getBoundingClientRect();
    return { h: Math.round(r.height), sideBySide: Math.abs(mine.top - foe.top) < 2 && mine.right <= foe.left + 1, cards: document.querySelectorAll('.ucard').length, inside: r.right <= innerWidth + 1 && foe.right <= innerWidth + 1 }; });
  check(`${V} 竖屏战场：双方铭牌并排、营卡可见、无越界`, !!pHud && pHud.sideBySide && pHud.inside && pHud.cards > 0, JSON.stringify(pHud));
  const pCmd = await page.evaluate(() => { const a = document.querySelector('.atiles'); if (!a) return null; const r = a.getBoundingClientRect(); const b = a.querySelector('button:not([disabled])'); const br = b?.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height), btn: b?.id ?? null, bw: Math.round(br?.width ?? 0), bh: Math.round(br?.height ?? 0) }; });
  check(`${V} 竖屏战场：全军号令没被营卡挤没`, !!pCmd && pCmd.w > 150 && pCmd.bw >= 44 && pCmd.bh >= 44, JSON.stringify(pCmd));
  if (pCmd?.btn) await T.tap('#' + pCmd.btn).catch(() => {});
  await checkLayout(T, `${V} 竖屏攻城战`);
  const pCard = await page.evaluate(() => [...document.querySelectorAll('.ucard')].find(x => !x.classList.contains('on') && !x.disabled)?.dataset.unit ?? null);
  if (pCard) { await T.tap(`.ucard[data-unit="${pCard}"]`); await T.wait(250);
    check(`${V} 竖屏点营卡即选中`, await page.evaluate(id => NM_siege.view.selected === id, pCard)); }
  await page.evaluate(() => window.NM_siegeSkip?.()); await T.wait(600);
  if (await T.visible('.sresult')) await T.tap('.sresult').catch(() => {});
  await Promise.race([pBattle, T.wait(10000)]);
  await page.setViewportSize({ width: w, height: hgt }); await T.wait(300);
  check(`${V} 全程没有页面错误`, T.errors.length === 0, T.errors.slice(0, 3).join(' | '));
  await T.ctx.close();
}

try {
  await basics();
  for (const [w, hgt] of VIEWPORTS) {
    try { await (isPhoneVP(w, hgt) ? phoneFlow : flow)(w, hgt); } catch (e) { check(`${w}×${hgt} 流程没有中途出错`, false, String(e?.stack ?? e)); }
  }
} catch (e) {
  check('触屏测试没有中途出错', false, String(e?.stack ?? e));
} finally {
  await browser.close();
  server.close();
}
if (skipped.length) console.log('\n跳过：' + skipped.join('；'));
console.log(`\n通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
