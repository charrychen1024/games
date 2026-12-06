/* 存档：槽位、自动存档、导出、存储不可用的提醒 */
import type { GameState } from '../../core/types';
import { h, $ } from '../dom';
import gsap from 'gsap';
import { dateLabel, shortDate } from '../../core/calendar';
import { polityOf } from '../../core/regime';
import { saveTo, loadFrom, serialize, SLOTS, removeManualSettled, type Slot } from '../../core/save';
import { bundleSaves, importSaveText, bundleSlots } from '../storage';
import { versionLabel } from '../version';
import type { App } from '../app';
import { ic } from '../common';

function download(name: string, text: string) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name }) as HTMLAnchorElement;
  document.body.append(a); a.click(); a.remove();
}

/** 本次打开是否已申请过持久存储 */
let persistAsked = false;

/** 这一栏原有的一局是否会被换掉（2026-12-06 复核 P1-4）：标签一样也可能是另一局（同势力同月份、不同种子或不同势力），
 *  只比标签会漏问。同一局续存不问。 */
export function needsOverwriteConfirm(old: { label: string; state: GameState }, s: GameState, _label?: string): boolean {
  // 只看是不是同一局（种子＋所扮势力）；标签含年月，同一局隔月续存不该每次都问（2026-12-06 代码审查 M2）
  return !(old.state.seed === s.seed && old.state.player === s.player);
}

