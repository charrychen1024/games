/* 设置面板与“关于”（规格 C6-1、C6-3、C6-4）：按需加载，不进首屏 JS。
 * 设置：画质、字号、战斗默认方式（prefs.ts），演出（motion.ts），声音与三条音量（audio.ts）。 */
import { h, clear } from '../dom';
import { click, isMuted, setMuted, getVolumes, setVolume, unlockAudio } from '../audio';
import { isReduced, setReducedMotion, reducedSystem } from '../motion';
import { loadPrefs, setPref, type Prefs } from '../prefs';
import { errorLog, errorText, copyText, ERR_KEY } from '../errors';
import { browserKV } from '../storage';
import { VERSION } from '../version';
import type { App } from '../app';
import { ic, VOL_NAME } from '../common';

/** 一行分段按钮：图标 + 短标签，当前项高亮 */
function seg<T extends string>(id: string, icon: string, label: string, opts: [T, string][], cur: T, pick: (v: T) => void, note?: string) {
  const row = h('div', { class: 'set-row', id: 'set-' + id }, h('div', { class: 'set-k' }, ic(icon), h('b', null, label), note ? h('small', null, note) : null));
  const box = h('div', { class: 'set-seg', role: 'radiogroup', 'aria-label': label });
  for (const [v, name] of opts) box.append(h('button', { class: 'set-b' + (v === cur ? ' on' : ''), id: `set-${id}-${v}`, role: 'radio', 'aria-checked': String(v === cur),
    onclick: () => { click(); pick(v); box.querySelectorAll('.set-b').forEach(b => { const on = b.id === `set-${id}-${v}`; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }); } }, name));
  row.append(box);
  return row;
}

export function openSettings(app: App) {
  const p: Prefs = loadPrefs();
  const vols = h('div', { class: 'set-vols' }, ...(['music', 'amb', 'sfx'] as const).map(k => h('label', { class: 'mvol' }, h('span', null, VOL_NAME[k]),
    h('input', { type: 'range', id: 'vol-' + k, min: 0, max: 100, value: Math.round(getVolumes()[k] * 100), 'aria-label': VOL_NAME[k] + '音量',
      oninput: (e: Event) => setVolume(k, +(e.target as HTMLInputElement).value / 100), onchange: () => { if (k === 'sfx') click(); } }))));
  app.sceneNext = null;
  app.modal('admin', '设置', '存在本机 · 与存档分开', [h('div', { class: 'set-list', id: 'settings' },
    seg('quality', 'map', '画质', [['standard', '标准'], ['eco', '节能']], p.quality, v => setPref('quality', v), '节能：静止不重画、像素倍率降低'),
    seg('font', 'report', '字号', [['normal', '标准'], ['large', '大']], p.font, v => setPref('font', v)),
    seg('battle', 'battle', '战斗', [['ask', '每次询问'], ['auto', '委任部将']], p.battle, v => { setPref('battle', v); app.autoBattle = v === 'auto'; }, '委任：部将代打，直接出结果'),
    seg('motion', 'play', '演出', [['full', '完整'], ['reduced', '简化']], isReduced() ? 'reduced' : 'full', v => setReducedMotion(v === 'reduced'), reducedSystem ? '系统已设“减少动态效果”' : '简化：不震屏、不飞镜'),
    seg('sound', isMuted() ? 'mute' : 'sound', '声音', [['on', '开'], ['off', '关']], isMuted() ? 'off' : 'on', v => { setMuted(v === 'off'); if (v !== 'off') unlockAudio(); }),
    vols)],
  [{ label: '关于', icon: 'info', id: 'btn-info', onclick: () => { openInfo(app); return false; } }, { label: '关闭', icon: 'close', primary: true, id: 'settings-ok', onclick: () => {} }]);
}

/** 关于：版本号、作者、错误记录（可复制、清空） */
export function openInfo(app: App) {
  const kv = browserKV();
  const list = h('div', { class: 'err-list', id: 'err-list' });
  const fill = () => {
    const log = errorLog(kv).slice().reverse();
    clear(list).append(...(log.length ? log.map(r => h('div', { class: 'err-row' }, h('b', null, r.msg), h('small', null, `${new Date(r.at).toLocaleString('zh-CN')} · ${r.ver}`))) : [h('small', { class: 'err-none' }, ic('ok'), '没有错误记录')]));
  };
  fill();
  const kvRow = (k: string, v: string, id?: string) => h('div', { class: 'info-kv' }, h('span', null, k), h('b', { id }, v));
  app.sceneNext = null;
  app.modal('info', '关于', '南明 · 甲申以后', [
    // 只留玩家关心的（2026-12-06 主创要求）：构建提交号与素材署名对玩家无意义，去掉。
    // 素材出处仍随站点发布在 CREDITS.md（许可要求），README 里有链接，只是不再占「关于」的版面。
    h('div', { class: 'info-box' }, kvRow('版本', VERSION, 'about-version'), kvRow('作者', '一尾小石斑')),
    // 作者联系方式（2026-12-06 主创提供）：邮箱、抖音与二维码，遇到问题好找人
    h('div', { class: 'author-card', id: 'about-author' },
      h('div', { class: 'ac-text' },
        h('b', null, '有事找作者'),
        h('small', null, '玩法疑问、发现的错处、想加的东西，都欢迎说一声；报错时可把下面的错误记录一并复制发来。'),
        h('a', { class: 'ac-line', id: 'about-mail', href: 'mailto:charrychen1024@gmail.com?subject=' + encodeURIComponent('《南明 · 甲申以后》反馈') }, ic('envoy'), h('span', null, 'charrychen1024@gmail.com')),
        // 抖音号只写出来、不做外链：个人主页链接因人而异，扫右边的码或按号搜索最稳
        h('div', { class: 'ac-line', id: 'about-douyin' }, ic('star'), h('span', null, '抖音：小小石斑 · 抖音号 29181200991'))),
      h('div', { class: 'ac-qr' },
        h('img', { src: 'author-qr.png', alt: '作者抖音二维码：小小石斑', width: '360', height: '360', loading: 'lazy', decoding: 'async' }),
        h('small', null, '抖音扫一扫'))),
    h('div', { class: 'set-k' }, ic('report'), h('b', null, '错误记录'), h('small', null, '最近 20 条 · 只存本机，反馈时可复制')),
    list],
  [{ label: '复制', icon: 'report', id: 'err-copy-all', onclick: () => { void copyText(errorText(errorLog(kv))).then(ok => app.toast(ok ? '已复制' : '复制失败', 'info')); return false; } },
    { label: '清空', icon: 'close', id: 'err-clear', onclick: () => { kv.remove(ERR_KEY); fill(); return false; } },
    { label: '关闭', icon: 'ok', primary: true, onclick: () => {} }]);
}
