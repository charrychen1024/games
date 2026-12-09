/* 南明 · 端到端测试：node tools/e2e.mjs（先 npm run build）
 * 用真实鼠标操作走一遍试玩：点城、下令、号令下属、推进十二个月、处理战斗与史事抉择、存读档、样稿局面的手动守城。 */
import { serve } from './serve.mjs';
import pw from './pw.mjs';
import fs from 'node:fs';
// 运行截图写入独立结果目录（不进仓库）
const OUT = process.env.E2E_OUT ?? 'test-results';
fs.mkdirSync(OUT, { recursive: true });
const PORT = Number(process.env.NM_E2E_PORT) || 8212; // 多个工作区并行测试时各用一个端口
let pass = 0, fail = 0;
const check = (name, ok, detail) => { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (detail ? '  [' + detail + ']' : '')); } };

const server = await serve(PORT);
const browser = await pw.launch(); // PW_BROWSER=webkit|firefox 换内核（规格 C4-2）
console.log('浏览器：' + pw.browserName);
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
// C-V1：运行时不得请求任何 Google 域名
const googleReqs = [];
const watchGoogle = p => p.on('request', r => { if (/(^|\.)(google(apis)?|gstatic)\.com$/.test(new URL(r.url()).hostname)) googleReqs.push(r.url()); });
watchGoogle(page);
const wait = ms => page.waitForTimeout(ms);
const visible = sel => page.locator(sel).first().isVisible().catch(() => false);
const text = sel => page.locator(sel).first().innerText().catch(() => '');
// 画布内坐标要加画布在页面中的位置：顶栏通栏后地图不再从页面顶端开始（2026-12-05）
const armyXY = id => page.evaluate(id => { const m = NM.map, r = m.canvas.getBoundingClientRect(); const h = m.armyHits.find(x => x.id === id) ?? m.armyHits.find(x => x.stack.includes(id)); if (!h) return null; return [r.left + h.x, r.top + h.y]; }, id);

/** 推进一个月：遇到史事抉择选第一项，遇到战斗交给部将自动打完 */
async function nextMonth(manualBattle = false, probe = null) {
  const before = await text('#date-label');
  await page.click('#btn-next');
  const t0 = Date.now();
  let fall = '', summary = null, battles = 0, choices = 0, manualDone = false, battleScene = false, newsSeen = false, newsArtMotion = '', marched = 0, siegeProbe = null;
  while (Date.now() - t0 < 150000) {
    if (await visible('[data-choice]')) {
      if (probe && !probe.done) {
        // 审查复盘 1：强制决断按 Esc、Tab、点背景都不能离开
        probe.done = true;
        await wait(600);
        await page.keyboard.press('Escape'); await wait(200);
        probe.esc = await visible('[data-choice]');
        for (let k = 0; k < 6; k++) await page.keyboard.press('Tab');
        probe.focusIn = await page.evaluate(() => !!document.activeElement?.closest('#modal'));
        await page.mouse.click(8, 450); await wait(200);
        probe.bg = await visible('[data-choice]');
      }
      if (probe && probe.scene === undefined) probe.scene = await page.evaluate(() => { const c = document.querySelector('#modal .dialog > .scene canvas'); return !!c && c.width > 200; });
      await page.click('[data-choice="0"]', { timeout: 1000 }).catch(() => {}); choices++; await wait(150); continue;
    }
    // 即时战斗（攻城、守城、野战、水战）：一开场即交战，守城先择大计；亲征则在战场上选一营下一道令，再由部将快进打完；打完自行收场
    if (await visible('#battle .shud') && !(await page.evaluate(() => !!window.NM_siege?.sim?.over))) {
      if (['battle', 'siege', 'naval'].includes(await page.evaluate(() => NM_audio().want))) battleScene = true;
      const def = await visible('#def-hold');
      if (manualBattle && !manualDone) {
        if (def) { await page.click('#def-hold'); await wait(300); }
        const me = await page.evaluate(() => { const v = NM_siege.view; const u = NM_siege.sim.units.find(x => x.side === v.o.me && x.state !== 'gone' && x.troops >= 1); const q = v.unitScreen(u.id); const r = v.cv.getBoundingClientRect(); return { id: u.id, x: r.left + q[0], y: r.top + q[1] }; });
        await page.mouse.click(me.x, me.y); await wait(150);
        const picked = await page.evaluate(() => NM_siege.view.selected);
        if (def) {
          // 再点本营所守之段：边守边修
          await page.mouse.click(me.x, me.y); await wait(150);
        } else {
          const seg = await page.evaluate(() => { const v = NM_siege.view; const q = v.segScreen?.(2) ?? null; const r = v.cv.getBoundingClientRect(); return q ? [r.left + q[0], r.top + q[1]] : null; });
          if (seg) { await page.mouse.click(seg[0], seg[1]); await wait(150); }
        }
        const ord = await page.evaluate(id => NM_siege.sim.units.find(u => u.id === id)?.order, me.id);
        siegeProbe = { cards: await page.locator('#battle-ui .ucard').count(), resolve: await visible('.sres'), def, picked: picked === me.id, order: ord?.t, tray: await page.locator('.otray, .otile').count() };
        await wait(800); manualDone = true;
      } else if (def) { await page.click('#battle-auto').catch(() => {}); await wait(200); }
      await page.evaluate(() => window.NM_siegeSkip?.()); await wait(300); continue;
    }
    if (await visible('.sresult')) { battles++; await page.waitForFunction(() => document.querySelector('#battle')?.classList.contains('hidden'), null, { timeout: 8000 }).catch(() => {}); continue; }
    marched = Math.max(marched, await page.evaluate(() => Object.keys(NM.map.view.anim?.paths ?? {}).length).catch(() => 0));
    if (await visible('#news-skip')) {
      newsSeen = true;
      if (!newsArtMotion) newsArtMotion = await page.evaluate(() => document.querySelector('#news .na')?.dataset.motion ?? '');
      if (probe && probe.cardSound === undefined) probe.cardSound = await page.evaluate(() => document.querySelector('#news .nw-card')?.dataset.sound ?? '');
      if (probe?.enter === false) {
        // 视听审查 4：焦点在“看全部军情”上按回车，执行的是这个按钮，不是翻到下一条
        probe.enter = true;
        await page.focus('#news-skip'); await page.keyboard.press('Enter'); await wait(450); continue;
      }
      await page.click('#news-skip', { timeout: 1000 }).catch(() => {}); await wait(450); continue;
    }
    if (await visible('#fall')) {
      if (!fall) fall = await text('#fall');
      await page.click('#fall', { timeout: 1000 }).catch(() => {}); await wait(500); continue;
    }
    if (await visible('.bm-card')) { await page.click('.bm-card', { timeout: 1000 }).catch(() => {}); await wait(1500); continue; }
    if (await visible('#summary-ok')) {
      if (!summary) summary = { tiles: await page.locator('#month-summary .res .gcard').count(), text: await text('#modal'), tips: await page.evaluate(() => [...document.querySelectorAll('#month-summary .gc-chip')].map(e => e.dataset.tip).join(',')),
        unity: await text('#ms-unity'),
        hit: await text('#ms-hit'), next: await text('#ms-next'), hitNode: await page.getAttribute('#ms-hit', 'data-node', { timeout: 300 }).catch(() => null) };
      // 2026-12-04 独立审查：点“要事”里的命令结果，关掉总结并飞到那座城
      if (probe?.goHit && summary.hitNode) { await page.click('#ms-hit', { timeout: 1000 }).catch(() => {}); await wait(200); continue; }
      await page.click('#summary-ok', { timeout: 1000 }).catch(() => {}); await wait(200); continue;
    }
    // 结算、翻月动画、要闻都过去之后才算这个月结束
    if (!(await page.evaluate(() => NM.resolving))) break;
    await wait(150);
  }
  await wait(200);
  return { fall, summary, before, after: await text('#date-label'), battles, choices, battleScene, newsSeen, newsArtMotion, marched, siegeProbe };
}

/** C-V5：Service Worker 生效后断网刷新，游戏仍能打开并读档（用主流程留下的自动存档） */
let serverDown = false;
/** 另一页推进一个月：抉择选第一项、战斗交部将、战报跳过、本月得失点掉 */
async function skipMonth(p) {
  const before = await p.locator('#date-label').first().innerText();
  await p.click('#btn-next');
  for (const t0 = Date.now(); Date.now() - t0 < 120000;) {
    const vis = sel => p.locator(sel).first().isVisible().catch(() => false);
    if (await vis('[data-choice]')) await p.click('[data-choice="0"]', { timeout: 1000 }).catch(() => {});
    else if (await vis('#battle .shud')) await p.evaluate(() => window.NM_siegeSkip?.());
    else if (await vis('#news-skip')) await p.click('#news-skip').catch(() => {});
    else if (await vis('#summary-ok')) await p.click('#summary-ok').catch(() => {});
    else if (await vis('#fall')) await p.click('#fall').catch(() => {});
    else if (!(await p.evaluate(() => NM.resolving))) break;
    await p.waitForTimeout(150);
  }
  await p.waitForTimeout(300);
  return before !== await p.locator('#date-label').first().innerText();
}

/* 2026-12-04 独立审查问题 2：已有几个月进度的郑氏，开清军新局——取消后接着玩原局；保留后刷新，两局都能读回；覆盖则只换自动档 */
async function newGameCheck() {
  console.log('开新局保留旧局（2026-12-04 独立审查问题 2）');
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push('[新局页] ' + e.message));
  const t = sel => p.locator(sel).first().innerText().catch(() => '');
  const vis = sel => p.locator(sel).first().isVisible().catch(() => false);
  await p.goto(`http://127.0.0.1:${PORT}/`);
  await p.evaluate(() => { localStorage.clear(); localStorage.setItem('nanming:hint', '9'); localStorage.setItem('nanming:motion', 'reduced'); localStorage.setItem('nanming:news', 'major'); });
  await p.reload(); await p.waitForSelector('#btn-new', { state: 'visible' });
  await p.click('#btn-new'); await p.waitForTimeout(600);
  await p.click('#pick-zheng'); await p.click('#pick-go'); await p.waitForTimeout(500);
  check('R1204-2 没有旧档：开局一步直达，不弹旧局卡', !(await vis('#oldrun')) && await vis('#intro'));
  await p.click('#intro').catch(() => {}); await p.waitForTimeout(800);
  await p.evaluate(() => { NM.autoBattle = true; });
  let moved = 0;
  for (let k = 0; k < 3; k++) moved += await skipMonth(p) ? 1 : 0;
  const zdate = await t('#date-label');
  const zhengRaw = await p.evaluate(() => localStorage.getItem('nanming:slot:auto'));
  check('R1204-2 郑氏已玩三个月', moved === 3, zdate);
  await p.reload(); await p.waitForSelector('#btn-continue', { state: 'visible' });
  await p.click('#btn-new'); await p.waitForTimeout(600);
  await p.click('#pick-qing'); await p.click('#pick-go'); await p.waitForTimeout(400);
  const card = await t('#oldrun');
  check('R1204-2 已有自动档：开局前弹卡，写明旧档势力与日期', await vis('#oldrun') && card.includes('郑') && card.includes(zdate), card);
  check('R1204-2 三个选项：保留、覆盖、取消', await vis('#newgame-keep') && await vis('#newgame-over') && await vis('#newgame-cancel'));
  await p.click('#newgame-cancel'); await p.waitForTimeout(300);
  check('R1204-2 取消：仍在选势力页，没有开局', await vis('#pick') && !(await vis('#intro')));
  await p.click('#pick-back'); await p.waitForTimeout(500);
  await p.click('#btn-continue'); await p.waitForTimeout(900);
  check('R1204-2 取消后“继续”接着玩原来的郑氏', (await t('#date-label')) === zdate && await p.evaluate(() => NM.s.player === 'zheng'), await t('#date-label'));
  await p.evaluate(() => { NM.closeModal(); document.querySelector('#report')?.classList.add('hidden'); NM.showTitle(); }); await p.waitForTimeout(500);
  await p.click('#btn-new'); await p.waitForTimeout(600);
  await p.click('#pick-qing'); await p.click('#pick-go'); await p.waitForTimeout(400);
  await p.click('#newgame-keep'); await p.waitForTimeout(700);
  check('R1204-2 保留：新局开场', await vis('#intro'));
  await p.waitForTimeout(400);
  await p.reload(); await p.waitForSelector('#btn-continue', { state: 'visible' });
  check('R1204-2 保留后刷新：“继续”是清的新局', (await t('#btn-continue')).includes('清'), await t('#btn-continue'));
  await p.click('#btn-load'); await p.waitForTimeout(400);
  check('R1204-2 保留后刷新：存档 1 里是郑氏旧局', (await t('#modal')).includes('郑'), (await t('#modal')).slice(0, 200));
  await p.click('[data-load="1"]'); await p.waitForTimeout(900);
  check('R1204-2 读回旧局：郑氏，日期一致', (await t('#date-label')) === zdate && await p.evaluate(() => NM.s.player === 'zheng'), await t('#date-label'));
  await p.evaluate(() => { NM.closeModal(); document.querySelector('#report')?.classList.add('hidden'); NM.showTitle(); }); await p.waitForTimeout(500);
  await p.click('#btn-new'); await p.waitForTimeout(600);
  await p.click('#pick-shun'); await p.click('#pick-go'); await p.waitForTimeout(400);
  check('R1204-2 旧局卡写明会移入下一个空栏', (await t('#modal')).includes('存档 2'), (await t('#modal')).slice(0, 160));
  await p.click('#newgame-over'); await p.waitForTimeout(700);
  await p.reload(); await p.waitForSelector('#btn-continue', { state: 'visible' });
  check('R1204-2 覆盖：自动档换成新局，手动栏不动', (await t('#btn-continue')).includes('顺 · ') && await p.evaluate(() => !localStorage.getItem('nanming:slot:2') && !!localStorage.getItem('nanming:slot:1')), await t('#btn-continue'));
  await ctx.close();
  await storageFaultCheck(zhengRaw);
}

