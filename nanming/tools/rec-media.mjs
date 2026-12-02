/* 自媒体素材录屏（先 npm run build；需本机 ffmpeg）：node tools/rec-media.mjs → Docs/自媒体素材/音视频/*.mp4
 * 用 CDP 截屏流取帧，再按帧时间戳交给 ffmpeg 合成。 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { serve } from './serve.mjs';
import pw from './pw.mjs';
const OUT = 'Docs/自媒体素材/音视频';
const server = await serve(8253);
const browser = await pw.chromium.launch({ channel: 'chrome' }).catch(() => pw.chromium.launch());
for (const [kind, side, terrain, weather, name, ms] of [
  ['siege', 'att', 'plain', 'clear', '攻城实录', 20000],
  ['field', 'att', 'hills', 'clear', '野战实录', 16000],
  ['siege', 'def', 'plain', 'wind', '守城实录', 16000],
  ['naval', 'att', 'river', 'wind', '水战实录', 14000],
]) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.goto('http://127.0.0.1:8253/?sample', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { try { localStorage.setItem('nanming:hint', '9'); } catch {} });
  await page.waitForFunction(() => window.NM?.map?.reliefReady, null, { timeout: 20000 }).catch(() => {});
  await page.evaluate(() => NM.start(NM_presets.createGame('hongguang', 3), false));
  await page.waitForTimeout(600);
  page.evaluate(([k, s, t, w]) => NM_testBattle(k, s, t, w), [kind, side, terrain, weather]).catch(() => {});
  await page.waitForTimeout(2500);
  for (const sel of ['#def-hold', '#att-assault', '#form-go', '#all-assault']) if (await page.locator(sel).isVisible().catch(() => false)) await page.click(sel).catch(() => {});
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nm-rec-'));
  const frames = [];
  const cdp = await page.context().newCDPSession(page);
  cdp.on('Page.screencastFrame', async f => {
    const file = path.join(dir, `f${String(frames.length).padStart(5, '0')}.jpg`);
    fs.writeFileSync(file, Buffer.from(f.data, 'base64'));
    frames.push([file, f.metadata.timestamp]);
    await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: 1600, maxHeight: 900, everyNthFrame: 1 });
  await page.waitForTimeout(ms);
  await cdp.send('Page.stopScreencast');
  await page.close();
  const list = frames.map(([f, t], i) => `file '${f}'\nduration ${Math.max(0.01, ((frames[i + 1]?.[1] ?? t + 0.04) - t)).toFixed(3)}`).join('\n') + `\nfile '${frames.at(-1)[0]}'\n`;
  fs.writeFileSync(path.join(dir, 'list.txt'), list);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt'), '-vf', 'fps=30,scale=1600:-2,format=yuv420p', '-c:v', 'libx264', '-crf', '20', `${OUT}/${name}.mp4`]);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('rec', name, frames.length, 'frames');
}
await browser.close(); server.close();
