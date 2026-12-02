/* 自媒体素材截图（先 npm run build）：node tools/shot-media.mjs → Docs/自媒体素材/图片/ */
import { serve } from './serve.mjs';
import pw from './pw.mjs';
const OUT = process.env.SHOT_OUT ?? 'Docs/自媒体素材/图片';
const PORT = 8251;
const server = await serve(PORT);
const browser = await pw.chromium.launch({ channel: 'chrome' }).catch(() => pw.chromium.launch());
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.2 });
const errors = []; page.on('pageerror', e => errors.push(e.message));
const shot = async (n, w = 800) => { await page.waitForTimeout(w); await page.screenshot({ path: `${OUT}/${n}.png`, timeout: 90000 }); console.log('shot', n); };
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const tryStep = async (name, fn) => { if (ONLY && !ONLY.includes(name)) return; try { await fn(); } catch (e) { console.log('FAIL', name, String(e).slice(0, 160)); } };
const fresh = async (q = '') => {
  await page.goto(`http://127.0.0.1:${PORT}/${q}`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { try { localStorage.clear(); localStorage.setItem('nanming:hint', '9'); } catch {} });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.NM?.map?.reliefReady, null, { timeout: 20000 }).catch(() => {});
};
await fresh();
await tryStep('title', async () => { await page.evaluate(() => document.fonts.ready); await shot('01-标题页', 4000); });
await tryStep('pick', async () => { await page.click('#btn-new'); await shot('02-择一方', 1500); });
await tryStep('map', async () => {
  await page.evaluate(() => NM.start(NM_presets.createGame('hongguang', 3), false));
  await page.waitForTimeout(1200);
  await page.evaluate(() => { NM.closeModal?.(); NM.closePanel?.(); NM.map.focus('nanjing', 0.55); });
  await shot('03-全国地图-远景', 1500);
  await page.evaluate(() => NM.map.focus('nanjing', 1.6));
  await shot('04-江南近景-城郭', 1500);
  await page.evaluate(() => NM.selectNode('nanjing'));
  await shot('05-南京城池面板', 1200);
  await page.evaluate(() => { NM.closePanel(); NM.map.focus('nanjing', 0.8); NM.setLens('rel', false); });
  await shot('06-图层-敌我', 1200);
  await page.evaluate(() => NM.setLens('econ', false));
  await shot('07-图层-钱粮', 1200);
  await page.evaluate(() => NM.setLens('faction', false));
});
await tryStep('policy', async () => { await page.evaluate(() => NM.selectNode('nanjing')); await page.click('#act-policy'); await shot('08-方针手牌', 1000); await page.evaluate(() => NM.closeModal()); });
await tryStep('chars', async () => { await page.click('#btn-chars'); await shot('09-人物名册', 1000); await page.locator('#modal .rcard').nth(1).click(); await shot('10-人物档案', 1500); await page.evaluate(() => NM.closeModal()); });
await tryStep('diplo', async () => { await page.evaluate(() => NM.openDiplomacy()); await shot('11-外交诸家', 1200); await page.evaluate(() => NM.closeModal()); });
await tryStep('month', async () => {
  await page.click('#btn-next');
  let choice = false, news = false;
  for (let i = 0; i < 160; i++) {
    if (!choice && await page.locator('[data-choice]').first().isVisible().catch(() => false)) { await shot('12-史事抉择', 1200); choice = true; await page.click('[data-choice="0"]'); }
    if (await page.locator('#battle-auto').isVisible().catch(() => false)) await page.click('#battle-auto').catch(() => {});
    if (await page.locator('#battle-done').isVisible().catch(() => false)) await page.click('#battle-done').catch(() => {});
    if (!news && await page.locator('#news .nw-card').isVisible().catch(() => false)) { await shot('13-月末战报卡', 1400); news = true; }
    if (await page.locator('#news-skip').isVisible().catch(() => false) && news) { await page.click('#news-skip').catch(() => {}); }
    if (await page.locator('#month-summary').first().isVisible().catch(() => false)) { await shot('14-本月得失', 2200); break; }
    await page.waitForTimeout(200);
  }
});
for (const [kind, side, terrain, weather, name, wait] of [
  ['siege', 'att', 'plain', 'clear', '15-攻城-阵后望城门', 9000],
  ['siege', 'def', 'plain', 'wind', '16-守城-城头视角', 9000],
  ['field', 'att', 'hills', 'clear', '17-野战-水墨长卷', 7000],
  ['naval', 'att', 'river', 'wind', '18-水战', 7000],
]) {
  await tryStep(name, async () => {
    await fresh('?sample');
    await page.evaluate(() => NM.start(NM_presets.createGame('hongguang', 3), false));
    await page.waitForTimeout(800);
    page.evaluate(([k, s, t, w]) => NM_testBattle(k, s, t, w), [kind, side, terrain, weather]).catch(() => {});
    await page.waitForTimeout(2500);
    for (const sel of ['#def-hold', '#att-assault', '#form-go']) if (await page.locator(sel).isVisible().catch(() => false)) await page.click(sel).catch(() => {});
    if (await page.locator('#all-assault').isVisible().catch(() => false)) await page.click('#all-assault').catch(() => {});
    await shot(name, wait);
  });
}
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no errors');
await browser.close(); server.close();