/** 第二轮独立审查问题 1、2：故障只注入测试上下文；每种路径都刷新后按实际存档读回 */
async function storageFaultCheck(zhengRaw) {
  console.log('第二轮审查：旧远端档、保留旧局写入故障与槽满腾槽');
  const url = `http://127.0.0.1:${PORT}/`;
  const seeded = async (slots = ['auto']) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push('[存档故障页] ' + e.message));
    await p.goto(url);
    await p.evaluate(({ raw, slots }) => {
      localStorage.clear();
      localStorage.setItem('nanming:hint', '9');
      localStorage.setItem('nanming:motion', 'reduced');
      for (const slot of slots) localStorage.setItem('nanming:slot:' + slot, raw);
    }, { raw: zhengRaw, slots });
    await p.reload();
    await p.waitForSelector('#btn-new', { state: 'visible' });
    await p.evaluate(() => NM.kv.flush?.());
    return { ctx, p };
  };
  const chooseQing = async p => {
    await p.click('#btn-new'); await p.waitForTimeout(350);
    await p.click('#pick-qing'); await p.click('#pick-go');
    await p.waitForSelector('#oldrun', { state: 'visible' });
  };
  const failManual = async (p, local, idb) => p.evaluate(({ local, idb }) => {
    window.__setItem = Storage.prototype.setItem;
    window.__put = IDBObjectStore.prototype.put;
    if (local) Storage.prototype.setItem = function (k, v) { if (k === 'nanming:slot:1') throw new DOMException('quota', 'QuotaExceededError'); return window.__setItem.call(this, k, v); };
    if (idb) IDBObjectStore.prototype.put = function (v, k) { if (k === 'slot:1') throw new DOMException('quota', 'QuotaExceededError'); return window.__put.call(this, v, k); };
  }, { local, idb });
  const restoreManual = p => p.evaluate(() => { Storage.prototype.setItem = window.__setItem; IDBObjectStore.prototype.put = window.__put; });

  // 启动时只有 IndexedDB 有旧自动档，local 无法补回；新自动档又双写失败，当前会话仍须读、导出旧档。
  {
    const { ctx, p } = await seeded();
    await p.addInitScript(() => {
      const set = Storage.prototype.setItem, put = IDBObjectStore.prototype.put;
      window.__restoreStorage = () => { Storage.prototype.setItem = set; IDBObjectStore.prototype.put = put; };
      if (localStorage.getItem('nanming:e2e-local-fail') === '1') Storage.prototype.setItem = function (k, v) { if (k !== 'nanming:__probe') throw new DOMException('quota', 'QuotaExceededError'); return set.call(this, k, v); };
      if (localStorage.getItem('nanming:e2e-idb-auto-fail') === '1') IDBObjectStore.prototype.put = function (v, k) { if (k === 'slot:auto') throw new DOMException('quota', 'QuotaExceededError'); return put.call(this, v, k); };
    });
    await p.evaluate(() => {
      localStorage.removeItem('nanming:slot:auto');
      localStorage.setItem('nanming:e2e-local-fail', '1');
      localStorage.setItem('nanming:e2e-idb-auto-fail', '1');
    });
    await p.reload(); await p.waitForSelector('#btn-continue', { state: 'visible' });
    check('R2-2 启动时 local 无档且写失败，仍从 IndexedDB 读到旧郑氏', (await p.locator('#btn-continue').innerText()).includes('郑'));
    const settled = await p.evaluate(async () => { NM.start(NM_presets.createGame('qing', 3), false); NM.autoSave(); return NM.kv.settle('slot:auto'); });
    check('R2-2 随后自动档两处都写失败，settle 为 false 且明确提示未保存', settled === false && (await p.locator('#save-fail').innerText()).includes('未能保存'));
    await p.evaluate(() => NM.showTitle()); await p.waitForTimeout(250);
    check('R2-2 失败后当前会话仍读到启动时的郑氏旧档，不变 null', (await p.locator('#btn-continue').innerText()).includes('郑'));
    const dl = p.waitForEvent('download', { timeout: 5000 });
    await p.evaluate(() => NM.exportAllSaves());
    const file = await dl, out = `${OUT}/r2-startup-old.json`;
    await file.saveAs(out);
    const bundle = JSON.parse(fs.readFileSync(out, 'utf8'));
    check('R2-2 失败后整包导出仍是启动时的旧远端原文', bundle.slots.auto === zhengRaw);
    await p.evaluate(() => { window.__restoreStorage(); localStorage.removeItem('nanming:e2e-local-fail'); localStorage.removeItem('nanming:e2e-idb-auto-fail'); });
    await p.reload(); await p.waitForSelector('#btn-continue', { state: 'visible' });
    check('R2-2 恢复存储后刷新仍读回旧郑氏', (await p.locator('#btn-continue').innerText()).includes('郑'));
    await ctx.close();
  }

  // local 失败、IndexedDB 成功：允许开新局；刷新后新自动档与旧手动档都在。
  {
    const { ctx, p } = await seeded();
    await chooseQing(p);
    await failManual(p, true, false);
    await p.click('#newgame-keep');
    await p.waitForSelector('#intro', { state: 'visible', timeout: 5000 });
    check('R2-1 local 失败、IndexedDB 成功：手动槽 settle 成功后才开新局', await p.evaluate(() => NM.s?.player === 'qing'));
    await restoreManual(p);
    await p.reload(); await p.waitForSelector('#btn-continue', { state: 'visible' });
    check('R2-1 仅远端留住旧局时，刷新后“继续”为清新局', (await p.locator('#btn-continue').innerText()).includes('清'));
    await p.click('#btn-load'); await p.waitForSelector('[data-load="1"]', { state: 'visible' });
    check('R2-1 刷新后从 IndexedDB 恢复的手动槽 1 仍是郑氏旧局', (await p.locator('[data-load="1"]').locator('..').innerText()).includes('郑'));
    await p.click('[data-load="1"]'); await p.waitForTimeout(400);
    check('R2-1 实际读取恢复槽，势力为郑氏', await p.evaluate(() => NM.s?.player === 'zheng'));
    await ctx.close();
  }

  // 两处失败：不得开局、不得覆盖 auto；刷新后仍旧只有郑氏自动档。
  {
    const { ctx, p } = await seeded();
    const auto = await p.evaluate(() => localStorage.getItem('nanming:slot:auto'));
    await chooseQing(p);
    await failManual(p, true, true);
    await p.click('#newgame-keep');
    await p.waitForSelector('#save-fail', { state: 'visible', timeout: 5000 });
    check('R2-1 两处失败：明确报错，仍在选势力且没有开新局', (await p.locator('#save-fail').innerText()).includes('存档 1未能保存') && await p.locator('#pick').isVisible() && !(await p.locator('#intro').isVisible().catch(() => false)));
    check('R2-1 两处失败：自动档原文未被新局覆盖', await p.evaluate(() => localStorage.getItem('nanming:slot:auto')) === auto);
    await restoreManual(p);
    await p.reload(); await p.waitForSelector('#btn-continue', { state: 'visible' });
    check('R2-1 两处失败后刷新仍只能继续郑氏旧局', (await p.locator('#btn-continue').innerText()).includes('郑'));
    await p.click('#btn-load'); await p.waitForTimeout(250);
    check('R2-1 两处失败后手动槽 1 仍为空，没有幻影档', await p.locator('[data-load="1"]').count() === 0);
    await ctx.close();
  }

  // 三个手动槽已满：从同一张卡进读档窗，取消与确认各走一次；只删槽 2，再保留旧局。
  {
    const { ctx, p } = await seeded(['auto', '1', '2', '3']);
    const before = await p.evaluate(() => Object.fromEntries(['auto', '1', '3'].map(k => [k, localStorage.getItem('nanming:slot:' + k)])));
    await chooseQing(p);
    check('R2-1 槽满：保留禁用，但有真实可用的整理存档入口', await p.locator('#newgame-keep').isDisabled() && await p.locator('#newgame-manage').isVisible());
    await p.click('#newgame-manage'); await p.waitForSelector('[data-delete="2"]', { state: 'visible' });
    check('R2-1 读档窗只给手动槽删除入口，不给自动档', await p.locator('[data-delete]').count() === 3 && await p.locator('[data-delete="auto"]').count() === 0);
    await p.click('[data-delete="2"]'); await p.waitForSelector('#delete-slot-ok', { state: 'visible' });
    await p.click('#delete-slot-cancel'); await p.waitForSelector('[data-delete="2"]', { state: 'visible' });
    check('R2-1 删除可取消，槽 2 仍在', await p.locator('[data-load="2"]').count() === 1);
    const raw2 = await p.evaluate(() => NM.kv.get('slot:2'));
    await p.evaluate(() => {
      window.__delete = IDBObjectStore.prototype.delete;
      IDBObjectStore.prototype.delete = function (k) { if (k === 'slot:2') throw new DOMException('quota', 'QuotaExceededError'); return window.__delete.call(this, k); };
    });
    await p.click('[data-delete="2"]'); await p.click('#delete-slot-ok');
    await p.waitForFunction(() => document.querySelector('#toast')?.textContent?.includes('删除存档 2 失败'));
    check('R2-1 IndexedDB 删除失败：当前会话回退旧档，不宣称已清空', await p.evaluate(raw => NM.kv.get('slot:2') === raw, raw2) && !(await p.locator('#toast').innerText()).includes('已清空'));
    check('R2-1 IndexedDB 删除失败：local 虽空，可读旧档仍在', await p.evaluate(() => !localStorage.getItem('nanming:slot:2')) && await p.locator('[data-load="2"]').count() === 1);
    await p.evaluate(() => { IDBObjectStore.prototype.delete = window.__delete; });
    await p.reload(); await p.waitForSelector('#btn-continue', { state: 'visible' });
    await p.click('#btn-load'); await p.waitForSelector('[data-load="2"]', { state: 'visible' });
    check('R2-1 删除失败后刷新，IndexedDB 旧档正常恢复且未误报成功', (await p.locator('[data-load="2"]').locator('..').innerText()).includes('郑'));
    await p.locator('#modal .df button', { hasText: '关闭' }).click();
    await chooseQing(p); await p.click('#newgame-manage'); await p.waitForSelector('[data-delete="2"]', { state: 'visible' });
    await p.click('[data-delete="2"]'); await p.click('#delete-slot-ok');
    await p.waitForTimeout(200); await p.evaluate(() => NM.kv.flush?.());
    const after = await p.evaluate(() => ({ gone: !NM.kv.get('slot:2'), others: Object.fromEntries(['auto', '1', '3'].map(k => [k, localStorage.getItem('nanming:slot:' + k)])) }));
    check('R2-1 确认后只删除槽 2，自动档与其他槽原文不动', after.gone && ['auto', '1', '3'].every(k => after.others[k] === before[k]));
    await p.locator('#modal .df button', { hasText: '关闭' }).click();
    await p.click('#pick-go'); await p.waitForSelector('#newgame-keep', { state: 'visible' });
    check('R2-1 腾槽后旧局卡改用空出的存档 2', (await p.locator('#modal').innerText()).includes('存档 2'));
    await p.click('#newgame-keep'); await p.waitForSelector('#intro', { state: 'visible', timeout: 5000 });
    await p.reload(); await p.waitForSelector('#btn-continue', { state: 'visible' });
    check('R2-1 槽满路径完成后刷新，新局为清', (await p.locator('#btn-continue').innerText()).includes('清'));
    await p.click('#btn-load'); await p.waitForSelector('[data-load="2"]', { state: 'visible' });
    check('R2-1 槽满路径完成后刷新，槽 2 保住郑氏，槽 1、3 仍可读', (await p.locator('[data-load="2"]').locator('..').innerText()).includes('郑') && await p.locator('[data-load="1"]').count() === 1 && await p.locator('[data-load="3"]').count() === 1);
    await ctx.close();
  }
}

async function offlineCheck() {
  console.log('离线（Service Worker）');
  const auto = await page.evaluate(() => localStorage.getItem('nanming:slot:auto'));
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  watchGoogle(p);
  p.on('pageerror', e => errors.push('[离线页] ' + e.message));
  await p.goto(`http://127.0.0.1:${PORT}/`);
  const sw = await p.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(r => !!r.active), new Promise(r => setTimeout(() => r(false), 15000))]));
  check('C3-4 构建产物注册了 Service Worker', sw);
  await p.evaluate(a => { localStorage.setItem('nanming:slot:auto', a); }, auto);
  await p.reload();
  await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10000 }).catch(() => {});
  check('C3-4 刷新后页面由 Service Worker 接管', await p.evaluate(() => !!navigator.serviceWorker.controller));
  // Playwright 的 WebKit 在离线模拟下导航直接报内部错误、不经 Service Worker，改为停掉本地服务器来模拟“断网”
  if (pw.browserName === 'webkit') { server.closeAllConnections?.(); await new Promise(r => server.close(r)); serverDown = true; }
  else await ctx.setOffline(true);
  await p.reload();
  await p.waitForTimeout(1500);
  check('C-V5 断网刷新，标题页仍能打开', await p.locator('#btn-new').first().isVisible().catch(() => false));
  check('C-V5 断网时自带字体仍可用', await p.evaluate(() => document.fonts.check('16px "Noto Serif SC"', '南明')));
  const cont = p.locator('#btn-continue').first();
  if (auto && await cont.isVisible().catch(() => false)) {
    await cont.click(); await p.waitForTimeout(1500);
    check('C-V5 断网时读档进入地图', /年/.test(await p.locator('#date-label').first().innerText().catch(() => '')));
  } else check('C-V5 断网时标题页有“继续”可读档', false, auto ? '无继续按钮' : '主流程没有留下自动存档');
  await ctx.close();
}

