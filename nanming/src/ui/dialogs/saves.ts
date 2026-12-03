/* 存档：槽位、自动存档、导出、存储不可用的提醒 */
import type { GameState } from '../../core/types';
import { h, $ } from '../dom';
import gsap from 'gsap';
import { dateLabel, shortDate } from '../../core/calendar';
import { POLITIES } from '../../data/factions';
import { saveTo, loadFrom, serialize, deserialize, SLOTS, type Slot } from '../../core/save';
import type { App } from '../app';
import { ic } from '../common';

/** 本次打开是否已申请过持久存储 */
let persistAsked = false;

export const savesDialog = {
  openSaves(this: App, fromTitle: boolean) {
    const rows: HTMLElement[] = [];
    for (const slot of SLOTS.filter(x => x !== 'sample' || loadFrom(this.kv, 'sample'))) {
      const f = loadFrom(this.kv, slot);
      rows.push(h('div', { class: 'slot' }, ic(slot === 'auto' ? 'auto' : 'save'), h('div', { class: 'nm' }, h('b', null, slot === 'auto' ? '自动存档' : slot === 'sample' ? '样稿续档' : `存档 ${slot}`), h('small', null, f ? `${f.label} · ${new Date(f.savedAt).toLocaleString('zh-CN')}` : '空')),
        !fromTitle && slot !== 'auto' && slot !== 'sample' && this.s ? h('button', { class: 'mini', 'data-save': slot, onclick: () => this.saveSlot(slot as Slot) }, ic('save'), '存入') : null,
        f ? h('button', { class: 'mini', 'data-load': slot, onclick: () => { this.closeModal(); this.start(f.state, false); this.toast('已读取：' + f.label, 'load'); } }, ic('load'), '读取') : null));
    }
    const file = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, onchange: async (e: Event) => {
      const fl = (e.target as HTMLInputElement).files?.[0]; if (!fl) return;
      try { const f = deserialize(await fl.text()); this.closeModal(); this.start(f.state, false); this.toast('已导入：' + f.label, 'load'); } catch (err) { this.toast('导入失败：' + (err as Error).message, 'close'); }
    } }) as HTMLInputElement;
    // 本月已排而未执行的命令不随档保存：存入、导出之前就说清
    const pending = !fromTitle && this.s && this.orders.length ? h('div', { class: 'save-note warn' }, ic('info'), `本月已排 ${this.orders.length} 道命令尚未执行，存档只记月初局势；读回时需重下。`) : null;
    this.modal('save', '存档', '月与月之间存档 · 跨月行动照常保存', [...(pending ? [pending] : []), ...rows, file], [
      ...(this.s && !fromTitle ? [{ label: '导出', icon: 'transfer', onclick: () => { this.exportSave(); return false; } }] : []),
      { label: '导入', icon: 'load', onclick: () => { file.click(); return false; } },
      { label: '关闭', icon: 'close', onclick: () => {} },
    ]);
  },

  /* ================= 存读档 ================= */
  saveLabel(this: App, s: GameState) { return `${s.factions[s.player].short} · ${dateLabel(POLITIES[s.factions[s.player].polity], s.turn)}`; },

  saveSlot(this: App, slot: Slot) {
    if (this.resolving) return;
    if (this.orders.length) this.toast('本月未结束的命令不会存入', 'info');
    if (!saveTo(this.kv, slot, this.s!, this.saveLabel(this.s!))) { this.saveFailed(`存档 ${slot}`); return; }
    this.closeModal();
    this.openSaves(false);
    this.afterSave(slot, `存档 ${slot}`, () => { if (this.kv.volatile) this.volatileWarn(); else this.toast(`已存入存档 ${slot}`, 'save'); });
  },

  /** 写入落定后再报结果：双写存储两处都没留住时报未保存（旧档未动）；首次留住时申请持久存储（C2-2） */
  afterSave(this: App, slot: Slot, what: string, ok: () => void) {
    const kv = this.kv;
    if (!kv.settle) { ok(); return; }
    void kv.settle('slot:' + slot).then(good => {
      if (!good) { this.saveFailed(what); if ($('#modal .slot')) { this.closeModal(); this.openSaves(false); } return; }
      ok();
      if (!persistAsked && !kv.volatile) { persistAsked = true; void import('../persist').then(m => m.requestPersist(kv)).catch(() => {}); }
    });
  },

  autoSave(this: App) {
    if (!this.s) return;
    // 样稿、试玩另存一档，不覆盖正篇的自动存档
    const slot: Slot = this.s.scenario === 'full' ? 'auto' : 'sample';
    if (!saveTo(this.kv, slot, this.s, this.saveLabel(this.s))) this.saveFailed('自动存档');
    else this.afterSave(slot, '自动存档', () => { if (this.kv.volatile && !this.warnedVolatile) this.volatileWarn(); });
  },

  /** 浏览器不许本地存储（隐私模式等）：存档只在这次打开期间有效 */
  volatileWarn(this: App) {
    this.warnedVolatile = true;
    const el = h('div', { class: 'hud warn', id: 'save-fail', style: { pointerEvents: 'auto' } }, ic('info'),
      '此浏览器不允许本地存储，存档只在本次打开期间有效，刷新或关闭即失。要留档请导出为文件。',
      h('button', { class: 'mini', id: 'save-fail-export', onclick: () => { this.exportSave(); el.remove(); } }, ic('transfer'), '导出为文件'),
      h('button', { class: 'mini', onclick: () => el.remove() }, '知道了'));
    $('#save-fail')?.remove();
    $('#toast').append(el);
    gsap.from(el, { y: -16, opacity: 0, duration: 0.3 });
  },

  /** 写入失败：旧档保留，提示本次未保存，给出导出文件的入口 */
  saveFailed(this: App, what: string) {
    const el = h('div', { class: 'hud warn', id: 'save-fail', style: { pointerEvents: 'auto' } }, ic('close'),
      `${what}未能保存（浏览器存储已满或被禁用），原有存档未改动。`,
      h('button', { class: 'mini', id: 'save-fail-export', onclick: () => { this.exportSave(); el.remove(); } }, ic('transfer'), '导出为文件'),
      h('button', { class: 'mini', onclick: () => el.remove() }, '知道了'));
    $('#save-fail')?.remove();
    $('#toast').append(el);
    gsap.from(el, { y: -16, opacity: 0, duration: 0.3 });
  },

  exportSave(this: App) {
    const blob = new Blob([serialize(this.s!, this.saveLabel(this.s!))], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `南明存档-${shortDate(this.s!.turn)}.json` }) as HTMLAnchorElement;
    document.body.append(a); a.click(); a.remove();
  },
};
