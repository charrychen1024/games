/* 地图输入：拖动、滚轮、点选、右键出征与快捷键（A2 再改为意图驱动） */
import { $ } from '../dom';
import { marchRoute } from '../../core/military';
import { LENSES } from '../../render/lens';
import type { App } from '../app';

export const mapInput = {
  /* ================= 地图交互 ================= */
  bindMap(this: App, canvas: HTMLCanvasElement) {
    canvas.addEventListener('pointerdown', e => { if (e.button !== 0) return; this.drag = { x: e.clientX, y: e.clientY, moved: false }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', e => {
      if (!this.s) return;
      const r = canvas.getBoundingClientRect();
      if (this.drag) {
        const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
        if (this.drag.moved || Math.hypot(dx, dy) > 4) {
          this.drag.moved = true; canvas.classList.add('dragging');
          this.map.pan(dx, dy); this.drag.x = e.clientX; this.drag.y = e.clientY;
          this.hideTip();
          return;
        }
      }
      this.map.hoverAt(e.clientX - r.left, e.clientY - r.top);
      const p = this.map.pick(e.clientX - r.left, e.clientY - r.top);
      this.map.view.hover = p?.kind === 'node' ? p.id : null;
      if (this.map.view.targeting && p?.kind === 'node') {
        const a = this.s.armies[this.map.view.targeting.army];
        this.map.view.targeting.path = marchRoute(this.s, a, p.id).path;
      }
      this.showTip(p, e.clientX, e.clientY);
    });
    canvas.addEventListener('pointerup', e => {
      if (e.button !== 0) return;
      canvas.classList.remove('dragging');
      const d = this.drag; this.drag = null;
      if (d && d.moved) return;
      if (!this.s) return;
      const r = canvas.getBoundingClientRect();
      const p = this.map.pick(e.clientX - r.left, e.clientY - r.top);
      if (this.targetCb) {
        // 选目标中：点城即去；点敌军即截击；点本方另一军改选它；点空地取消
        if (p?.kind === 'node') { const cb = this.targetCb; this.endTarget(); cb(p.id); return; }
        if (p?.kind === 'army') {
          const o = this.s.armies[p.id];
          if (o && this.isMineOrVassal(o.faction)) { this.endTarget(); this.selectArmy(p.id); return; }
          if (o && this.targetArmy) { const cb = this.targetArmy; this.endTarget(); cb(p.id); return; }
          return;
        }
        this.endTarget(); this.toast('已取消', 'close');
        return;
      }
      if (!p) { this.closePanel(); return; }
      if (p.kind === 'node') this.selectNode(p.id); else this.selectArmy(p.id);
    });
    // 右键：选中军队时，右键点城即出征
    canvas.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (!this.s || this.resolving) return;
      const id = this.map.view.selectedArmy;
      const a = id ? this.s.armies[id] : null;
      const r = canvas.getBoundingClientRect();
      const p = this.map.pick(e.clientX - r.left, e.clientY - r.top);
      // 选目标中右键点空处：取消
      if (this.targetCb && !p) { this.endTarget(); this.toast('已取消', 'close'); return; }
      if (!a || !this.isMineOrVassal(a.faction)) return;
      const node = p?.kind === 'node' ? p.id : p?.kind === 'army' ? this.s.armies[p.id]?.location : null;
      if (node) { this.endTarget(); this.issueMarch(a.id, node); }
    });
    canvas.addEventListener('pointerleave', () => { this.hideTip(); this.map.view.hover = null; this.map.expand = null; });
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      this.map.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });
  },

  onKey(this: App, e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    // 战斗画面自有按键；战报卡播放时的 Esc 只收起战报，不连带关掉背后的面板
    if (!$('#battle').classList.contains('hidden') || (e.key === 'Escape' && $('#news') && !$('#news').classList.contains('hidden'))) return;
    const modalOpen = !$('#modal').classList.contains('hidden');
    if (e.key === 'Tab') {
      // 焦点困在最上层的窗口里，不落到背后的地图与城池面板
      const layer = modalOpen ? $('#modal') : !$('#menu').classList.contains('hidden') ? $('#menu') : null;
      if (layer) {
        const f = [...layer.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex]:not([tabindex="-1"]), input')].filter(x => x.offsetParent !== null);
        if (f.length) {
          const i = f.indexOf(document.activeElement as HTMLElement);
          const j = i < 0 ? 0 : (i + (e.shiftKey ? -1 : 1) + f.length) % f.length;
          e.preventDefault(); f[j].focus();
        } else e.preventDefault();
        return;
      }
    }
    if (e.key === 'Escape') {
      if (!$('#menu').classList.contains('hidden')) this.toggleMenu(false);
      else if (this.targetCb) this.endTarget();
      else if (modalOpen) { if (!this.forcedModal) this.closeModal(); }
      else this.closePanel();
      return;
    }
    if (this.forcedModal && /^[1-9]$/.test(e.key)) { ($(`#modal .opt[data-choice="${+e.key - 1}"]`) as HTMLElement | null)?.click(); return; }
    if (!this.s || this.resolving || !$('#modal').classList.contains('hidden')) return;
    if (e.key === 'r' || e.key === 'R') this.toggleReport();
    if (e.key === 'l' || e.key === 'L') { const k = LENSES.findIndex(l => l.id === this.lens); this.setLens(LENSES[(k + 1) % LENSES.length].id); return; }
    // 政令台快捷键 1—9
    if (/^[1-9]$/.test(e.key) && !$('#cmddock').classList.contains('hidden')) { ($(`#cmddock .dk-btn[data-key="${e.key}"]`) as HTMLElement | null)?.click(); return; }
    const sel = this.map.view.selectedArmy;
    if (sel && (e.key === 'm' || e.key === 'M')) $('#ring-march')?.click();
    if (sel && (e.key === 'h' || e.key === 'H')) $('#ring-hold')?.click();
    if (e.key === '+' || e.key === '=') this.map.zoomAt(this.map.w / 2, this.map.h / 2, 1.25);
    if (e.key === '-') this.map.zoomAt(this.map.w / 2, this.map.h / 2, 0.8);
  },
};