if (!process.env.NM_E2E_SAVE_ONLY) try {
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.evaluate(() => { try { localStorage.clear(); } catch { /* */ } });
  await page.reload();
  await page.waitForSelector('#btn-new', { timeout: 20000 });   // 资源在第一屏等完才出标题页
  console.log('标题与开局');
  check('玩家打开的标题页没有样稿入口，只署名', !(await visible('#btn-sample')) && (await text('#title .credit')).trim() === '一尾小石斑 作', await text('#title .credit'));
  await page.goto(`http://127.0.0.1:${PORT}/?sample`);
  await page.waitForSelector('#btn-new', { timeout: 20000 });
  check('标题页出现，只有一个“开始”大按钮', await visible('#btn-new'));
  check('标题页没有原生下拉框与数字框', (await page.locator('select, input[type=number]').count()) === 0);
  console.log('标题页：加载进度、新版本、导入存档（C3-3、C3-4、C2-6）');
  check('C3-3 首屏 HTML 自带深色底与标题，不白屏', await page.evaluate(async () => { const t = await (await fetch('./')).text(); return /id="boot"/.test(t) && /background:\s*#0f0c09/.test(t); }));
  await page.waitForFunction(() => !document.querySelector('#load-bar') || document.querySelector('#load-bar').dataset.done, null, { timeout: 15000 }).catch(() => {});
  check('C3-3 加载进度走完后收起', await page.evaluate(() => !document.querySelector('#load-bar:not(.done)')));
  await page.evaluate(() => { window.NM_SW = { waiting: {}, apply() { window.__applied = true; } }; window.dispatchEvent(new Event('nm:sw-update')); });
  await wait(100);
  check('C3-4 有新版本时标题页提示“刷新即可”', await visible('#update-apply'));
  await page.click('#update-apply');
  check('C3-4 点“刷新即可”换上新版', await page.evaluate(() => window.__applied === true));
  await page.evaluate(() => { delete window.NM_SW; document.querySelector('#update-ready')?.remove(); });
  check('C2-6 新站标题页有“导入存档”', await visible('#btn-import'));
  check('网页全屏：标题页有全屏钮（支持的浏览器才露）', await page.evaluate(() => !!document.querySelector('#btn-full-t') === (document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === 'function')));
  check('C2-6 未设迁站网址时不显示迁站公告', !(await visible('#moved')));
  // 首次入幕：按剧情和操作分幕，手动翻页，最后进入选势力。
  console.log('首次入幕');
  check('方案 5.1 等待时有一则短内容，首条与内联启动画面同一条', await page.evaluate(async () => {
    const t = await (await fetch('./')).text();
    return /id="boot-note" data-note="n-jiashen"/.test(t) && /甲申之变/.test(t);
  }));
  await page.click('#btn-new');
  await page.waitForSelector('#prologue');
  check('首次开始先入幕 1 / 6，有跳过', (await text('#prologue .pl-page')).includes('1 / 6') && (await visible('#pl-skip')));
  check('入幕是居中的弹窗，桌面宽度不超过 880px', await page.evaluate(() => {
    const panel = document.querySelector('#prologue [role="dialog"]').getBoundingClientRect();
    return panel.width <= 880 && panel.height <= 454 && Math.abs(panel.left + panel.width / 2 - innerWidth / 2) < 1
      && Math.abs(panel.top + panel.height / 2 - innerHeight / 2) < 1;
  }));
  check('首幕以水墨场景交代甲申之变', (await text('#pl-title')).includes('甲申之变') && await visible('#prologue .pl-ink img'));
  await wait(2600);
  check('方案 6.1 不自动翻页', (await text('#prologue .pl-page')).includes('1 / 6'));
  check('入幕时背后标题页不可交互', await page.evaluate(() => document.querySelector('#title').hasAttribute('inert')));
  await page.keyboard.press('ArrowRight');
  check('第二幕：在舆图上认识五方', (await text('#pl-title')).includes('天下分立') && (await page.locator('.pl-factions li').count()) === 5 && await page.evaluate(() => NM.map.view.overview && getComputedStyle(document.querySelector('#mapctl')).visibility === 'hidden'));
  await page.click('#pl-back');
  check('上一幕返回甲申之变，并把焦点交还继续按钮', (await text('#pl-title')).includes('甲申之变') && await page.evaluate(() => document.activeElement.id === 'pl-next'));
  for (let k = 0; k < 2; k++) await page.click('#pl-next');
  check('第三幕：发展城池，先看开局可用的内政方针', (await text('#pl-title')).includes('发展城池') && (await text('.pl-cue')).includes('方针'));
  await page.click('#pl-next');
  check('第四幕：按顺序讲清回合操作和鼠标缩放', (await text('.pl-loop')).includes('读军情') && (await text('#pl-content')).includes('结束本月') && (await text('.pl-input')).includes('滚轮'));
  await page.click('#pl-next');
  check('第五幕：攻城略地，说明出征入口', (await text('#pl-title')).includes('攻城略地') && (await text('.pl-cue')).includes('军旗 → 出征'));
  await page.click('#pl-next'); await wait(350);
  check('第六幕：统一天下，说明条件和进度入口，末钮写「选择势力」', (await text('#pl-title')).includes('统一天下') && (await text('#pl-content')).includes('覆亡或归附') && (await text('.pl-cue')).includes('外交') && (await text('#pl-next')).includes('选择势力'));
  await page.screenshot({ path: `${OUT}/00-prologue.png` });
  await page.click('#pl-next'); await wait(500);
  check('看完进入择一方，序章收起', (await visible('#pick')) && !(await visible('#prologue')));
  check('方案 4.3 看完记为已看过', await page.evaluate(() => JSON.parse(localStorage.getItem('nanming:onboard') || '{}').prologue === 'seen'));
  // 2026-12-04 独立审查问题 3：焦点落在第一张卡，背后的标题页不可交互；Tab、Shift+Tab 不出本页；“返回”后焦点回到“开始”；Enter 走完开局
  const act = () => page.evaluate(() => { const a = document.activeElement; return { id: a?.id ?? '', inPick: !!a?.closest('#pick'), titleInert: document.querySelector('#title')?.hasAttribute('inert') }; });
  const a0 = await act();
  check('R1204-3 进入选势力：焦点在第一张卡，标题页设为 inert', a0.id === 'pick-hongguang' && a0.titleInert, JSON.stringify(a0));
  const trail = [];
  for (let k = 0; k < 8; k++) { await page.keyboard.press('Tab'); trail.push(await act()); }
  for (let k = 0; k < 3; k++) { await page.keyboard.press('Shift+Tab'); trail.push(await act()); }
  check('R1204-3 Tab、Shift+Tab 只在选势力页内轮转，不落到背后的读档按钮', trail.every(a => a.inPick), trail.map(a => a.id).join(','));
  check('R1204-3 按 Tab 打不开背后的存档', !(await visible('#modal .slot')));
  for (let k = 0; k < 10 && (await act()).id !== 'pick-back'; k++) await page.keyboard.press('Tab');
  await page.keyboard.press('Enter'); await wait(600);
  check('R1204-3 返回标题页，焦点回到“开始”，标题页恢复可交互', await page.evaluate(() => document.activeElement?.id === 'btn-new' && !document.querySelector('#title').hasAttribute('inert')), (await act()).id);
  await page.keyboard.press('Enter'); await wait(700);
  check('择一方：五家可选', (await page.locator('#pick .pcard').count()) === 5);
  check('未选势力前不能开局', await page.locator('#pick-go').isDisabled());
  check('R1204-3 再进选势力，焦点仍在第一张卡', (await act()).id === 'pick-hongguang');
  await page.keyboard.press('Enter');
  check('选中后可开局', await page.locator('#pick-go').isEnabled());
  await page.evaluate(() => { window.NM_IOS = true; });   // 当作 iPhone 上的浏览器（C2-4）
  for (let k = 0; k < 10 && (await act()).id !== 'pick-go'; k++) await page.keyboard.press('Tab');
  check('R1204-3 Tab 走到“以弘光开局”', (await act()).id === 'pick-go');
  await page.keyboard.press('Enter');
  await wait(900);
  check('C2-4 iOS 浏览器首次进入地图提示“添加到主屏幕”', await visible('#remind-a2hs'));
  await page.evaluate(() => { document.querySelector('#remind-a2hs-ok')?.click(); delete window.NM_IOS; });
  check('开局过场出现', await visible('#intro'));
  await page.screenshot({ path: `${OUT}/01-intro.png` });
  // 方案 7.2：不再 5.2 秒自动结束，给明确的「进入地图」，Enter／Space 也能继续
  check('方案 7.2 过场有「进入地图」按钮', await visible('#intro-go'));
  await wait(5600);
  check('方案 7.2 过场不自动结束，阅读速度由玩家定', await visible('#intro'));
  await page.keyboard.press('Enter');
  await wait(800);
  check('Enter 继续：过场收起', !(await visible('#intro')));
  check('进入地图，顶栏显示崇祯十七年五月', (await text('#date-label')).includes('崇祯十七年五月'), await text('#date-label'));
  check('开局八步出现（方案 8.1 闭环 + 2026-12-06 补军队与顶栏入口）', (await text('#hint')).includes('开局八步') && (await page.locator('#hint .q-step').count()) === 8, await text('#hint'));
  await wait(1500);
  const au = await page.evaluate(() => NM_audio());
  check('声音已启动，地图配乐在排', au.running && au.scene === 'map' && au.scheduled > 0, JSON.stringify(au));
  // iOS／iPadOS 把 WebAudio 挂在铃声通道，受静音键控制；首次手势里播一段静音 audio 切到媒体通道（2026-12-05 真机反馈）
  check('首次手势后已切到媒体通道（iOS 静音键不再掐断声音）', await page.evaluate(() => NM_audio().media === true));
  // 直接用页面里暴露的投影：点南京
  const nj = await page.evaluate(() => { const m = NM.map; const r = m.canvas.getBoundingClientRect(); const p = window.NM_nodePt('nanjing'); return (q => [r.left + q[0], r.top + q[1]])(m.toScreen(p[0], p[1])); });
  await page.mouse.click(nj[0], nj[1]);
  await wait(300);
  check('点南京打开城池详情', (await text('#city-name')).includes('南京'), await text('#city-name'));
  check('详情写明实控者与所奉政权', (await text('#city-controller')).includes('弘光朝廷') && (await text('#city-polity')).includes('明'));

  check('农商文刻度带提示：写明现效与下一阶', /田粮/.test(await page.getAttribute('#city-dev-agri', 'data-tip') ?? '') && /商贾辐辏/.test(await page.getAttribute('#city-dev-commerce', 'data-tip') ?? ''));
  check('人口提示写明赋税的算法', /赋税 ≈ 人口/.test(await page.getAttribute('#city-pop', 'data-tip') ?? ''));
  console.log('下达命令');
  await page.click('#act-policy');
  check('方针弹窗有幕僚建议，卡上写一年之效', (await text('#policy-advice')).includes('幕僚建议') && (await text('[data-card="commerce"]')).includes('一年后'));
  check('方针以卡牌呈现（七张，带插画）', (await page.locator('#modal .gcard').count()) === 7 && (await page.locator('#modal .gcard img').count()) === 7);
  await page.click('[data-card="agri"]');
  await wait(800);
  check('改方针加入本月命令', (await text('#orders')).includes('劝农'));
  check('下令后开局八步进到第三步', (await page.locator('#hint .q-step.done').count()) >= 2, await text('#hint'));
  await page.click('#act-recruit');
  await page.click('#recruit-ok');
  await wait(200);
  check('募兵加入本月命令', (await text('#orders')).includes('募兵'));
  // 撤销连带：先劝捐、再靠劝捐之银募兵，撤去劝捐时连带列出募兵
  {
    const dep = await page.evaluate(() => { const s = NM.s; const c = s.cities.suzhou; const keep = NM.orders.slice(); const silver = c.silver;
      c.silver = 500; NM.orders = [{ id: 'xl', kind: 'loan', node: 'suzhou' }, { id: 'xr', kind: 'recruit', node: 'suzhou', troops: 300 }]; NM.renderOrders();
      return { keep, silver }; });
    await page.evaluate(() => NM.removeOrder('xl'));
    await wait(250);
    check('撤去一道时，靠它才成立的命令列出并一并撤销', (await text('#undo-deps')).includes('一并撤销') && (await text('#modal')).includes('募兵'));
    await page.click('#undo-ok');
    await wait(200);
    check('确认后两道一起撤去', (await page.evaluate(() => NM.orders.filter(o => o.id === 'xl' || o.id === 'xr').length)) === 0);
    await page.evaluate(d => { NM.s.cities.suzhou.silver = d.silver; NM.orders = d.keep; NM.renderOrders(); NM.renderTop(); }, dep);
  }
  // 外交：顶栏“外交”→ 诸家头像卡 → 一家的对策卡（结盟、借道、互市、离间、赠礼……）
  await page.click('#btn-diplomacy');
  await wait(400);
  check('外交：诸家以头像卡呈现', (await page.locator('#modal .gcard.pc').count()) >= 3);
  await page.click('#modal [data-card="shun"]');
  await wait(900);
  check('一家的对策卡：结盟、借道、互市、离间、赠礼', (await page.locator('#modal [data-card="passage"]').count()) === 1 && (await page.locator('#modal [data-card="trade"]').count()) === 1 && (await page.locator('#modal [data-card="discord"]').count()) === 1 && (await page.locator('#modal [data-card="gift"]').count()) === 1);
  await page.keyboard.press('Escape');
  await wait(150);
  // 撤离：退往何城、带走留下各几何
  await page.evaluate(() => NM.formEvacuate('yangzhou'));
  await wait(300);
  check('撤离弹窗写明退往何城、带走与留下', await visible('#evac-dests') && (await text('#evac-take')).includes('兵') && (await text('#evac-left')).length > 0);
  await page.click('#evac-scorch');
  await wait(300);
  check('选焦土后写明焚毁', (await text('#evac-left')).includes('焚毁'));
  await page.keyboard.press('Escape');
  await wait(150);
  // 敌城：取此城可得
  await page.evaluate(() => { const s = NM.s; const foe = Object.values(s.cities).find(c => c.controller === 'shun'); NM.selectNode(foe.id); });
  await wait(250);
  check('敌城面板写明取此城可得（户口、赋税、田粮）', (await text('#city-prize')).includes('户口') && (await text('#city-prize')).includes('赋税'));
  await page.evaluate(() => NM.selectNode('nanjing'));
  await wait(150);
  // 在途：远程调拨、出使、行军列表
  await page.evaluate(() => { const s = NM.s; (s.convoys ??= []).push({ id: 'cv1', faction: s.player, from: 'nanjing', to: 'wuchang', grain: 9000, silver: 0, sent: s.turn, arrive: s.turn + 2, days: 70, path: [] }); NM.renderTop(); });
  await page.click('#btn-transit');
  await wait(250);
  check('在途表列出远程调拨，写明约到之期与进度', (await text('#transit-list')).includes('南京 → 武昌') && (await text('#transit-list')).includes('到') && (await page.locator('#transit-list .transit-bar').count()) >= 1);
  await page.keyboard.press('Escape');
  await page.evaluate(() => { const s = NM.s; s.convoys = s.convoys.filter(v => v.id !== 'cv1'); NM.renderTop(); });
  await wait(150);
  // 裁兵：弹窗写明遣散银与每月所省（只看不下，免占政令）
  await page.click('#act-disband');
  await wait(200);
  check('裁兵弹窗写明遣散银与每月省粮省饷', /遣散银/.test(await text('#modal')) && /每月省粮/.test(await text('#modal')) && /每月省饷/.test(await text('#modal')), await text('#modal'));
  await page.locator('#modal button', { hasText: '取消' }).click();
  await wait(200);
  // 调拨：游戏化下拉框，不用浏览器原生控件
  await page.click('#act-transfer');
  await wait(300);
  check('调拨弹窗没有原生下拉框与数字框', (await page.locator('#modal select, #modal input[type=number]').count()) === 0);
  await page.click('#tr-to .gsel-btn');
  await wait(200);
  check('下拉浮层展开且有选项', (await page.locator('.gsel-list .gsel-opt').count()) > 3);
  await page.locator('.gsel-list .gsel-opt[data-value="zhenjiang"]').click();
  await wait(150);
  check('选中镇江', (await text('#tr-to')).includes('镇江'));
  check('调拨写明路程、何时运到与途耗', /路程 \d+ 日，本月送到/.test(await text('#tr-status')) && /途耗/.test(await text('#tr-status')), await text('#tr-status'));
  await page.click('#tr-ok');
  await wait(200);
  check('调拨加入本月命令', (await text('#orders')).includes('镇江'), await text('#orders'));
  // 选中督师标营并下行军令
  await wait(300);
  const sxy = await armyXY('a_shi');
  check('地图上能找到督师标营的军旗', !!sxy);
  if (sxy) {
    await page.mouse.click(sxy[0], sxy[1]);
    await wait(250);
    check('点军旗打开军队详情', (await text('#army-name')).includes('督师标营'));
    // 环形菜单按画布内坐标摆放：地图从顶栏下沿开始后，菜单要跟着下移（2026-12-05）
    const ringAt = await page.evaluate(() => { const r = document.querySelector('#ring').getBoundingClientRect(); return [r.left, r.top]; });
    check('环形菜单对准军旗（不偏移一个顶栏高度）', Math.hypot(ringAt[0] - sxy[0], ringAt[1] - sxy[1]) < 3, JSON.stringify([ringAt, sxy]));
    check('驻在粮台的军队不写粮道一行', !(await visible('#army-supplyline')));
    check('军队面板主将头像在右上角', await page.evaluate(() => { const g = document.querySelector('#panel .banner #army-cmd img'); const b = document.querySelector('#panel .banner'); if (!g || !b) return false; const r = g.getBoundingClientRect(), q = b.getBoundingClientRect(); return r.left > q.left + q.width / 2 && r.top < q.top + 40; }), await text('#army-cmd'));
    await page.click('#act-move');
    const t = await page.evaluate(() => { const m = NM.map; const r = m.canvas.getBoundingClientRect(); const p = window.NM_nodePt('taiping'); return (q => [r.left + q[0], r.top + q[1]])(m.toScreen(p[0], p[1])); });
    await page.mouse.move(t[0], t[1]);
    await wait(100);
    await page.mouse.click(t[0], t[1]);
    await wait(250);
    check('点选目标后加入行军令', (await text('#orders')).includes('开赴太平'), await text('#orders'));
    // 改换粮台：点“粮台”再点镇江
    await page.evaluate(() => NM.selectArmy('a_shi'));
    await wait(200);
    check('己方军队有“粮台”按钮', await visible('#act-supply'));
    await page.click('#act-supply');
    const zj = await page.evaluate(() => { const m = NM.map; const r = m.canvas.getBoundingClientRect(); const p = window.NM_nodePt('zhenjiang'); return (q => [r.left + q[0], r.top + q[1]])(m.toScreen(p[0], p[1])); });
    await page.mouse.move(zj[0], zj[1]);
    await wait(100);
    await page.mouse.click(zj[0], zj[1]);
    await wait(250);
    check('改换粮台加入本月命令（不占政令）', (await text('#orders')).includes('镇江为粮台'), await text('#orders'));
  }
  // 军略：行军快慢、粮秣、营垒，不占政令
  await page.evaluate(() => NM.selectArmy('a_shi'));
  await wait(200);
  check('本方军队面板有军略（行军、粮秣、营垒）', await visible('#army-conduct') && await visible('#conduct-pace-forced') && await visible('#conduct-forage-plunder') && await visible('#conduct-camp-true'));
  check('军略有战法与降卒', await visible('#conduct-tactic-night') && await visible('#conduct-captives-absorb'));
  const used0 = await page.evaluate(() => NM.orders.length);
  await page.click('#conduct-pace-forced');
  await wait(200);
  check('选急行加入本月命令', (await text('#orders')).includes('急行'));
  await page.click('#conduct-pace-null');
  await wait(200);
  check('改回常行即撤去该令', (await page.evaluate(() => NM.orders.length)) === used0);
  // 俘虏：点“处置”弹出四种处置卡（后果、成算、依据），选定后卡上显示已定、月末见分晓
  {
    const pid = await page.evaluate(() => { const s = NM.s; const c = Object.values(s.chars).find(x => x.faction === 'shun' && x.status === 'active' && s.factions.shun.leader !== x.id); c.status = 'captured'; c.captor = s.player; c.capturedAt = s.turn; NM.openChars('prisoners'); return c.id; });
    await wait(300);
    await page.click('#pr-open-' + pid);
    await wait(300);
    check('俘虏处置弹出四张卡，写明成算与依据', (await page.locator('#modal .gcard').count()) === 4 && (await text('#modal')).includes('成算') && (await text('#modal')).includes('降意'));
    await page.click('[data-card="recruit"]');
    await wait(400);
    check('选定劝降后，俘虏卡显示已定、月末见分晓', (await text('#pr-q-' + pid)).includes('月末见分晓'));
    await page.evaluate(pid => { NM.orders = NM.orders.filter(o => o.kind !== 'prisoner'); const c = NM.s.chars[pid]; c.status = 'active'; delete c.captor; NM.closeModal(); NM.renderOrders(); NM.renderTop(); }, pid);
    await wait(150);
  }
  // 号令黄得功
  await page.evaluate(() => NM.selectArmy('a_huang'));
  await wait(200);
  check('下属军镇显示号令按钮', await visible('#act-command-move'));
  await page.click('#act-command-move');
  const cz = await page.evaluate(() => { const m = NM.map; const r = m.canvas.getBoundingClientRect(); const p = window.NM_nodePt('hezhou'); return (q => [r.left + q[0], r.top + q[1]])(m.toScreen(p[0], p[1])); });
  await page.mouse.click(cz[0], cz[1]);
  await wait(250);
  check('号令弹窗显示服从估计与原因', (await text('#cmd-est')).includes('服从度'));
  await page.click('#cmd-ok');
  await wait(200);
  check('号令加入本月命令', (await text('#orders')).includes('号令黄得功部'));

  console.log('推进月份');
  const probe = { goHit: true };
  const m1 = await nextMonth(false, probe);
  check('R1204-4a 首月总结“要事”写出你的命令带来了什么（图标、大字、城名）', /你的命令/.test(m1.summary?.hit ?? '') && !!m1.summary?.hitNode, JSON.stringify(m1.summary?.hit));
  check('R1204-4a 点命令结果：新的一月飞到那座城并打开', await page.evaluate(n => NM.map.view.selected === n && !document.querySelector('#panel').classList.contains('hidden'), m1.summary?.hitNode), `${m1.summary?.hitNode} / ${await page.evaluate(() => NM.map.view.selected)}`);
  check('方案 8.1 首令—结果闭环：读到后果才记完成', await page.evaluate(() => { const t = JSON.parse(localStorage.getItem('nanming:onboard') || '{}').tut; return NM.hintStep === 4 && t?.step === 4 && t?.loop === true; }), await page.evaluate(() => localStorage.getItem('nanming:onboard')));
  console.log('    要事：' + JSON.stringify({ hit: m1.summary?.hit, next: m1.summary?.next }));
  await page.evaluate(() => NM.closePanel());
  check('第一个月结算后日期前进', m1.after !== m1.before, `${m1.before} → ${m1.after}`);
  check('H6 本月得失里写明一统进度（几城 / 共几城、尚有对手几家）', !!m1.summary?.unity && /一统天下/.test(m1.summary.unity) && /\d+\s*\/\s*\d+/.test(m1.summary.unity), m1.summary?.unity);
  check('结算之后弹出“本月得失”游戏卡：钱粮兵民四张，来由为小图示（悬停见名）', m1.summary && m1.summary.tiles === 4 && /府库/.test(m1.summary.text) && /赋税田粮|粮饷/.test(m1.summary.tips), JSON.stringify(m1.summary)?.slice(0, 200));
  check('第一个月有史事抉择（高杰争扬州）', m1.choices >= 1);
  check('强制决断：按 Esc 不关闭', probe.esc === true, JSON.stringify(probe));
  check('强制决断：Tab 焦点留在弹窗内', probe.focusIn === true, JSON.stringify(probe));
  check('强制决断：点背景不关闭', probe.bg === true, JSON.stringify(probe));
  check('本月战报逐条播放过', m1.newsSeen, JSON.stringify(m1));
  check('史事抉择顶部有会动的小场景', probe.scene === true, JSON.stringify(probe));
  await page.evaluate(() => NM.formEnvoy('shun')); await wait(400);
  const envScene = await page.evaluate(() => document.querySelector('#modal .dialog > .scene')?.getAttribute('data-scene'));
  await page.keyboard.press('Escape'); await wait(200);
  check('遣使弹窗顶部是两人对坐议事', envScene === 'parley', String(envScene));
  check('战报插画按类别带动作', /^(alarm|clash|stamp|drift|hammer|portrait|radiance|search|scene-[a-z]+)$/.test(m1.newsArtMotion), m1.newsArtMotion);
  // 地图图层：右下角切换，L 键轮换
  await page.click('[data-lens="war"]'); await wait(200);
  const lw = await page.evaluate(() => NM.map.view.lens);
  await page.keyboard.press('l'); await wait(200);
  const le = await page.evaluate(() => NM.map.view.lens);
  const legend = await page.locator('#lens .lens-lg .lg-i').count();
  await page.keyboard.press('l'); await wait(200);
  // 招贤：城池政令台有“招贤”，下令后本月多出一位地方人物
  {
    const n0 = await page.evaluate(() => Object.keys(NM.s.chars).length);
    await page.evaluate(() => { const c = Object.values(NM.s.cities).find(x => x.controller === NM.s.player && x.silver >= 4000 && !NM.s.sieges[x.id]); NM.selectNode(c.id); });
    await wait(400);
    const hasSeek = await visible('#act-seek');
    if (hasSeek) { await page.click('#act-seek'); await wait(300); await page.click('#seek-ok').catch(() => {}); await wait(200); }
    const queued = await page.evaluate(() => NM.orders.some(o => o.kind === 'seek'));
    check('城池政令台可以招贤，下令后排入本月命令', hasSeek && queued, `${hasSeek} ${queued} ${n0}`);
    await page.evaluate(() => NM.closePanel());
  }
  // 图层在顶栏，打开城池面板后按钮仍可点、图例不压右侧面板
  await page.evaluate(() => NM.selectNode(NM.s.factions[NM.s.player].capital)); await wait(400);
  await page.click('[data-lens="war"]', { timeout: 3000 }).catch(() => {}); await wait(250);
  const lensProbe = await page.evaluate(() => { const lg = document.querySelector('#lens .lens-lg')?.getBoundingClientRect(), pn = document.querySelector('#panel')?.getBoundingClientRect(); return { lens: NM.map.view.lens, overlap: !!(lg && pn && pn.width && lg.right > pn.left && lg.bottom > pn.top) }; });
  check('图层按钮在顶栏：开着城池面板也点得到，图例不压面板', lensProbe.lens === 'war' && !lensProbe.overlap, JSON.stringify(lensProbe));
  await page.click('[data-lens="faction"]').catch(() => {}); await page.keyboard.press('Escape'); await wait(200);
  check('地图图层：点敌我、按 L 换到钱粮并附图例、再按回到势力', lw === 'war' && le === 'econ' && legend >= 4 && (await page.evaluate(() => NM.map.view.lens)) === 'faction', `${lw} ${le} ${legend}`);
  check('每条战报都有配声', !!probe.cardSound, JSON.stringify(probe));
  check('月末军队沿路行进有动画', m1.marched > 0, JSON.stringify(m1));
  await wait(300);
  // 首月点了“要事”飞到城：按设计不再自动打开军情（回车打开军情另在第二个月单测）
  if (!(await visible('#report-entries'))) await page.click('#btn-report');
  await wait(300);
  check('军情面板有内容', await visible('#report-entries .entry'));
  check('军情面板顶部有本月头条小画', await page.evaluate(() => { const c = document.querySelector('#report .rhead canvas'); return !!c && c.width > 200; }));
  await page.locator('#report-entries .entry .hl').first().click(); await wait(400);
  check('展开一条军情，详情上方配会动的小画', await visible('#report-entries .rmore-scene canvas'));
  await page.locator('#report-entries .entry .hl').first().click(); await wait(200);
  const reportText = await text('#report-entries');
  check('军情包含号令下属的结果', reportText.includes('号令黄得功部 →'), reportText.slice(0, 200));
  check('月报包含史事', reportText.includes('史可法督师江北'));
  await page.locator('#report-entries .locate').first().click();
  await wait(250);
  check('点“定位”打开对应城池', await visible('#city-name'));
  check('城池面板有主官或守将头像', await visible('#city-gov img'), await text('#city-gov'));
  await page.evaluate(() => NM.openChar('shikefa')); await wait(500);
  const pScene = await page.evaluate(() => document.querySelector('#modal .pdlg > .scene')?.getAttribute('data-scene'));
  check('人物档案顶部小画写此人此刻所为（史可法统兵：行军）', pScene === 'march', String(pScene));
  await page.keyboard.press('Escape'); await wait(200);
  check('顶栏显示本月政令余数', /\d+\s*\/\d+ 令/.test(await text('#pill-orders')), await text('#pill-orders'));
  // 试玩反馈：政令用尽时提示被弹窗盖住 → 政令台要占政令的按钮标“令尽”，点了不开选择窗，警示在最上层
  {
    const saved = await page.evaluate(() => JSON.stringify(NM.orders));
    await page.evaluate(() => { const s = NM.s; const cities = Object.values(s.cities).filter(c => c.controller === s.player); const bud = NM_budget(); NM.orders = []; for (let i = 0; i < bud; i++) NM.orders.push({ id: 'b' + i, kind: 'policy', node: cities[i % cities.length].id, policy: 'agri' }); NM.selectNode('suzhou'); NM.renderAll(); });
    await wait(300);
    const spentBtn = await page.evaluate(() => { const b = [...document.querySelectorAll('#cmddock .dk-btn')].find(x => x.classList.contains('spent')); return b?.id ?? ''; });
    if (spentBtn) await page.click('#' + spentBtn);
    await wait(300);
    const modalOpen = await visible('#modal .dialog');
    const z = await page.evaluate(() => { const t = document.querySelector('#toast div.alert'); return t ? +getComputedStyle(document.getElementById('toast')).zIndex : 0; });
    check('政令用尽：按钮标令尽、点了不开选择窗、警示压在弹窗之上', !!spentBtn && !modalOpen && z > 70, `${spentBtn} ${modalOpen} z=${z}`);
    await page.evaluate(s => { NM.orders = JSON.parse(s); NM.renderAll(); }, saved);
  }
  // 钱粮：粜籴、劝饷
  await page.evaluate(() => NM.selectNode('nanjing'));
  await wait(300);
  check('城池面板显示粮价，市面写在提示里', (await text('#city-price')).includes('两/石') && /市面/.test(await page.getAttribute('#city-price', 'data-tip')), await text('#city-price'));
  await page.click('#act-trade'); await wait(400);
  check('粜籴弹窗可买可卖', await visible('#trade-buy') && await visible('#trade-sell'));
  await page.click('#trade-sell').catch(() => {}); await wait(150);
  await page.click('#trade-ok'); await wait(250);
  check('粜粮加入本月命令', (await text('#orders')).includes('粜粮'), await text('#orders'));
  await page.evaluate(() => NM.selectNode('nanjing')); await wait(200);
  await page.click('#act-loan'); await wait(300);
  check('劝捐助饷弹窗写明得银与代价', (await text('#modal')).includes('民心'), (await text('#modal')).slice(0, 80));
  await page.evaluate(() => NM.closeModal());
  check('左上角不显示剧本进度条', (await page.locator('#topbar .yearbar').count()) === 0);
  const barGeom = await page.evaluate(() => { const t = document.querySelector('#topbar').getBoundingClientRect(), m = document.querySelector('#map').getBoundingClientRect();
    const cs = getComputedStyle(document.querySelector('#topbar')); return { left: t.left, top: t.top, w: t.width, h: t.height, mapTop: m.top, vw: innerWidth, radius: cs.borderRadius, grad: cs.backgroundImage }; });
  // 2026-12-05 玩家反馈：顶栏原先浮在地图上，拖图时地图从栏下穿过
  check('顶栏通栏固定在顶部、不透明，地图从栏下沿开始', barGeom.left === 0 && barGeom.top === 0 && barGeom.w === barGeom.vw && Math.abs(barGeom.mapTop - barGeom.h) < 0.6 && barGeom.radius === '0px' && !/rgba\(/.test(barGeom.grad), JSON.stringify(barGeom));
  // 网页全屏（2026-12-06 玩家提议）：顶栏与菜单都有入口；无头浏览器不授予真全屏，这里用桩验证接线
  check('网页全屏：顶栏有全屏钮', await visible('#btn-full'));
  const fsStub = await page.evaluate(async () => {
    const el = document.documentElement, real = el.requestFullscreen; let called = 0;
    el.requestFullscreen = () => { called++; Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => el }); document.dispatchEvent(new Event('fullscreenchange')); return Promise.resolve(); };
    document.querySelector('#btn-full').click();
    await new Promise(r => setTimeout(r, 150));
    const on = { called, flipped: !!document.querySelector('#btn-full-off'), toast: document.querySelector('#toast')?.innerText ?? '' };
    delete document.fullscreenElement; el.requestFullscreen = real; document.dispatchEvent(new Event('fullscreenchange'));
    await new Promise(r => setTimeout(r, 80));
    on.back = !!document.querySelector('#btn-full');
    return on;
  });
  check('网页全屏：进入后钮改为「退出全屏」并提示，退出后还原', fsStub.called === 1 && fsStub.flipped && /已全屏/.test(fsStub.toast) && fsStub.back, JSON.stringify(fsStub));
  await page.click('#btn-menu'); await wait(200);
  check('网页全屏：菜单里也有一行，说清作用', (await text('#btn-full-m')).includes('全屏'));
  await page.click('#btn-menu'); await wait(150);
  check('标题画面地图铺满全屏（顶栏为空时不留黑带）', await page.evaluate(() => { document.querySelector('#topbar').classList.remove('hud'); const r = document.querySelector('#map').getBoundingClientRect(); document.querySelector('#topbar').classList.add('hud'); return r.top === 0 && r.height === innerHeight; }));
  const eras = await page.evaluate(() => { const s = NM.s; const t0 = s.turn; const out = []; for (const y of [1644, 1647, 1652, 1658]) { s.turn = (y - 1644) * 12 + 2; NM.musicForState(); out.push(NM_audio().era); } s.turn = t0; NM.musicForState(); return out; });
  check('地图配乐随年代自动换曲（四段）', JSON.stringify(eras) === '[0,1,2,3]', JSON.stringify(eras));
  await page.evaluate(() => NM.selectNode('nanjing'));
  await wait(150);
  await page.click('#tab-ledger');
  await wait(150);
  check('城池详情逐项列出钱粮变化并标出你的命令', (await text('#ledger')).includes('你的命令'), (await text('#ledger')).slice(0, 160));
  let months = 1, totalBattles = m1.battles;
  for (let i = 0; i < 5; i++) {
    if (i === 4) await page.evaluate(() => { NM.kv.set('persist', JSON.stringify({ result: 'denied', at: '' })); localStorage.setItem('nanming:remind:export', JSON.stringify({ last: NM.s.turn - 11 })); });
    const enterProbe = i === 0 ? { enter: false, done: true, scene: false } : null;
    const r = await nextMonth(false, enterProbe);
    if (enterProbe) {
      await wait(300);
      check('焦点在“看全部军情”上按回车，军情面板随即打开', enterProbe.enter === true && await visible('#report-entries'), JSON.stringify(enterProbe));
      await page.keyboard.press('Escape'); await wait(150);
    }
    months++; totalBattles += r.battles;
  }
  await wait(300);
  check('C2-3 未获持久存储：满 12 个月在月末提醒导出存档', await visible('#remind-export') && await visible('#remind-export-never'));
  await page.click('#remind-export-never');
  check('C2-3 点“不再提醒”后记下，卡片收起', !(await visible('#remind-export')) && await page.evaluate(() => JSON.parse(localStorage.getItem('nanming:remind:export')).never === true));
  {
    // 再进一次地图：添加到主屏幕只提示一次
    await page.evaluate(() => { window.NM_IOS = true; NM.start(NM.s, false); });
    check('C2-4 添加到主屏幕只提示一次', !(await visible('#remind-a2hs')));
    await page.evaluate(() => { delete window.NM_IOS; });
  }
  check('连续推进六个月', months === 6 && (await page.evaluate(() => NM.s.turn)) === 6, `months=${months}`);
  console.log(`  （本局玩家参与的战斗 ${totalBattles} 场）`);

  console.log('存档与读档');
  await wait(200);
  await page.click('#btn-menu');
  await page.click('#btn-save');
  await page.click('[data-save="1"]');
  await wait(200);
  const saved = await text('#date-label');
  await page.reload();
  await wait(800);
  check('刷新后标题页有“继续游戏”', await visible('#btn-continue'));
  await page.click('#btn-load');
  await page.click('[data-load="1"]');
  await wait(500);
  check('读档后日期一致', (await text('#date-label')) === saved, `${saved} vs ${await text('#date-label')}`);
  check('存档压缩存放', (await page.evaluate(() => localStorage.getItem('nanming:slot:1') ?? '')).startsWith('LZ1:'));

  console.log('C-V2 存档双写（localStorage 与 IndexedDB）');
  const idbSlots = () => page.evaluate(() => new Promise(res => { const o = indexedDB.open('nanming'); o.onerror = () => res([]); o.onsuccess = () => { const db = o.result; if (!db.objectStoreNames.contains('kv')) { db.close(); return res([]); } const r = db.transaction('kv').objectStore('kv').getAllKeys(); r.onsuccess = () => { db.close(); res(r.result.map(String).filter(k => k.startsWith('slot:'))); }; r.onerror = () => { db.close(); res([]); }; }; }));
  await page.evaluate(() => NM.kv.flush?.());
  check('C-V2 存档同时写进 IndexedDB', (await idbSlots()).includes('slot:1'), JSON.stringify(await idbSlots()));
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('nanming:slot:')) localStorage.removeItem(k); });
  await page.reload();
  await page.waitForSelector('#btn-new', { state: 'visible', timeout: 8000 }).catch(() => {});
  check('C-V2 清空 localStorage 后刷新，标题页“继续”读到从 IndexedDB 恢复的存档', await visible('#btn-continue'));
  check('C-V2 恢复后 localStorage 也补回', (await page.evaluate(() => localStorage.getItem('nanming:slot:1') ?? '')).startsWith('LZ1:'));
  await page.evaluate(() => new Promise(res => { const o = indexedDB.open('nanming'); o.onsuccess = () => { const db = o.result; const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').clear(); t.oncomplete = () => { db.close(); res(); }; }; o.onerror = () => res(); }));
  check('C-V2 （清空 IndexedDB）', (await idbSlots()).length === 0);
  await page.reload();
  await page.waitForSelector('#btn-new', { state: 'visible', timeout: 8000 }).catch(() => {});
  check('C-V2 清空 IndexedDB 后刷新，存档仍在，并由 localStorage 补回 IndexedDB', await visible('#btn-continue') && (await page.evaluate(() => NM.kv.flush?.()), (await idbSlots()).includes('slot:1')), JSON.stringify(await idbSlots()));
  await page.click('#btn-continue');
  await wait(500);

  console.log('设置面板（C6-1、C-V6；视听审查 2、4）');
  await page.click('#btn-menu');
  await page.click('#btn-settings');
  await page.waitForSelector('#settings', { timeout: 5000 });
  check('设置面板有配乐、环境、音效三条滑杆', (await page.locator('#settings input[type=range]').count()) === 3 && await visible('#vol-amb'));
  for (const k of ['music', 'amb', 'sfx']) await page.locator('#vol-' + k).fill('0');
  await wait(900);
  const lv = await page.evaluate(() => NM_audio().levels);
  check('三条滑杆拉到零，对应总线连同混响归零', !lv || (lv.music < 0.01 && lv.amb < 0.01 && lv.sfx < 0.01), JSON.stringify(lv));
  for (const [k, v] of [['music', '55'], ['amb', '50'], ['sfx', '80']]) await page.locator('#vol-' + k).fill(v);
  await page.click('#set-motion-reduced');
  check('切换后页面标记为简化演出', await page.evaluate(() => document.documentElement.classList.contains('reduced')));
  await page.click('#set-motion-full');
  await page.click('#set-quality-eco');
  await page.click('#set-font-large');
  await page.click('#set-battle-auto');
  const applied = await page.evaluate(() => ({ q: NM_quality.get(), font: document.documentElement.classList.contains('font-large'), auto: NM.autoBattle, zoom: getComputedStyle(document.querySelector('#modal .dialog .db')).zoom, box: getComputedStyle(document.querySelector('#modal .dialog')).zoom }));
  // 大字号只放大弹窗内容、不放大整窗（2026-12-06 复核 5.4：整窗 zoom 会把视口上限一起放大而出界）
  check('C-V6 画质、字号、战斗三项即时生效', applied.q === 'eco' && applied.font && applied.auto === true && Number(applied.zoom) > 1 && Number(applied.box) === 1, JSON.stringify(applied));
  await page.evaluate(() => NM.closeModal());
  await page.evaluate(() => NM.saveSlot('1'));
  await wait(200);
  await page.reload();
  await page.waitForSelector('#btn-new', { state: 'visible', timeout: 8000 }).catch(() => {});
  const kept = await page.evaluate(() => ({ q: NM_quality.get(), font: document.documentElement.classList.contains('font-large'), auto: NM.autoBattle, motion: document.documentElement.classList.contains('reduced'), music: Math.round(NM_audio().vol?.music ?? JSON.parse(localStorage.getItem('nanming:vol:music') ?? '0') * 100) }));
  check('C-V6 刷新后四项设置保留（画质、字号、战斗、演出）', kept.q === 'eco' && kept.font && kept.auto === true && kept.motion === false, JSON.stringify(kept));
  await page.click('#btn-settings-t');
  await page.waitForSelector('#settings', { timeout: 5000 });
  check('C-V6 标题页也能开设置，各项显示已存的选择', await page.evaluate(() => ['set-quality-eco', 'set-font-large', 'set-battle-auto', 'set-motion-full'].every(id => document.getElementById(id)?.classList.contains('on'))));
  await page.click('#set-quality-standard'); await page.click('#set-font-normal'); await page.click('#set-battle-ask');
  check('C-V6 改回后即时生效', await page.evaluate(() => NM_quality.get() === 'standard' && !document.documentElement.classList.contains('font-large') && NM.autoBattle === false));
  await page.evaluate(() => NM.closeModal());
  await page.click('#btn-load');
  await page.click('[data-load="1"]');
  await wait(500);

  console.log('出错处理（C6-2、C6-3、C-V7）');
  await page.evaluate(() => NM_testError('C-V7 人为异常'));
  await page.waitForSelector('#err-card', { timeout: 3000 }).catch(() => {});
  check('C-V7 人为抛出异常后出现提示卡，有导出存档与复制错误', await visible('#err-card') && await visible('#err-export') && await visible('#err-copy'));
  const dl = page.waitForEvent('download', { timeout: 5000 }).catch(() => null);
  await page.click('#err-export');
  const file = await dl;
  check('C-V7 提示卡可以导出存档', !!file && /南明.*存档.*\.json$/.test(file.suggestedFilename()), file?.suggestedFilename());
  check('C-V7 出错后游戏照常运行', await page.evaluate(() => !!NM.s && !document.querySelector('#battle:not(.hidden)')) && await page.locator('#btn-next').isEnabled());
  await page.click('#err-close');
  await page.click('#btn-menu');
  await page.click('#btn-info-m');
  await page.waitForSelector('#err-list', { timeout: 5000 });
  check('C-V7 “关于”里看得到错误记录', (await text('#err-list')).includes('C-V7 人为异常'), await text('#err-list'));
  check('C6-4 “关于”只显版本与作者，不摆构建号与素材署名', /^\d+\.\d+\.\d+/.test(await text('#about-version')) && !(await page.locator('#about-commit').count()) && !(await page.locator('#about-credits').count()), await text('#about-version'));
  // 作者联系方式（2026-12-06 主创提供）：邮箱可点、抖音号写清；二维码按主创要求去掉，只留文字
  check('关于里有作者邮箱与抖音号，不放二维码', await page.evaluate(() => {
    const m = document.querySelector('#about-mail'), d = document.querySelector('#about-douyin');
    return !!m && m.getAttribute('href')?.startsWith('mailto:charrychen1024@gmail.com') && /29181200991/.test(d?.textContent ?? '') && !document.querySelector('#about-author img');
  }), await page.evaluate(() => document.querySelector('#about-author')?.textContent?.slice(0, 60) ?? '无'));
  await page.click('#err-clear');
  check('C6-3 错误记录可清空', (await text('#err-list')).includes('没有错误记录'));
  await page.evaluate(() => NM.closeModal());
  errors.splice(0, errors.length, ...errors.filter(e => !e.includes('C-V7 人为异常')));
  await page.evaluate(() => NM.autoSave());
  check('C6-4 存档记录写入时的版本号', /^\d+\.\d+\.\d+\+/.test(await page.evaluate(() => NM_saveApp('auto') ?? '')), await page.evaluate(() => NM_saveApp('auto')));
  const store = await page.evaluate(() => { const s = NM.s; const own = Object.values(s.cities).filter(c => c.controller === s.player); return { grain: own.reduce((n, c) => n + c.grain, 0), n: own.length, tip: document.querySelectorAll('#topbar .pill')[1]?.dataset.tip ?? '' }; });
  check('左上角仓粮是本势力各城之和', store.tip.includes(`所辖 ${store.n} 城`), store.tip);

  console.log('存档写入失败（审查 02）');
  const old1 = await page.evaluate(() => localStorage.getItem('nanming:slot:1'));
  // localStorage 写满而 IndexedDB 收下：照常存入
  await page.evaluate(() => { window.__setItem = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new DOMException('quota', 'QuotaExceededError'); }; });
  await page.click('#btn-menu');
  await page.click('#btn-save');
  await page.click('[data-save="3"]');
  await wait(400);
  check('C2-1 localStorage 写满时由 IndexedDB 收下，仍报已存入', (await text('#toast')).includes('已存入存档 3') && !(await visible('#save-fail')), await text('#toast'));
  await page.evaluate(() => { NM.closeModal(); document.querySelectorAll('#toast > *').forEach(e => e.remove()); });
  // 两处都写不进：报未保存
  await page.evaluate(() => { window.__put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function () { throw new DOMException('quota', 'QuotaExceededError'); }; });
  await page.click('#btn-menu');
  await page.click('#btn-save');
  await page.click('[data-save="1"]');
  await wait(300);
  check('写入失败时提示未保存', (await text('#save-fail')).includes('未能保存'), await text('#toast'));
  check('失败提示给出导出入口', await visible('#save-fail-export'));
  check('没有误报“已存入”', !(await text('#toast')).includes('已存入'));
  const now1 = await page.evaluate(() => localStorage.getItem('nanming:slot:1'));
  check('写入失败时旧档原样保留', now1 === old1);
  await page.click('[data-save="2"]');
  await wait(200);
  check('空槽写入失败也不出现存档', !(await page.evaluate(() => localStorage.getItem('nanming:slot:2'))));
  check('空槽写入失败，读档也读不到', await page.evaluate(() => !NM.kv.get('slot:2')));
  await page.evaluate(() => { Storage.prototype.setItem = window.__setItem; IDBObjectStore.prototype.put = window.__put; });
  await page.keyboard.press('Escape');
  await page.evaluate(() => { document.querySelector('#save-fail')?.remove(); NM.closeModal(); });

  console.log('图例（审查 08）');
  await page.click('#btn-menu');
  await page.click('#btn-legend');
  await wait(200);
  check('图例说明色块只是控制范围示意', (await text('#legend')).includes('控制范围示意'));
  await page.locator('#legend .x').click();

  console.log('出征：军令环、行程、宣战（两级之内）');
  await page.evaluate(() => NM.start(NM_presets.createGame('hongguang', 4), false));
  await wait(600);
  check('左下角军队栏列出我军', (await page.locator('#armybar .achip').count()) >= 1);
  await page.click('#armybar .achip[data-army="a_shi"]');
  await wait(500);
  check('点军队即出现军令环', await visible('#ring-march'));
  await page.click('#ring-march');
  await page.evaluate(() => NM.map.focus('xuzhou', 1.3));
  await wait(300);
  const bd = await page.evaluate(() => { const m = NM.map, r = m.canvas.getBoundingClientRect(); const p = NM_nodePt('baoding'); const q = m.toScreen(p[0], p[1]); return [r.left + q[0], r.top + q[1]]; });
  await page.mouse.move(bd[0], bd[1]);
  await wait(300);
  check('瞄准时显示行程日数与月数', /\d+\s*日/.test(await text('#tooltip')) && (await text('#tooltip')).includes('个月'), await text('#tooltip'));
  check('路线上标出每月行至何处', await page.evaluate(() => NM.map.monthMarks.length > 0));
  await page.mouse.click(bd[0], bd[1]);
  await wait(500);
  check('目标属未交战势力时询问宣战', await visible('#war-ok'));
  await page.click('#war-ok');
  await wait(300);
  check('宣战与进攻一并下令', (await page.evaluate(() => NM.orders.map(o => o.kind).join(','))) === 'war,army');
  // 右键直接出征
  await page.click('#armybar .achip[data-army="a_shi"]');
  await wait(300);
  const yzp = await page.evaluate(() => { const m = NM.map, r = m.canvas.getBoundingClientRect(); NM.map.focus('nanjing', 2); const p = NM_nodePt('yangzhou'); const q = m.toScreen(p[0], p[1]); return [r.left + q[0], r.top + q[1]]; });
  await wait(200);
  const under = await page.evaluate(([x, y]) => { const r = NM.map.canvas.getBoundingClientRect(); const p = NM.map.pick(x - r.left, y - r.top); return p?.kind === 'node' ? NM_presets.name(p.id) : ''; }, yzp);
  await page.mouse.click(yzp[0], yzp[1], { button: 'right' });
  await wait(300);
  check('右键点城即开赴（友城不问宣战）', !!under && (await text('#orders')).includes('开赴' + under), `${under} | ${await text('#orders')}`);
  // 试玩反馈：选目标时如何取消；能否点野外的敌军
  await page.evaluate(() => { NM.orders = []; NM.renderAll(); });
  await page.click('#armybar .achip[data-army="a_shi"]'); await wait(300);
  await page.click('#ring-march'); await wait(250);
  const barOn = await visible('#targetbar');
  await page.click('#target-cancel'); await wait(200);
  const cancelBtn = !(await visible('#targetbar')) && (await page.evaluate(() => !NM.map.view.targeting));
  await page.click('#armybar .achip[data-army="a_shi"]'); await wait(300);
  await page.click('#ring-march'); await wait(250);
  await page.click('#ring-march'); await wait(200);
  const toggleOff = await page.evaluate(() => !NM.map.view.targeting);
  await page.click('#armybar .achip[data-army="a_shi"]'); await wait(300);
  await page.click('#ring-march'); await wait(250);
  const empty = await page.evaluate(() => { const m = NM.map; for (let y = 200; y < m.h - 200; y += 23) for (let x = 300; x < m.w - 420; x += 29) if (!m.pick(x, y) && document.elementFromPoint(x, y)?.id === 'map') return [x, y]; return null; });
  if (empty) { await page.mouse.click(empty[0], empty[1]); await wait(250); }
  const emptyOff = await page.evaluate(() => !NM.map.view.targeting);
  check('选目标可取消：取消钮、再点出征、点空地', barOn && cancelBtn && toggleOff && emptyOff, JSON.stringify({ barOn, cancelBtn, toggleOff, emptyOff }));
  await page.click('#armybar .achip[data-army="a_shi"]'); await wait(300);
  await page.click('#ring-march'); await wait(250);
  await page.evaluate(() => NM.map.focus('xiangyang', 2.2)); await wait(400);
  const foeXY = await armyXY('a_bai');
  if (foeXY) { await page.mouse.click(foeXY[0], foeXY[1]); await wait(400); }
  const icp = await page.evaluate(() => NM.orders.filter(o => o.kind === 'army' && o.army === 'a_shi').map(o => o.order.target + ':' + o.order.kind).join(','));
  check('选目标时点野外敌军即开赴其所在截击', !!foeXY && icp.includes('xiangyang:move'), `${JSON.stringify(foeXY)} ${icp}`);
  await page.keyboard.press('Escape');

  console.log('出兵（任一城）');
  await page.evaluate(() => { NM.selectNode('hangzhou'); });
  await wait(300);
  check('城池有“出兵”', await visible('#act-raise'));
  await page.click('#act-raise');
  await wait(700);
  check('出兵先选将（画像卡）', (await page.locator('#modal .gcard').count()) >= 1);
  await page.locator('#modal .gcard').first().click();
  await wait(900);
  check('再定兵数与兵种', await visible('#raise-ok'));
  await page.click('#raise-ok');
  await wait(300);
  check('出兵加入本月命令', (await text('#orders')).includes('出兵'), await text('#orders'));

  console.log('城下合兵：两军同在一座敌城下，政令台一键合兵攻城');
  {
    const saved = await page.evaluate(() => NM_presets && JSON.stringify(NM.s));
    await page.evaluate(() => { NM.start(NM_presets.createGame('qing', 1), false); for (const id of ['a_duoduo', 'a_ajige']) { const a = NM.s.armies[id]; a.location = 'linqing'; a.path = []; a.progress = 0; } NM.map.focus('linqing', 2.2); NM.selectNode('linqing'); });
    await wait(700);
    check('敌城下有我军：政令台出现“合兵攻城”与“合兵围困”', await visible('#act-storm') && (await text('#act-storm')).includes('合兵') && await visible('#act-blockade'), await text('#cmddock'));
    await page.click('#act-storm'); await wait(300);
    const ords = await page.evaluate(() => NM.orders.filter(o => o.kind === 'army' && o.order.kind === 'siege' && o.order.target === 'linqing').map(o => o.army).sort());
    check('一键给城下两军都下攻城令（同月同城合成一战）', JSON.stringify(ords) === JSON.stringify(['a_ajige', 'a_duoduo']), JSON.stringify(ords));
    await page.evaluate(s => { NM.orders = []; NM.start(JSON.parse(s), false); }, saved);
    await wait(500);
  }

  // 试玩反馈：攻城时点劝降，敌将说的是鼓舞士气的话 → 应是我方喊话、守将拒降或开城
  {
    const pd = page.evaluate(() => NM_testBattle('siege', 'att'));
    // 攻城方开战前先定方略：写明兵力比、城防与建议
    await page.waitForSelector('#att-assault', { timeout: 8000 }).catch(() => {});
    const plan = await text('#battle .dc-head');
    check('攻城方开战前有“攻城方略”：兵力比、城防与建议，可强攻、交部将或围而不攻', plan.includes('攻城方略') && /比 1/.test(plan) && await visible('#att-blockade') && await visible('#battle-auto'), plan);
    await page.click('#att-assault').catch(() => {});
    await page.waitForSelector('#siege-persuade', { timeout: 8000 }).catch(() => {});
    await wait(2600);
    await page.click('#siege-persuade').catch(() => {});
    await wait(1400);
    const me = await text('#battle .bbark.l span'), foe = await text('#battle .bbark.r span');
    check('劝降：我方喊话，守将答以拒降或开城', /降|开城|孤城|玉石/.test(me) && /降|城|使|拿命|屈|开/.test(foe) && !/再加一鼓|再进一步|不堪一击/.test(foe), `${me} | ${foe}`);
    const who0 = await text('#battle-who');
    await page.click('#siege-auto').catch(() => {});
    await wait(150);
    const who1 = await text('#battle-who');
    check('顶部“谁在指挥”随部将代打而变', !/部将/.test(who0) && /部将/.test(who1), `${who0} → ${who1}`);
    await pd.catch(() => {});
    await wait(400);
  }
  // 本方之城的大事须先请示（2026-12-06 主创实测：太原未经同意即降清）
  {
    const saved = await page.evaluate(() => JSON.stringify(NM.s));
    await page.evaluate(() => {
      const s = NM_presets.createGame('hongguang', 3);
      s.relations[['qing', 'hongguang'].sort().join('|')] = { stance: 'war' };
      s.cities.yangzhou.garrison = 1200; s.cities.yangzhou.wall = 20;
      const base = Object.values(s.armies).find(a => a.faction === 'qing');
      for (let i = 0; i < 3; i++) {
        const id = 'a_t' + i;
        s.armies[id] = { ...JSON.parse(JSON.stringify(base)), id, name: '测试' + i + '营', troops: 60000, location: 'yangzhou', path: [], progress: 0, order: { kind: 'siege', target: 'yangzhou', assault: false } };
        s.flags['commanded_' + id] = s.turn;
      }
      for (const a of Object.values(s.armies)) if (a.location === 'yangzhou' && !a.id.startsWith('a_t')) a.location = 'xuzhou';
      NM.start(s, false);
    });
    await wait(600);
    await page.evaluate(() => NM.closePanel());
    await page.click('.endturn').catch(() => {});
    await wait(600);
    for (let i = 0; i < 12; i++) {
      const t = await text('#modal');
      if (/守将请命/.test(t)) break;
      await page.evaluate(() => { const o = document.querySelector('#modal .opt:not(.off)'); if (o) { o.click(); return; } const bs = [...document.querySelectorAll('#modal .df .btn')]; bs[bs.length - 1]?.click(); });
      await wait(600);
    }
    const ask = await text('#modal');
    check('本方之城守将请命：停下来问城主，不静悄悄易主', /守将请命/.test(ask) && /死守/.test(ask), ask.slice(0, 120));
    const opts = await page.$$eval('#modal .choice-b, #modal .dbtn, #modal .df .btn', els => els.map(e => e.innerText.trim())).catch(() => []);
    await page.evaluate(() => { const b = [...document.querySelectorAll('#modal button')].find(x => /死守/.test(x.innerText)); b?.click(); });
    await wait(1200);
    for (let i = 0; i < 10 && await visible('#modal'); i++) { await page.evaluate(() => { const o = document.querySelector('#modal .opt:not(.off)'); if (o) { o.click(); return; } const bs = [...document.querySelectorAll('#modal .df .btn')]; bs[bs.length - 1]?.click(); }); await wait(600); }
    const still = await page.evaluate(() => NM.s.cities.yangzhou.controller);
    check('答「不准，死守」：城仍在本方', still === 'hongguang', still);
    await page.evaluate(s => { NM.orders = []; NM.start(JSON.parse(s), false); }, saved);
    await wait(500);
    void opts;
  }

  // 战中弃城：退往哪座城由玩家自己挑（2026-12-06 主创要求；原先系统一手包办退往最近之城）
  {
    const done = page.evaluate(() => NM_testBattle('siege', 'def'));
    await page.waitForSelector('#def-abandon', { timeout: 8000 }).catch(() => {});
    await page.click('#def-abandon').catch(() => {});
    await page.waitForSelector('.flee-pick .fp-opt', { timeout: 5000 }).catch(() => {});
    const opts = await page.$$eval('.flee-pick .fp-opt', els => els.map(e => e.getAttribute('data-to'))).catch(() => []);
    check('弃城突围：开选城卡，列出可退的本方城供玩家自选', opts.length >= 2, JSON.stringify(opts));
    const note = await text('.flee-pick .fp-note');
    check('选城卡写明带走多少守军府库、且不可撤回', /守军/.test(note) && /府库/.test(note) && /不可撤回/.test(note), note);
    await page.click('#flee-cancel').catch(() => {}); await wait(250);
    check('「不弃了」回到守城大计，城未易手', !(await visible('.flee-pick')) && await visible('#def-hold'));
    await page.click('#def-abandon').catch(() => {});
    await page.waitForSelector('.flee-pick .fp-opt', { timeout: 5000 }).catch(() => {});
    const to = opts[opts.length - 1];
    // 选城卡开着时按空格：只该激活卡内按钮，不得穿透去暂停／全选／直接弃城（2026-12-07 审查 P1-2）
    const before = await page.evaluate(() => ({ paused: NM_siege.paused, sel: NM_siege.view.selected, over: !!NM_siege.sim.over }));
    await page.keyboard.press('Space'); await wait(200);
    const after = await page.evaluate(() => ({ paused: NM_siege.paused, sel: NM_siege.view.selected, over: !!NM_siege.sim.over, card: !!document.querySelector('.flee-pick') }));
    check('弃城选城卡隔离键盘：空格不穿透战场', after.card && after.paused === before.paused && after.sel === before.sel && after.over === before.over, JSON.stringify({ before, after }));
    await page.click(`.flee-pick .fp-opt[data-to="${to}"]`).catch(() => {});
    await page.waitForSelector('.sresult', { timeout: 5000 }).catch(() => {});
    // 暂停中弃城也要自然收场（2026-12-07 审查 P1-1）
    check('暂停中弃城：战局已定即出战果，不把玩家留在空战场', await visible('.sresult') && await page.evaluate(() => !!NM_siege?.sim?.over));
    await page.click('.sresult').catch(() => {});
    const r = await done.catch(() => null);
    check('弃城按所选之城退走（不是最近那座）', r?.result?.retreatTo === to, JSON.stringify({ to, got: r?.result?.retreatTo }));
    await wait(300);
  }
  console.log('战斗画面：一开场即交战，只在战场上下令');
  const unitXY = id => page.evaluate(id => { const v = NM_siege.view; const q = v.unitScreen(id); const r = v.cv.getBoundingClientRect(); return [r.left + q[0], r.top + q[1]]; }, id);
  for (const kind of ['field', 'naval']) {
    const K = kind === 'naval' ? '水战' : '野战';
    const done = page.evaluate(k => NM_testBattle(k, 'att'), kind);
    await page.waitForSelector('#form-go', { timeout: 8000 }).catch(() => {});
    const forms = await page.locator('#battle-ui [id^="form-"]').count();
    check(`${K}开战前临阵布阵：可择阵形（看得到敌阵、战法、地物），再擂鼓开战`, forms >= (kind === 'naval' ? 4 : 6) && /临阵布阵/.test(await text('#battle .dc-head')), String(forms));
    if (kind === 'field') { await page.click('#form-fangyuan').catch(() => {}); await wait(150); check('换阵形即生效', await page.evaluate(() => NM_siege.sim.formation[NM_siege.view.o.me]) === 'fangyuan'); }
    await page.click('#form-go').catch(() => {});
    await wait(1400);
    check(`${K}擂鼓之后即交战`, (await page.evaluate(() => NM_siege.sim.t)) > 0, String(await page.evaluate(() => NM_siege.sim.t)));
    if (kind === 'field') {
      check('底栏有战法按钮（一战一次）', (await page.locator('#battle-ui [id^="skill-"]').count()) >= 1);
      await page.evaluate(() => { NM_siege.sim.resolve[NM_siege.view.o.me] = 30; });
      await page.waitForSelector('.bmoment', { timeout: 4000 }).catch(() => {});
      check('关键时刻弹出战机卡牌，卡上写成算', await visible('.bmoment') && (await page.locator('.bm-card').count()) >= 2 && /成算|必行/.test(await text('.bmoment')));
      await page.click('.bm-card').catch(() => {}); await wait(500);
      check('择定后翻牌揭晓成败', await visible('.bm-seal'));
      await wait(1300);
      check('择定战机后继续', !(await visible('.bmoment')));
    }
    // 2026-12-05 玩家实测：点营名方块必须能选中部队（原来只有援军守城时才是按钮）
    check(`${K}底栏各营看板都是可点按钮`, (await page.locator('#battle-ui .ucard').count()) >= 4 && (await page.locator('#battle-ui button.ucard').count()) === (await page.locator('#battle-ui .ucard').count()));
    const pickId = await page.evaluate(() => [...document.querySelectorAll('#battle-ui .ucard')].find(x => !x.classList.contains('on') && !x.disabled)?.dataset.unit ?? null);
    if (pickId) {
      await page.click(`#battle-ui .ucard[data-unit="${pickId}"]`).catch(() => {}); await wait(250);
      check(`${K}点营卡即选中该营`, await page.evaluate(id => NM_siege?.view?.selected === id, pickId), await page.evaluate(() => NM_siege?.view?.selected));
      // 焦点留在营卡（现在是按钮）上时，空格仍应暂停，而不是再选一次同一营
      const paused0 = await page.evaluate(() => NM_siege.paused);
      await page.keyboard.press('Space'); await wait(200);
      check(`${K}点过营卡后空格仍暂停`, await page.evaluate(p => NM_siege.paused !== p, paused0), await page.evaluate(() => NM_siege.paused));
      await page.keyboard.press('Space'); await wait(150);
    }
    if (kind === 'field') check('战斗标明地点与谁在指挥', (await text('#battle-where')).includes('·') && /指挥|号令/.test(await text('#battle .bh-who')), await text('#battle .sh-mid'));
    check(`${K}头部标出我军、敌军与两军军心`, (await text('#battle .sh-side.mine .bm-tag')) === '我军' && (await page.locator('#battle .sres').count()) === 2);
    check(`${K}写明距日暮多久${kind === 'naval' ? '、风向' : '、地形'}`, /日暮/.test(await text('#battle .sh-info')) && (kind === 'naval' ? /风/.test(await text('#battle .sh-info')) : /平原|丘陵|隔河/.test(await text('#battle .sh-info'))), await text('#battle .sh-info'));
    check(`${K}主帅阵前有话`, (await page.evaluate(() => window.NM_barks ?? 0)) > 0, '');
    check(`${K}有倍速、全军进击、固守、擂鼓、代打、鸣金`, await visible('#siege-x2') && await visible('#all-assault') && await visible('#all-hold') && await visible('#siege-drum') && await visible('#siege-auto') && await visible('#battle-retreat'));
    await page.click('#siege-pause'); await wait(150);
    // 点我军一营：选中，下方小牌写明“点哪里做什么”，没有号令按钮
    const mine = await page.evaluate(() => NM_siege.sim.units.find(u => u.side === 'att' && u.state !== 'gone' && u.kind !== 'gun' && u.kind !== 'art').id);
    let xy = await unitXY(mine);
    await page.mouse.click(xy[0], xy[1]); await wait(200);
    check(`${K}点战场上的我军一营即选中`, (await page.evaluate(() => NM_siege.view.selected)) === mine, String(await page.evaluate(() => NM_siege.view.selected)));
    check(`${K}选中后只有一枚说明小牌，没有号令牌菜单`, await visible('.selchip') && /点敌营/.test(await text('.selchip')) && (await page.locator('.otile, .otray').count()) === 0, await text('.selchip'));
    // 点地面：移阵
    const box = await page.locator('#battle-stage canvas').boundingBox();
    // 找一处没有人的空地
    const gp = await page.evaluate(() => { const v = NM_siege.view; const r = v.cv.getBoundingClientRect(); for (let fy = 0.55; fy < 0.85; fy += 0.05) for (let fx = 0.15; fx < 0.9; fx += 0.05) { const p = v.pick(r.width * fx, r.height * fy); if (p.ground) return [r.left + r.width * fx, r.top + r.height * fy]; } return null; });
    await page.mouse.click(gp[0], gp[1]); await wait(150);
    let ord = await page.evaluate(id => NM_siege.sim.units.find(x => x.id === id).order, mine);
    check(`${K}再点地面即移阵`, ord.t === 'move', JSON.stringify(ord));
    // 点敌营：进击
    const foe = await page.evaluate(() => NM_siege.sim.units.find(u => u.side !== 'att' && u.state !== 'gone').id);
    xy = await unitXY(foe);
    await page.mouse.click(xy[0], xy[1]); await wait(200);
    ord = await page.evaluate(id => NM_siege.sim.units.find(x => x.id === id).order, mine);
    check(`${K}再点敌营即对它进击（一步，不必先选动作）`, (ord.t === 'attack' || ord.t === 'fire') && ord.target === foe, JSON.stringify(ord));
    // 再点本营：原地坚守；右键取消选择
    xy = await unitXY(mine);
    await page.mouse.click(xy[0], xy[1]); await wait(150);
    ord = await page.evaluate(id => NM_siege.sim.units.find(x => x.id === id).order, mine);
    check(`${K}再点本营即原地坚守`, ord.t === 'hold', JSON.stringify(ord));
    await page.mouse.click(box.x + 40, box.y + 200, { button: 'right' }); await wait(150);
    check(`${K}右键取消选择`, (await page.evaluate(() => NM_siege.view.selected)) === null);
    await page.click('#siege-x4'); await wait(2000);
    const moved = await page.evaluate(() => NM_siege.sim.t);
    check(`${K}不分回合，时间连续推进`, moved > 3, String(moved));
    if (kind === 'field') {
      await page.setViewportSize({ width: 1024, height: 600 }); await wait(600);
      const t1 = await page.evaluate(() => NM_siege.sim.t); await wait(800);
      check('战中调整窗口，战斗照常推进', (await page.evaluate(() => NM_siege.sim.t)) > t1);
      await page.setViewportSize({ width: 1440, height: 900 }); await wait(400);
    }
    await page.evaluate(() => window.NM_siegeSkip?.()); await wait(900);
    check(`${K}打完出结果大字，没有确认按钮`, await visible('.sresult') && !(await visible('#battle-done')), await text('.sresult'));
    check(`${K}战果配小场景`, await visible('.sresult .sr-scene canvas'));
    const t0 = Date.now();
    const res = await done;
    check(`${K}结果亮出数秒后自行收场（停留约八秒，够读伤亡）`, Date.now() - t0 < 10000 && await page.evaluate(() => document.querySelector('#battle').classList.contains('hidden')), String(Date.now() - t0));
    check(`${K}打完，记为亲征`, res.manual === true && res.result.over === true);
  }

  console.log('战报里的史事卡');
  await page.evaluate(() => NM.start(NM_presets.createGame('zheng', 3), false));
  await wait(500);
  await page.keyboard.press('Escape');
  await page.evaluate(() => { const s = NM.s; s.reports.push({ turn: s.turn, cat: '史事', node: 'zhenjiang', text: '【郑成功北伐南京】郑成功率舟师入长江，进围南京。' }); NM.reportTurn = s.turn; NM.showSplash(); });
  await wait(900);
  check('战报里的史事卡配会动的小画（不只是人物头像）', await page.evaluate(async () => {
    const c = document.querySelector('#news canvas'); if (!c) return false;
    const g = c.getContext('2d'); const a = g.getImageData(0, 0, c.width, c.height).data;
    await new Promise(r => setTimeout(r, 500));
    const d = g.getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < a.length; i += 16) if (a[i] !== d[i]) return true; return false;
  }));
  await page.click('#news-skip').catch(() => {}); await wait(500);
  await page.evaluate(() => NM.closePanel?.());
  // “只播要紧”打开时，史事照播
  await page.evaluate(() => { const s = NM.s; NM.newsMode = 'major'; s.reports.push({ turn: s.turn, cat: '史事', node: 'nanjing', text: '【多尔衮致书史可法】摄政王多尔衮致书史可法，劝其归降。' }); NM.reportTurn = s.turn; NM.showSplash(); });
  await wait(800);
  check('“只播要紧”打开时，史事仍在屏幕下方播报', await visible('#news') && await page.evaluate(() => NM.splashGroups().some(g => g.lead.text.includes('多尔衮致书史可法'))));
  await page.click('#news-skip').catch(() => {}); await wait(500);
  await page.evaluate(() => { NM.newsMode = 'all'; NM.closePanel?.(); });
  if (await visible('#report:not(.hidden)')) await page.keyboard.press('Escape');

  console.log('粮台规则');
  await page.evaluate(() => { NM.start(NM_presets.createGame('zheng', 3), false); });
  await wait(500);
  await page.keyboard.press('Escape');
  await page.evaluate(() => NM.selectArmy('a_zhk'));
  await wait(400);
  check('军队面板写明粮台由哪家供饷（镇江水师：弘光供饷）', /镇江\s*弘光供饷/.test(await text('#panel')), (await text('#panel')).slice(0, 80));
  check('郑氏不能把镇江水师的粮台改到弘光的南京', await page.evaluate(() => { NM.orders = NM.orders ?? []; return NM.addOrder({ id: 'sx', kind: 'supply', army: 'a_zhk', node: 'nanjing' }) === false; }));
  await page.evaluate(() => { NM.closePanel?.(); NM.map.focus('quanzhou', 2); });
  await wait(500);
  const dense = await page.evaluate(() => ['quanzhou', 'anping', 'xiamen', 'zhangzhou'].map(id => NM.map.layout.get(id)?.tier ?? 'none'));
  check('闽南四城挤在一起：放大两倍时都画出城郭与城名，不缩成被盖住的小点', dense.every(t => t === 'full' || t === 'small'), dense.join(','));
  {
    const at = await page.evaluate(() => { const m = NM.map, r = m.canvas.getBoundingClientRect(), sl = m.layout.get('quanzhou'); return [r.left + sl.sx, r.top + sl.sy - sl.w * 0.4]; });
    const shapes = async () => { const seen = new Set(); for (let k = 0; k < 14; k++) { await page.mouse.move(at[0] + (k % 2 ? 1 : -1), at[1]); await wait(50); seen.add(await page.evaluate(() => ['quanzhou', 'anping', 'xiamen', 'zhangzhou'].map(i => { const sl = NM.map.layout.get(i); return sl ? Math.round(sl.sx) + ',' + Math.round(sl.sy) : '-'; }).join('|'))); } return seen.size; };
    check('鼠标停在挪位的城郭上轻晃：城郭不来回跳动', await shapes() === 1);
    await page.mouse.click(at[0], at[1]); await wait(400);
    check('点选挪位的城后，城郭仍不跳动', await shapes() === 1 && await page.evaluate(() => NM.map.view.selected) === 'quanzhou');
    await page.evaluate(() => NM.closePanel?.());
  }
  await page.evaluate(() => NM.closePanel?.());

  console.log('拥挤处点选');
  await page.evaluate(() => NM.start(NM_presets.createGame('hongguang', 1), false));
  await wait(500);
  await page.keyboard.press('Escape');
  await page.evaluate(() => NM.map.focus('yangzhou', 1.1));
  await wait(500);
  const crowd = await page.evaluate(() => {
    const m = NM.map, r = m.canvas.getBoundingClientRect();
    let minD = 1e9; for (let i = 0; i < m.stacks.length; i++) for (let j = i + 1; j < m.stacks.length; j++) minD = Math.min(minD, Math.hypot(m.stacks[i].sx - m.stacks[j].sx, m.stacks[i].sy - m.stacks[j].sy));
    const st = m.stacks.find(x => x.armies.length > 1 && x.sx > 300 && x.sx < 1100 && x.sy > 120);
    return { minD, st: st ? { x: r.left + st.sx, y: r.top + st.sy, armies: st.armies } : null };
  });
  check('靠得近的军旗互相让开，不再叠在一起', crowd.minD >= 25, String(crowd.minD));
  if (crowd.st) {
    await page.mouse.move(crowd.st.x, crowd.st.y); await wait(250);
    const slot = await page.evaluate(id => { const m = NM.map, r = m.canvas.getBoundingClientRect(); const h = m.armyHits.find(x => x.id === id && x.r === 13); return h ? [r.left + h.x, r.top + h.y] : null; }, crowd.st.armies[1]);
    check('悬停同处多军的旗：展开成一行，各军各有点选处', !!slot);
    if (slot) { await page.mouse.move(slot[0], slot[1]); await wait(150); await page.mouse.click(slot[0], slot[1]); await wait(300); }
    check('点展开后的第二支军队，选中的正是它', await page.evaluate(() => NM.map.view.selectedArmy) === crowd.st.armies[1]);
  } else check('拥挤处有同处多军可测', false);
  await page.evaluate(() => NM.closePanel?.());

  console.log('人物档案');
  await page.click('#btn-chars');
  await wait(500);
  check('人物以带画像的卡片呈现', (await page.locator('#modal .rcard img').count()) >= 5);
  await page.locator('#modal .rcard').first().click();
  await wait(700);
  check('人物档案有画像、能力图与态度', (await page.locator('#modal .pface').count()) === 1 && (await page.locator('#modal .p-radar').count()) === 1);
  await page.evaluate(() => NM.closeModal());

  console.log('自立（郑氏）');
  await page.evaluate(() => NM.start(NM_presets.createGame('zheng', 3), false));
  await wait(500);
  await page.click('#btn-factions');
  await wait(300);
  check('郑氏在“天下”里可下令自立', await visible('#act-independence'));
  await page.click('#act-independence');
  await wait(200);
  check('自立加入本月命令', (await text('#orders')).includes('自立'), await text('#orders'));
  // 一方覆亡：让大西本月失尽城池军队，结算时应有全屏覆亡演出
  await page.evaluate(() => { const s = NM.s; for (const c of Object.values(s.cities)) if (c.controller === 'xi') c.controller = 'mingprov'; for (const a of Object.values(s.armies)) if (a.faction === 'xi') delete s.armies[a.id]; });
  const mz = await nextMonth();
  check('结算后郑氏不再奉弘光号令', await page.evaluate(() => !NM.s.factions.zheng.overlord));
  check('一方覆亡有全屏演出：“西亡”与亡国之由', /西亡/.test(mz.fall) && /亡/.test(mz.fall), mz.fall.slice(0, 80));
  check('天下诸家写明盟友亦是对手、天下只归一家', await page.evaluate(() => NM.unityLine().includes('只归一家') || NM.unityLine().includes('自立')));

  console.log('地图样稿：扬州被围');
  await page.click('#btn-menu');
  await page.click('#btn-title');
  await page.click('#title-ok');
  await wait(300);
  await page.click('#btn-sample');
  await wait(500);
  check('样稿直接打开扬州详情', (await text('#city-name')).includes('扬州'));
  check('详情说明谁在城外围城', (await text('#siege-box')).includes('多铎'), await text('#siege-box'));
  check('详情说明实控者', (await text('#city-controller')).includes('弘光朝廷'));
  check('围城卡写出兵力之比与威慑效果', /兵力约 \d+ 比 1/.test(await text('#siege-awe')) && /劝降 \+\d+%/.test(await text('#siege-awe')), await text('#siege-awe'));
  await page.screenshot({ path: `${OUT}/02-siege.png` });
  const sm = await nextMonth(true);
  check('扬州攻城战进入战斗画面并完成', sm.battles >= 1, JSON.stringify(sm));
  check('守城是即时战斗：先择大计，各营看板与军心条可见', !!sm.siegeProbe && sm.siegeProbe.def && sm.siegeProbe.cards >= 5 && sm.siegeProbe.resolve, JSON.stringify(sm.siegeProbe));
  check('守城只在战场上下令：点城头一营选中，再点本段即修城；没有号令牌菜单', !!sm.siegeProbe?.picked && sm.siegeProbe?.order === 'repair' && sm.siegeProbe?.tray === 0, JSON.stringify(sm.siegeProbe));
  check('战斗打完不用点确认，自行回到地图', await page.evaluate(() => document.querySelector('#battle').classList.contains('hidden')));
  check('战斗时切换战斗配乐', sm.battleScene === true, JSON.stringify(sm));
  await page.click('#btn-report');
  await wait(300);
  const rep = await text('#report-entries');
  check('月报记录扬州攻城战', rep.includes('扬州攻城战'), rep.slice(0, 200));
  await page.evaluate(() => NM.selectNode('yangzhou'));
  await wait(200);
  const yz = await page.evaluate(() => ({ ctrl: NM.s.cities.yangzhou.controller, siege: !!NM.s.sieges.yangzhou, manual: NM.s.battles.map(b => b.manual), nodes: NM.s.battles.map(b => b.node) }));
  check('手动指挥的战斗被记为亲征', yz.manual.includes(true), JSON.stringify(yz));
  check('扬州要么仍被围，要么已易主（有结果）', yz.siege || yz.ctrl !== 'hongguang', JSON.stringify(yz));

  console.log('结局恢复（审查 03）');
  await nextMonth();
  check('样稿两月后试玩结束弹窗出现', (await text('#modal')).includes('试玩结束'), (await text('#modal')).slice(0, 80));
  const endTurn = await page.evaluate(() => NM.s.turn);
  await page.reload();
  await wait(900);
  check('结局时刷新，标题页有“继续样稿”（样稿另存，不覆盖正篇续档）', await visible('#btn-continue-sample'));
  await page.click('#btn-continue-sample');
  await wait(600);
  check('继续后重新打开试玩结局', (await text('#modal')).includes('试玩结束'), (await text('#modal')).slice(0, 60));
  check('结局面板可“继续推进”', await visible('#end-continue'));
  await page.click('#end-continue');
  await wait(300);
  const after = await page.evaluate(() => ({ turn: NM.s.turn, ended: !!NM.s.ended }));
  check('继续推进进入下一个月', after.turn === endTurn + 1 && !after.ended, JSON.stringify(after));
  check('结束本月按钮可用', await page.locator('#btn-next').isEnabled());
  await page.reload();
  await wait(900);
  await page.click('#btn-continue');
  await wait(600);
  const again = await page.evaluate(() => NM.s.turn);
  check('再次刷新不重复前进、也不再弹结局', again === endTurn + 1 && !(await text('#modal')).includes('试玩结束'), `turn=${again}`);

  console.log('换域名：旧站公告与一键导出，新站导入（C2-6）');
  {
    const saves = await page.evaluate(() => Object.fromEntries(['auto', '1'].map(k => [k, localStorage.getItem('nanming:slot:' + k)]).filter(([, v]) => v)));
    const oldCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
    await oldCtx.addInitScript(() => { window.NM_MOVED_TO = 'https://nanming.example.cn/'; });
    const op = await oldCtx.newPage(); watchGoogle(op);
    op.on('pageerror', e => errors.push('[旧站] ' + e.message));
    await op.goto(`http://127.0.0.1:${PORT}/`);
    await op.evaluate(sv => { for (const [k, v] of Object.entries(sv)) localStorage.setItem('nanming:slot:' + k, v); }, saves);
    await op.reload();
    await op.waitForSelector('#moved', { timeout: 8000 }).catch(() => {});
    check('C2-6 旧站标题页显示迁站公告与新网址', (await op.locator('#moved-link').first().innerText().catch(() => '')).includes('nanming.example.cn'));
    const dl2 = op.waitForEvent('download', { timeout: 5000 }).catch(() => null);
    await op.click('#moved-export');
    const f2 = await dl2;
    const bundlePath = `${OUT}/c26-bundle.json`;
    if (f2) await f2.saveAs(bundlePath);
    const bundle = f2 ? JSON.parse(fs.readFileSync(bundlePath, 'utf8')) : null;
    check('C2-6 一键导出全部存档为一个文件', bundle?.format === 'nanming-saves' && Object.keys(bundle.slots).length === Object.keys(saves).length, f2?.suggestedFilename());
    await oldCtx.close();
    const newCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const np = await newCtx.newPage(); watchGoogle(np);
    np.on('pageerror', e => errors.push('[新站] ' + e.message));
    await np.goto(`http://127.0.0.1:${PORT}/`);
    await np.waitForSelector('#btn-import', { timeout: 8000 });
    check('C2-6 新站起初没有存档', !(await np.locator('#btn-continue').first().isVisible().catch(() => false)));
    const chooser = np.waitForEvent('filechooser', { timeout: 5000 });
    await np.click('#btn-import');
    if (f2) { await (await chooser).setFiles(bundlePath); await np.waitForTimeout(600); }
    check('C2-6 新站“导入存档”后标题页出现“继续”', await np.locator('#btn-continue').first().isVisible().catch(() => false), await np.locator('#toast').first().innerText().catch(() => ''));
    await newCtx.close();
  }
} catch (e) {
  fail++;
  console.log('  ✗ 测试异常：' + e.message);
  await page.screenshot({ path: `${OUT}/e2e-fail.png` }).catch(() => {});
}
try { await newGameCheck(); } catch (e) { fail++; console.log('  ✗ 开新局保留旧局检查异常：' + e.message); }
/* 玩家实测（2026-12-05、2026-12-06）：资源没到齐就停在第一屏；标题页一出现即可直接玩 */
try {
  const lctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const lp = await lctx.newPage();
  // 地形压住 4 秒：这期间只该有第一屏，不该提前露出标题页
  await lp.route('**/relief*.webp', async r => { await new Promise(x => setTimeout(x, 4000)); await r.continue().catch(() => {}); });
  await lp.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
  await lp.waitForSelector('#boot-note', { timeout: 20000 });
  await lp.waitForTimeout(1200);
  const early = await lp.evaluate(() => ({ boot: !!document.querySelector('#boot'), title: !!document.querySelector('#title .title-in'), relief: !!window.NM?.map?.reliefReady }));
  check('资源未到齐时停在第一屏，不提前给标题页', early.boot && !early.title && !early.relief, JSON.stringify(early));
  await lp.waitForSelector('#btn-new', { timeout: 25000 });
  check('标题页一出现「开始」就可点，资源已到齐、第一屏已撤', await lp.evaluate(() => !document.querySelector('#btn-new').disabled && !!window.NM?.map?.reliefReady && !document.querySelector('#load-bar') && !document.querySelector('#boot')));
  await lctx.close();
} catch (e) { fail++; console.log('  ✗ 开始按钮置灰检查异常：' + e.message); }
/* 选势力页经「整理存档 → 读取」直接进对局：背景隔离必须撤掉，否则整屏点不动（2026-12-06 代码审查 2.2） */
try {
  const c = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await c.newPage();
  p.on('pageerror', e => errors.push('[整理存档页] ' + e.message));
  await p.goto(`http://127.0.0.1:${PORT}/`);
  await p.waitForSelector('#btn-new', { timeout: 25000 });
  // 自动档＋三个手动栏都占满，逼出「存档栏已满 → 整理存档」这条路
  await p.evaluate(() => { const st = NM_presets.createGame('hongguang'); for (const k of ['auto', '1', '2', '3']) NM.kv.set('slot:' + k, JSON.stringify({ format: 'nanming-save', version: 1, savedAt: new Date().toISOString(), label: '占位 ' + k, state: st })); });
  await p.reload(); await p.waitForSelector('#btn-new', { timeout: 25000 });
  await p.click('#btn-new');
  await p.waitForSelector('#pick-go', { timeout: 8000 });
  await p.click('.pcard'); await p.click('#pick-go');
  await p.waitForSelector('#newgame-manage', { timeout: 8000 });
  await p.click('#newgame-manage');
  await p.waitForSelector('[data-load="1"]', { state: 'visible' });
  await p.click('[data-load="1"]');
  await p.waitForTimeout(1200);
  const st = await p.evaluate(() => ({
    pick: !!document.querySelector('#pick'),
    inert: [...document.querySelector('#app').children].filter(e => e.hasAttribute('inert')).map(e => e.id || e.className),
    inGame: !!NM.s,
  }));
  // 顶栏按钮真点得动才算好了
  await p.click('#btn-menu', { timeout: 4000 });
  const menuOpen = await p.evaluate(() => !document.querySelector('#menu').classList.contains('hidden'));
  check('整理存档后读取进对局：选势力页已撤、背景可点', st.inGame && !st.pick && st.inert.length === 0 && menuOpen, JSON.stringify(st));
  await c.close();
} catch (e) { fail++; console.log('  ✗ 整理存档后卡死检查异常：' + e.message); }

/* 资源取不到（404／断网）：第一屏说清哪一项没成就放行，标题页不再重等一轮（2026-12-06 代码审查 2.4） */
try {
  const c = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await c.newPage();
  p.on('pageerror', e => errors.push('[资源失败页] ' + e.message));
  await p.route('**/relief*.webp', r => r.abort());
  const t0 = Date.now();
  await p.goto(`http://127.0.0.1:${PORT}/`);
  await p.waitForSelector('#btn-new', { timeout: 20000 });
  const ms = Date.now() - t0;
  const st = await p.evaluate(() => ({ disabled: document.querySelector('#btn-new').disabled, bar: !!document.querySelector('#load-bar'), failed: !!window.NM?.map?.reliefFailed }));
  check('地形取不到：立刻放行且可直接玩，不再等第二轮 15 秒', !st.disabled && !st.bar && st.failed && ms < 8000, `${ms}ms ${JSON.stringify(st)}`);
  await c.close();
} catch (e) { fail++; console.log('  ✗ 资源失败放行检查异常：' + e.message); }

/* 开局八步的后四步（2026-12-06 主创要求扩步）：军队 → 出征 → 外交 → 人物与在途 */
try {
  const c = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await c.newPage();
  p.on('pageerror', e => errors.push('[八步页] ' + e.message));
  await p.goto(`http://127.0.0.1:${PORT}/`);
  await p.waitForSelector('#btn-new', { timeout: 25000 });
  await p.evaluate(() => NM.start(NM_presets.createGame('hongguang'), false));
  await p.waitForTimeout(700);
  await p.evaluate(() => { NM.hintStep = 4; NM.showHint(); });
  const aid = await p.evaluate(() => Object.values(NM.s.armies).find(a => a.faction === NM.s.player)?.id ?? null);
  await p.evaluate(id => NM.selectArmy(id), aid);
  await p.waitForTimeout(250);
  check('开局第五步：查看军队即过', await p.evaluate(() => NM.hintStep === 5), await p.evaluate(() => NM.hintStep));
  await p.evaluate(id => NM.addOrder({ id: NM.newOrderId(), kind: 'army', army: id, order: { kind: 'hold' } }), aid);
  await p.waitForTimeout(250);
  check('开局第六步：给军队下令即过', await p.evaluate(() => NM.hintStep === 6), await p.evaluate(() => NM.hintStep));
  await p.evaluate(() => NM.openDiplomacy()); await p.waitForTimeout(350);
  check('开局第七步：打开外交即过', await p.evaluate(() => NM.hintStep === 7), await p.evaluate(() => NM.hintStep));
  await p.evaluate(() => { NM.closeModal(); NM.openTransit(); }); await p.waitForTimeout(400);
  check('开局第八步：人物或在途开其一即完成，记为上手', await p.evaluate(() => {
    const t = JSON.parse(localStorage.getItem('nanming:onboard') || '{}').tut;
    return NM.hintStep === 9 && t?.step === 8;
  }), await p.evaluate(() => localStorage.getItem('nanming:onboard')));
  await c.close();
} catch (e) { fail++; console.log('  ✗ 开局八步后四步检查异常：' + e.message); }

/* 矮桌面窗口与大字号（2026-12-06 独立复核 5.1／5.4）：弹窗整块在视口内，底栏主按钮点得着 */
try {
  for (const large of [false, true]) {
    const c = await browser.newContext({ viewport: { width: 1280, height: 600 } });
    const p = await c.newPage();
    p.on('pageerror', e => errors.push('[矮窗页] ' + e.message));
    await p.addInitScript(l => { try { localStorage.clear(); localStorage.setItem('nanming:onboard', JSON.stringify({ v: 1, prologue: 'seen' })); if (l) localStorage.setItem('nanming:settings', JSON.stringify({ font: 'large' })); } catch { /* */ } }, large);
    await p.goto(`http://127.0.0.1:${PORT}/`);
    await p.waitForSelector('#btn-new', { timeout: 25000 });
    await p.evaluate(() => NM.start(NM_presets.createGame('hongguang'), false));
    await p.waitForTimeout(700);
    const tag = large ? '1280×600 大字号' : '1280×600';
    for (const [name, fn] of [['方针', () => NM.formPolicy('nanjing')], ['出兵选将', () => NM.formRaise('nanjing')], ['撤离', () => NM.formEvacuate('nanjing')], ['任命主官', () => NM.formAppoint('nanjing')], ['人物名册', () => NM.openChars('mine')], ['人物档案', () => NM.openChar(Object.keys(NM.s.chars)[0])]]) {
      await p.evaluate(fn); await p.waitForTimeout(1200);
      const m = await p.evaluate(() => {
        const d = document.querySelector('#modal .dialog'); if (!d) return null;
        const r = d.getBoundingClientRect(), db = d.querySelector('.db'), df = d.querySelector('.df');
        const btn = df?.querySelector('.btn.primary') ?? df?.querySelector('.btn');
        const q = btn?.getBoundingClientRect();
        const t = q ? document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2) : null;
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), ih: innerHeight, iw: innerWidth,
          btnOk: !!btn && (btn.contains(t) || t === btn), scrolls: !!db && /auto|scroll/.test(getComputedStyle(db).overflowY) };
      });
      check(`${tag} ${name}：整块在视口内、底栏主按钮点得着`, !!m && m.top >= -1 && m.bottom <= m.ih + 1 && m.left >= -1 && m.right <= m.iw + 1 && m.btnOk, JSON.stringify(m));
      await p.evaluate(() => NM.closeModal()); await p.waitForTimeout(150);
    }
    await c.close();
  }
} catch (e) { fail++; console.log('  ✗ 矮桌面弹窗检查异常：' + e.message); }

