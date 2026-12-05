/* 存档：槽位、自动存档、导出、存储不可用的提醒 */
import type { GameState } from '../../core/types';
import { h, $ } from '../dom';
import gsap from 'gsap';
import { dateLabel, shortDate } from '../../core/calendar';
import { POLITIES } from '../../data/factions';
import { saveTo, loadFrom, serialize, SLOTS, removeManualSettled, type Slot } from '../../core/save';
import { bundleSaves, importSaveText } from '../storage';
import { versionLabel } from '../version';
import type { App } from '../app';
import { ic } from '../common';

function download(name: string, text: string) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name }) as HTMLAnchorElement;
  document.body.append(a); a.click(); a.remove();
}

/** 本次打开是否已申请过持久存储 */
let persistAsked = false;

export const savesDialog = {
  openSaves(this: App, fromTitle: boolean) {
    const rows: HTMLElement[] = [];
    for (const slot of SLOTS.filter(x => x !== 'sample' || loadFrom(this.kv, 'sample'))) {
      const f = loadFrom(this.kv, slot);
      rows.push(h('div', { class: 'slot' }, ic(slot === 'auto' ? 'auto' : 'save'), h('div', { class: 'nm' }, h('b', null, slot === 'auto' ? '自动存档' : slot === 'sample' ? '样稿续档' : `存档 ${slot}`), h('small', null, f ? `${f.label} · ${new Date(f.savedAt).toLocaleString('zh-CN')}` : '空')),
        !fromTitle && slot !== 'auto' && slot !== 'sample' && this.s ? h('button', { class: 'mini', 'data-save': slot, onclick: () => this.saveSlot(slot as Slot) }, ic('save'), '存入') : null,
        f ? h('button', { class: 'mini', 'data-load': slot, onclick: () => { this.closeModal(); this.start(f.state, false); this.toast('已读取：' + f.label, 'load'); } }, ic('load'), '读取') : null,
        f && slot !== 'auto' && slot !== 'sample' ? h('button', { class: 'mini', 'data-delete': slot, onclick: () => this.confirmDeleteSlot(slot as Slot, fromTitle) }, ic('close'), '删除') : null));
    }
    const file = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, onchange: async (e: Event) => {
      const fl = (e.target as HTMLInputElement).files?.[0]; if (!fl) return;
      await this.importFile(fl);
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
  confirmDeleteSlot(this: App, slot: Slot, fromTitle: boolean) {
    const f = loadFrom(this.kv, slot);
    if (!f || slot === 'auto' || slot === 'sample') return;
    this.modal('close', `删除存档 ${slot}？`, `只清空存档 ${slot}，自动存档与其他存档不动`, [
      h('div', { class: 'save-note warn' }, ic('info'), f.label),
    ], [
      { label: '取消', icon: 'exit', id: 'delete-slot-cancel', onclick: () => { this.openSaves(fromTitle); return false; } },
      { label: '确认删除', icon: 'close', primary: true, id: 'delete-slot-ok', onclick: () => {
        const button = $('#delete-slot-ok') as HTMLButtonElement | null;
        if (button?.disabled) return false;
        if (button) button.disabled = true;
        void removeManualSettled(this.kv, slot).then(good => {
          this.openSaves(fromTitle);
          if (good) this.toast(`已清空存档 ${slot}`, 'save');
          else this.toast(`删除存档 ${slot} 失败，原存档仍可读取`, 'close', 'alert');
        });
        return false;
      } },
    ]);
  },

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
    download(`南明存档-${shortDate(this.s!.turn)}.json`, serialize(this.s!, this.saveLabel(this.s!)));
  },

  /** 一键导出全部存档（自动档、三个栏位、样稿续档）为一个文件；换域名、出错时用（C2-6、C6-2） */
  exportAllSaves(this: App): boolean {
    const t = bundleSaves(this.kv, versionLabel());
    if (!t) { this.toast('还没有存档可导出', 'info'); return false; }
    download(`南明全部存档-${new Date().toISOString().slice(0, 10)}.json`, t);
    return true;
  },

  /** 出错提示卡的“导出存档”：对局中导出当前局势，标题页导出全部存档 */
  exportAny(this: App) { if (this.s && !this.resolving) this.exportSave(); else this.exportAllSaves(); },

  /** 导入文件：全部存档的打包文件写回各槽；单个存档直接读入 */
  async importFile(this: App, fl: File) {
    try {
      const r = importSaveText(this.kv, await fl.text());
      this.closeModal();
      if (r.kind === 'single') { this.start(r.file.state, false); this.toast('已导入：' + r.file.label, 'load'); return; }
      this.toast(`已导入 ${r.slots.length} 份存档${r.failed.length ? `，${r.failed.length} 份损坏未导入` : ''}`, 'load');
      if (!this.s) this.showTitle();
    } catch (err) { this.toast('导入失败：' + (err as Error).message, 'close'); }
  },

  /** 选一个文件导入（标题页“导入存档”） */
  pickImport(this: App) {
    const file = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, onchange: async () => { const fl = file.files?.[0]; file.remove(); if (fl) await this.importFile(fl); } }) as HTMLInputElement;
    document.body.append(file); file.click();
  },
};