export const savesDialog = {
  openSaves(this: App, fromTitle: boolean) {
    const rows: HTMLElement[] = [];
    for (const slot of SLOTS.filter(x => x !== 'sample' || loadFrom(this.kv, 'sample'))) {
      const f = loadFrom(this.kv, slot);
      // 有原文却读不出：显示「损坏」并给删除入口，否则三栏皆损坏时「保留旧局」永远腾不出栏（2026-12-05 审查）
      const broken = !f && !!this.kv.get('slot:' + slot);
      rows.push(h('div', { class: 'slot' }, ic(slot === 'auto' ? 'auto' : 'save'), h('div', { class: 'nm' }, h('b', null, slot === 'auto' ? '自动存档' : slot === 'sample' ? '样稿续档' : `存档 ${slot}`), h('small', null, f ? `${f.label} · ${new Date(f.savedAt).toLocaleString('zh-CN')}` : broken ? '存档损坏，读不出（可删除，或导出留底另机抢救）' : '空')),
        !fromTitle && slot !== 'auto' && slot !== 'sample' && this.s ? h('button', { class: 'mini', 'data-save': slot, onclick: () => this.saveSlot(slot as Slot) }, ic('save'), '存入') : null,
        f ? h('button', { class: 'mini', 'data-load': slot, onclick: () => { this.closeModal(); this.start(f.state, false); this.toast('已读取：' + f.label, 'load'); } }, ic('load'), '读取') : null,
        (f || broken) && slot !== 'auto' && slot !== 'sample' ? h('button', { class: 'mini', 'data-delete': slot, onclick: () => this.confirmDeleteSlot(slot as Slot, fromTitle) }, ic('close'), '删除') : null));
    }
    // 被进度倒退的写入顶掉的旧局副本：给一条真能找回进度的路（并发标签页、误覆盖）
    for (const slot of SLOTS) {
      const key = `slot:${slot}:prev`;
      const raw = this.kv.get(key);
      if (!raw) continue;
      let f: ReturnType<typeof loadFrom> = null;
      try { f = loadFrom({ ...this.kv, get: k => (k === 'slot:' + slot ? raw : this.kv.get(k)) }, slot); } catch { /* 副本也损坏 */ }
      if (!f) continue;
      rows.push(h('div', { class: 'slot' }, ic('auto'), h('div', { class: 'nm' }, h('b', null, `${slot === 'auto' ? '自动存档' : `存档 ${slot}`} · 上一份`), h('small', null, `${f.label} · 被后来的进度顶掉时自动留底`)),
        h('button', { class: 'mini', 'data-load-prev': slot, onclick: () => { this.closeModal(); this.start(f!.state, false); this.toast('已找回：' + f!.label, 'load'); } }, ic('load'), '找回')));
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
    const raw = this.kv.get('slot:' + slot);
    if ((!f && !raw) || slot === 'auto' || slot === 'sample') return;
    this.modal('close', `删除存档 ${slot}？`, `只清空存档 ${slot}，自动存档与其他存档不动`, [
      h('div', { class: 'save-note warn' }, ic('info'), f ? f.label : '此栏存档已损坏，读不出内容'),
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

  // 用本局实际所奉政权（改元、继统后与顶栏一致），不用静态表（2026-12-05 审查）
  saveLabel(this: App, s: GameState) { return `${s.factions[s.player].short} · ${dateLabel(polityOf(s, s.factions[s.player].polity), s.turn)}`; },

  saveSlot(this: App, slot: Slot) {
    if (this.resolving) return;
    // 已占用的手动槽先问一句（与新局、导入、删除同强度）；旧份仍自动留底可「找回」（2026-12-05 UI 专项审查 P1-4）
    const old = loadFrom(this.kv, slot);
    if (old && slot !== 'auto' && slot !== 'sample') {
      const mine = this.saveLabel(this.s!);
      if (needsOverwriteConfirm(old, this.s!, mine)) {
        this.modal('save', `覆盖存档 ${slot}？`, '这一栏已有一局，覆盖后旧局留一份「上一份」可找回', [
          h('div', { class: 'save-note warn' }, ic('info'), `旧：${old.label}`),
          h('div', { class: 'save-note' }, ic('save'), `新：${mine}`),
        ], [
          { label: '取消', icon: 'exit', id: 'overwrite-cancel', onclick: () => { this.openSaves(false); return false; } },
          { label: '覆盖', icon: 'save', primary: true, id: 'overwrite-ok', onclick: () => { this.writeSlot(slot); return false; } },
        ]);
        return;
      }
    }
    this.writeSlot(slot);
  },

  /** 真正写入手动槽（覆盖确认之后） */
  writeSlot(this: App, slot: Slot) {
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
      // 这一栏原有进度被更早的局面顶掉（并发标签页等）：已留副本，告知玩家去哪找回
      if (kv.regressed?.includes('slot:' + slot)) this.toast(`${what}比旧局早，旧局已留底（存档窗「上一份」）`, 'info');
      // 数据库长期写不进（配额、隐私设置）：只写成了浏览器存储一份，须告知并劝导出（2026-12-05 审查 A9）
      if (kv.lastError && !this.warnedIdb) { this.warnedIdb = true; this.toast('本机数据库这几次没写成，存档只留在浏览器存储里；清理浏览数据会丢，建议导出为文件留底', 'info', 'alert'); }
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
      h('button', { class: 'mini', id: 'save-fail-export', onclick: () => { this.exportAny(); el.remove(); } }, ic('transfer'), '导出为文件'),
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

  /** 导入文件：全部存档的打包文件写回各槽；单个存档直接读入。
   *  会盖掉已有进度时先问一声，并给「先导出」的退路（2026-12-05 审查：导入零确认、失败仍报成功） */
  async importFile(this: App, fl: File) {
    let text: string;
    try { text = await fl.text(); } catch (err) { this.toast('导入失败：' + (err as Error).message, 'close'); return; }
    const list = bundleSlots(text);
    const clash = (list ?? []).filter(s => this.kv.get('slot:' + s));
    // 单档导入会写进自动栏（样稿写样稿栏）。标题页时 this.s 为空，原先就不问，
    // 直接顶掉自己玩了很久的那局且不留底（2026-12-06 代码审查 2.1）。改看目标槽里有没有东西。
    let target: Slot | null = null;
    if (!list) {
      try { target = JSON.parse(text)?.state?.scenario === 'full' ? 'sample' : 'auto'; } catch { target = 'auto'; }
      if (!this.kv.get('slot:' + target)) target = null;
    }
    const single = !list && (!!this.s || !!target);
    if (clash.length || single) {
      const what = clash.length ? `存档 ${clash.join('、')}` : target ? `自动存档（${loadFrom(this.kv, target)?.label ?? '已有的一局'}）` : '当前这一局';
      this.modal('close', '导入会覆盖已有进度', `${what}将被文件里的内容取代`, [
        h('div', { class: 'save-note warn' }, ic('info'), '建议先把现有存档导出留底，再导入。'),
      ], [
        { label: '先导出留底', icon: 'transfer', onclick: () => { this.exportAny(); return false; } },
        { label: '取消', icon: 'exit', onclick: () => { this.closeModal(); if (!this.s) this.showTitle(); return false; } },
        { label: '确认导入', icon: 'load', primary: true, id: 'import-ok', onclick: () => {
          const b = $('#import-ok') as HTMLButtonElement | null;
          if (b?.disabled) return false;
          if (b) b.disabled = true;
          void this.doImport(text);
          return false;
        } },
      ]);
      return;
    }
    await this.doImport(text);
  },

  /** 真正写回：逐槽等两处落定，失败如实报，不谎称已导入 */
  async doImport(this: App, text: string) {
    try {
      const r = await importSaveText(this.kv, text);
      this.closeModal();
      // 导入后立刻落盘：否则直接刷新会回到导入前的旧局（2026-12-05 UI 专项审查 P1-3）
      if (r.kind === 'single') {
        // 等两处落定再说「存好」（2026-12-06 复核 P1-3）：写不进就报失败，不再先成功后失败两张提示
        this.start(r.file.state, false);
        const slot: Slot = this.s!.scenario === 'full' ? 'auto' : 'sample';
        if (!saveTo(this.kv, slot, this.s!, this.saveLabel(this.s!))) {
          this.toast('已导入，但没能存好；刷新会回到导入前的局面，请先导出为文件', 'close', 'alert');
          this.saveFailed('导入后的自动存档'); return;
        }
        this.afterSave(slot, '导入后的自动存档', () => this.toast('已导入并存好：' + r.file.label, 'load'));
        return;
      }
      if (r.slots.length) this.toast(`已导入 ${r.slots.length} 份存档${r.failed.length ? `，${r.failed.length} 份未能写入或已损坏` : ''}`, 'load');
      else this.saveFailed(`导入的 ${r.failed.length} 份存档`);
      if (!this.s) this.showTitle();
    } catch (err) { this.toast('导入失败：' + (err as Error).message, 'close'); }
  },

  /** 选一个文件导入（标题页“导入存档”） */
  pickImport(this: App) {
    const file = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, onchange: async () => { const fl = file.files?.[0]; file.remove(); if (fl) await this.importFile(fl); } }) as HTMLInputElement;
    document.body.append(file); file.click();
  },
};