/* 启动加载（2026-12-06 主创要求）：全部资源在第一屏等完，短内容自动轮播不给按钮，标题页出来即可直接玩 */
async function loadNoteCheck(reduced) {
  const c = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await c.newPage();
  p.on('pageerror', e => errors.push('[加载内容页] ' + e.message));
  await p.addInitScript(r => { try { localStorage.clear(); localStorage.setItem('nanming:motion', r ? 'reduced' : 'full'); } catch { /* */ } }, reduced);
  // 地形压住 11 秒，模拟慢速网络下的等待
  await p.route('**/relief*.webp', async route => { await new Promise(r => setTimeout(r, 11000)); await route.continue().catch(() => {}); });
  await p.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#boot-note', { timeout: 20000 });
  const tag = reduced ? '简化演出' : '慢网';
  const first = await p.getAttribute('#boot-note', 'data-note');
  check(`方案 5.3 ${tag}：首条与内联启动画面同一条`, first === 'n-jiashen', first);
  check(`${tag}：不给「换一条」按钮，只自动轮播`, await p.evaluate(() => !document.querySelector('#boot-note button, #load-note-next')));
  check(`方案 5.4 ${tag}：步骤用作品说法，无障碍里留技术含义`, await p.evaluate(() => {
    const t = document.querySelector('#boot i');
    return /展开舆图|翻检旧档|备妥笔墨|描定江海|晕染山川/.test(document.querySelector('#boot small').textContent) && /（(程序|存档|字体|海岸数据|地形图)）/.test(t.getAttribute('aria-label'));
  }));
  check(`${tag}：加载中标题页还不出现（资源都在第一屏等完）`, await p.evaluate(() => !document.querySelector('#title .title-in') && !!document.querySelector('#boot')));
  // 定时轮播（2026-12-06 主创要求：2.6 秒一条，与实际加载进度无关）
  const seen = [first];
  for (let k = 0; k < 4; k++) { await p.waitForTimeout(2700); const id = await p.getAttribute('#boot-note', 'data-note'); if (id && seen[seen.length - 1] !== id) seen.push(id); }
  const later = seen[seen.length - 1];
  if (reduced) check('方案 5.3 减少动态效果：不自动轮播', later === first, later);
  else {
    check('方案 5.3 按定时自动淡切，约每 2.6 秒一条', seen.length >= 4, seen.join(' → '));
    check('方案 5.3 轮播不重复', new Set(seen).size === seen.length, seen.join(' → '));
  }
  // 资源到齐后标题页才出来：没有第二张加载卡，「开始」立即可点
  await p.waitForSelector('#title .title-in', { timeout: 25000 });
  check(`${tag}：标题页不再有加载卡，出来即可直接玩`, await p.evaluate(() => !document.querySelector('#load-bar') && !document.querySelector('#boot') && !document.querySelector('#btn-new').disabled));
  await c.close();
}
try { await loadNoteCheck(false); } catch (e) { fail++; console.log('  ✗ 加载短内容检查异常：' + e.message); }
try { await loadNoteCheck(true); } catch (e) { fail++; console.log('  ✗ 加载短内容（简化演出）检查异常：' + e.message); }
/* 首屏内联画面（2026-12-06 真机反馈）：竖屏手机带地址栏时也要整块看得见；短内容在顶、进度在底并且真的往前走
 * （同日主创反馈：短内容放底部会溢出） */
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 660 }, hasTouch: true, isMobile: true });
  const p = await c.newPage();
  p.on('pageerror', e => errors.push('[首屏页] ' + e.message));
  // 用 MutationObserver 记下步骤名的每一次变化：1/5 那一瞬可能被标题页接管，轮询会漏
  await p.addInitScript(() => {
    // 从文档解析起就盯住整棵树：DOMContentLoaded 在模块脚本之后才触发，挂那时已经错过 0/5
    window.__bootLabels = [];
    const push = () => { const el = document.querySelector('#boot small'); const t = el?.textContent;
      if (t && window.__bootLabels[window.__bootLabels.length - 1] !== t) window.__bootLabels.push(t); };
    new MutationObserver(push).observe(document, { childList: true, subtree: true, characterData: true });
  });
  await p.route('**/assets/index-*.js', async r => { await new Promise(x => setTimeout(x, 2200)); await r.continue().catch(() => {}); });
  await p.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'commit' });
  await p.waitForTimeout(600);
  const m = await p.evaluate(() => {
    const r = s => document.querySelector(s).getBoundingClientRect();
    const kids = [...document.querySelectorAll('#boot > *')];
    return { barTop: r('#boot > i').top, noteBottom: r('#boot-note').bottom, noteScroll: document.querySelector('#boot-note').scrollHeight > document.querySelector('#boot-note').clientHeight + 1, label: document.querySelector('#boot > small').textContent,
      fill: parseFloat(getComputedStyle(document.querySelector('#boot em')).width), sheen: getComputedStyle(document.querySelector('#boot > i'), '::after').animationName,
      off: kids.filter(e => { const q = e.getBoundingClientRect(); return q.bottom > innerHeight + 0.5 || q.top < -0.5; }).map(e => e.id || e.tagName) };
  });
  check('首屏内联：短内容在顶、进度条在底，短内容不被裁、整块在屏内', m.noteBottom < m.barTop && !m.noteScroll && m.off.length === 0, JSON.stringify(m));
  check('首屏内联：有扫光看得出在动，起点不是假百分比', m.sheen === 'nm-boot' && m.fill > 0 && /0\/5/.test(m.label), JSON.stringify(m));
  await p.waitForSelector('#title .title-in', { timeout: 20000 });
  const labels = await p.evaluate(() => window.__bootLabels ?? []);
  const nums = labels.map(x => Number((x.match(/(\d)\/5/) ?? [])[1] ?? -1)).filter(n => n >= 0);
  check('首屏内联：程序到位后进度真的往前走（0/5 → 1/5，不倒退）', nums.includes(0) && nums.includes(1) && nums.every((n, i) => i === 0 || n >= nums[i - 1]), labels.join(' → '));
  await c.close();
} catch (e) { fail++; console.log('  ✗ 首屏内联画面检查异常：' + e.message); }
/* 方案 8.1：空过首月改看都城钱粮来由，可继续但不算闭环；玩法里可重开本局教学 */
try {
  const c = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await c.newPage();
  p.on('pageerror', e => errors.push('[教学页] ' + e.message));
  await p.goto(`http://127.0.0.1:${PORT}/`);
  await p.evaluate(() => { try { localStorage.clear(); localStorage.setItem('nanming:motion', 'reduced'); localStorage.setItem('nanming:news', 'major'); localStorage.setItem('nanming:onboard', JSON.stringify({ v: 1, prologue: 'seen' })); } catch { /* */ } });
  await p.reload(); await p.waitForSelector('#btn-new');
  await p.waitForFunction(() => !document.querySelector('#btn-new').disabled, null, { timeout: 20000 });
  await p.click('#btn-new'); await p.waitForTimeout(400);
  await p.click('#pick-hongguang'); await p.click('#pick-go'); await p.waitForSelector('#intro-go');
  await p.click('#intro-go'); await p.waitForTimeout(600);
  await p.evaluate(() => { NM.autoBattle = true; });
  check('方案 8.1 新开局从第一步教起', (await p.locator('#hint').innerText()).includes('开局八步') && await p.evaluate(() => NM.hintStep === 0));
  await skipMonth(p);   // 空过首月：一道命令也不下
  await p.waitForTimeout(600);
  const hintText = await p.locator('#hint').innerText();
  check('方案 8.1 空过首月：第四步改看都城钱粮来由', hintText.includes('看都城钱粮来由') && await p.evaluate(() => NM.hintStep === 3 && NM.hintHit === null), hintText);
  await p.evaluate(() => { NM.selectNode(NM.s.factions[NM.s.player].capital); });
  await p.waitForTimeout(300);
  await p.click('#tab-ledger'); await p.waitForTimeout(400);
  check('方案 8.1 读了账目可继续，但不宣称完成首令闭环', await p.evaluate(() => { const t = JSON.parse(localStorage.getItem('nanming:onboard') || '{}').tut; return NM.hintStep === 4 && t?.step === 4 && t?.loop === false; }), await p.evaluate(() => localStorage.getItem('nanming:onboard')));
  await p.click('#btn-menu'); await p.waitForTimeout(200);
  await p.click('#btn-help'); await p.waitForSelector('#about-reteach');
  await p.click('#about-reteach'); await p.waitForTimeout(500);
  check('方案 4.2 玩法里重开本局教学：回到第一步，局势不动', await p.evaluate(() => NM.hintStep === 0 && NM.s.turn === 1 && !document.querySelector('#hint').classList.contains('hidden')));
  await c.close();
} catch (e) { fail++; console.log('  ✗ 空过首月与重开教学检查异常：' + e.message); }
/* 方案 4.2、4.3：跳过也记为已看过；标题页「玩法」可重看入幕，重看不改状态、不开新局 */
try {
  const c = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await c.newPage();
  p.on('pageerror', e => errors.push('[重看入幕页] ' + e.message));
  await p.goto(`http://127.0.0.1:${PORT}/`);
  await p.evaluate(() => { try { localStorage.clear(); localStorage.setItem('nanming:motion', 'reduced'); } catch { /* */ } });
  await p.reload(); await p.waitForSelector('#btn-new');
  await p.waitForFunction(() => !document.querySelector('#btn-new').disabled, null, { timeout: 20000 });
  await p.click('#btn-new'); await p.waitForSelector('#prologue');
  await p.click('#pl-skip'); await p.waitForTimeout(400);
  check('方案 4.3 跳过背景也进择一方，并记为已看过', (await p.locator('#pick').isVisible()) && await p.evaluate(() => JSON.parse(localStorage.getItem('nanming:onboard') || '{}').prologue === 'skipped'));
  await p.click('#pick-back'); await p.waitForTimeout(400);
  await p.click('#btn-new'); await p.waitForTimeout(400);
  check('方案 4.2 已看过的人再开始不重播序章', !(await p.locator('#prologue').isVisible()) && (await p.locator('#pick').isVisible()));
  await p.click('#pick-back'); await p.waitForTimeout(400);
  await p.click('#btn-about'); await p.waitForSelector('#about-prologue');
  await p.click('#about-prologue'); await p.waitForSelector('#prologue');
  for (let k = 0; k < 5; k++) await p.click('#pl-next');
  check('方案 4.2 玩法里可重看入幕，末钮写「返回玩法」', (await p.locator('#pl-next').innerText()).includes('返回玩法'));
  await p.click('#pl-next'); await p.waitForTimeout(500);
  check('重看结束回到玩法，不改“已看过”、不开新局', (await p.locator('#about-prologue').isVisible()) && await p.evaluate(() => JSON.parse(localStorage.getItem('nanming:onboard') || '{}').prologue === 'skipped' && !window.NM.s));
  await c.close();
} catch (e) { fail++; console.log('  ✗ 跳过与重看入幕检查异常：' + e.message); }
/* D4（2026-12-05 审查）：画布取不到上下文时，不能留一张永远转的「载入中」 */
try {
  const bctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const bp = await bctx.newPage();
  await bp.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
  await bp.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
  await bp.waitForSelector('#boot .boot-fail', { timeout: 20000 }).catch(() => {});
  const failBox = await bp.locator('#boot .boot-fail').isVisible().catch(() => false);
  const words = failBox ? await bp.locator('#boot .boot-fail').innerText() : '';
  check('D4 画布不可用：给载入失败卡而不是永远「载入中」', failBox && /没能|太久/.test(words), words.slice(0, 80));
  check('D4 载入失败卡有「再试一次」', await bp.locator('#boot .boot-fail button').isVisible().catch(() => false));
  await bctx.close();
} catch (e) { fail++; console.log('  ✗ D4 启动兜底检查异常：' + e.message); }
// 离线检查放最后：WebKit 下靠关掉本地服务器模拟断网，之后的检查都连不上
if (!process.env.NM_E2E_SAVE_ONLY) try { await offlineCheck(); } catch (e) { fail++; console.log('  ✗ 离线检查异常：' + e.message); }
// A9（2026-12-05 审查）：关页、切后台要把排队的双写发出去
try {
  const n = await page.evaluate(() => {
    if (!window.NM?.kv) return -1;
    const kv = NM.kv, raw = kv.flush?.bind(kv);
    let hits = 0;
    kv.flush = () => { hits++; return raw ? raw() : Promise.resolve(); };
    window.dispatchEvent(new Event('pagehide'));
    document.dispatchEvent(new Event('visibilitychange'));
    kv.flush = raw;
    return hits;
  });
  if (n >= 0) check('A9 关页前 flush 排队写入', n >= 1, n);
} catch (e) { fail++; console.log('  ✗ A9 flush 检查异常：' + e.message); }
check('C-V1 全程没有请求 Google 域名', googleReqs.length === 0, googleReqs.slice(0, 3).join(' | '));
check('C-V1 构建产物里没有 Google 域名', !fs.readdirSync('dist', { recursive: true }).some(f => /\.(html|js|css|webmanifest)$/.test(f) && /fonts\.(googleapis|gstatic)\.com/.test(fs.readFileSync('dist/' + f, 'utf8'))));
check('全程没有页面错误', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`\n通过 ${pass}，失败 ${fail}`);
await browser.close();
if (!serverDown) server.close();
process.exit(fail ? 1 : 0);
