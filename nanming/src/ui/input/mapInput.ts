/* 地图输入（规格 A2）：意图驱动。pan 平移、zoom 缩放、tap 点选、longPress 小卡、secondary 右键出征、hover 悬停；快捷键查命令注册表 */
import { $, h } from '../dom';
import { marchRoute } from '../../core/military';
import { LENSES } from '../../render/lens';
import type { App } from '../app';
import { bindGestures } from './bind';
import { dispatchKey, cmdAttr, type Handlers } from './commands';
import type { Intent } from './gesture';
import { ic } from '../common';
import { showFsButton, isFullscreen } from '../fullscreen';
import { wan } from '../dom';
import { nodeName } from '../../core/state';
import { resolveTap, showPickbar, hidePickbar } from '../panels/pickbar';

/** 触屏点按半径（规格 D2-2） */
export const TOUCH_R = 22;

/** 触屏两段确认（规格 A2-5）：选目标时第一次点按只预览，再点同一目标才确认 */
let preview: string | null = null;
/** 取消或重开选目标时清掉上一次的预览：否则再点同一座城会跳过预览直接发令（2026-12-05 UI 专项审查 P1-2） */
export const clearTargetPreview = () => { preview = null; };

export const mapInput = {
  /* ================= 地图交互 ================= */
  bindMap(this: App, canvas: HTMLCanvasElement) {
    bindGestures(canvas, (it, e) => this.mapIntent(it, canvas, e), { wheel: true });
    // 触屏的缩放按钮（规格 D2-6 的底子）：鼠标输入时不显示
    const zb = (id: string, attrs: Record<string, string>, icon: string, sign: string, label: string) => h('button', { class: 'ibtn', id, 'aria-label': label, 'data-tip': label, ...attrs, onclick: () => this.runCmd(attrs['data-cmd']) }, ic(icon), h('b', null, sign));
    const ctl = h('div', { id: 'mapctl' }, zb('zoom-in', cmdAttr('zoomIn'), 'locate', '+', '放大（+）'), zb('zoom-out', cmdAttr('zoomOut'), 'map', '−', '缩小（-）'));
    // 手机上顶栏放不下全屏钮：在地图控件栈里补一枚小钮（2026-12-06 玩家提议）
    if (showFsButton()) ctl.append(h('button', { class: 'ibtn ph-only', id: 'map-full', 'aria-label': '全屏', 'data-tip': '全屏', onclick: () => { void this.toggleFull(); } }, ic(isFullscreen() ? 'shrink' : 'expand')));
    $('#app').append(ctl);
  },

  mapIntent(this: App, it: Intent, canvas: HTMLCanvasElement, e: Event) {
    const r = canvas.getBoundingClientRect();
    switch (it.type) {
      case 'pan':
        canvas.classList.add('dragging');
        this.map.pan(it.dx, it.dy);
        this.hideTip(); hidePickbar();
        return;
      case 'panEnd': case 'cancel': canvas.classList.remove('dragging'); return;
      case 'zoom': this.map.zoomAt(it.cx, it.cy, it.k); hidePickbar(); return;
      case 'hoverEnd': this.hideTip(); this.map.view.hover = null; this.map.expand = null; return;
      case 'hover': {
        if (!this.s) return;
        this.map.hoverAt(it.x, it.y);
        const p = this.map.pick(it.x, it.y);
        this.map.view.hover = p?.kind === 'node' ? p.id : null;
        if (this.map.view.targeting && p?.kind === 'node') this.map.view.targeting.path = marchRoute(this.s, this.s.armies[this.map.view.targeting.army], p.id).path;
        this.showTip(p, it.x + r.left, it.y + r.top);
        return;
      }
      case 'longPress': {
        // 触屏长按：显示城池、军队小卡，松手后保留，点按别处收起
        if (!this.s) return;
        const p = this.map.pick(it.x, it.y, TOUCH_R);
        this.map.view.hover = p?.kind === 'node' ? p.id : null;
        this.showTip(p, it.x + r.left, it.y + r.top);
        return;
      }
      case 'secondary': {
        // 右键：选中军队时，右键点城即出征
        if (!this.s || this.resolving) return;
        const id = this.map.view.selectedArmy;
        const a = id ? this.s.armies[id] : null;
        const p = this.map.pick(it.x, it.y);
        // 选目标中右键点空处：取消
        if (this.targetCb && !p) { this.endTarget(); this.toast('已取消', 'close'); return; }
        if (!a || !this.isMineOrVassal(a.faction)) return;
        const node = p?.kind === 'node' ? p.id : p?.kind === 'army' ? this.s.armies[p.id]?.location : null;
        if (node) { this.endTarget(); this.issueMarch(a.id, node); }
        return;
      }
      case 'tap': {
        canvas.classList.remove('dragging');
        if (!this.s) return;
        const touch = it.kind !== 'mouse';
        if (!touch) { this.tapOn(this.map.pick(it.x, it.y), it.x, it.y, false); return; }
        this.hideTip(); this.map.view.hover = null;
        // 触屏：点按半径 22px；附近几个目标远近相当时弹出选择条（规格 D2-2、D2-3）
        const res = resolveTap(this.map.pickAll(it.x, it.y, TOUCH_R));
        if (res && 'choose' in res) {
          const s = this.s;
          showPickbar(res.choose.map(c => {
            if (c.kind === 'node') { const f = s.factions[s.cities[c.id].controller]; return { cand: c, name: nodeName(c.id), sub: f.short, color: f.color, icon: 'city' }; }
            const a = s.armies[c.id], f = s.factions[a.faction];
            return { cand: c, name: a.name.replace(/本部$/, ''), sub: wan(a.troops), color: f.color, icon: 'army' };
          }), it.x + r.left, it.y + r.top, c => this.tapOn({ kind: c.kind, id: c.id }, it.x, it.y, true));
          return;
        }
        this.tapOn(res ? { kind: res.pick.kind, id: res.pick.id } : null, it.x, it.y, true);
        return;
      }
    }
    void e;
  },

  /** 点按落到某个目标上（鼠标直接点中，或触屏经选择条选定） */
  tapOn(this: App, p: { kind: 'node' | 'army'; id: string } | null, x: number, y: number, touch: boolean) {
    if (!this.s) return;
    const r = this.map.canvas.getBoundingClientRect();
    const it = { x, y };
    hidePickbar();
    {
        if (this.targetCb) {
          // 触屏：第一次点按显示路线与小卡，再点同一目标才确认；点别的城改为预览那座城
          const key = p?.kind === 'node' ? 'n:' + p.id : p?.kind === 'army' && this.targetArmy && !this.isMineOrVassal(this.s.armies[p.id]?.faction) ? 'a:' + p.id : null;
          if (touch && key && preview !== key) {
            preview = key;
            if (p!.kind === 'node') { this.map.view.hover = p!.id; this.map.view.targeting!.path = marchRoute(this.s, this.s.armies[this.map.view.targeting!.army], p!.id).path; }
            this.showTip(p, it.x + r.left, it.y + r.top);
            this.map.invalidate();
            return;
          }
          preview = null;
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
        preview = null;
        if (!p) { this.closePanel(); return; }
        if (p.kind === 'node') this.selectNode(p.id); else this.selectArmy(p.id);
        // 触屏：打开面板的同时显示小卡（规格 D2-5），下一次点按收起
        if (touch) this.showTip(p, it.x + r.left, it.y + r.top);
    }
  },

  /** 地图画面的命令处理器（规格 A2-3）：快捷键与屏幕按钮共用 */
  mapCommands(this: App): Handlers<KeyboardEvent> {
    const open = (sel: string) => !$(sel).classList.contains('hidden');
    const ready = () => !!this.s && !this.resolving && !open('#modal');
    const sel = () => !!this.map.view.selectedArmy;
    return {
      focus: {
        // 焦点困在最上层的窗口里，不落到背后的地图与城池面板
        when: () => open('#modal') || open('#menu'),
        run: (_k, e) => {
          const layer = open('#modal') ? $('#modal') : $('#menu');
          const f = [...layer.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex]:not([tabindex="-1"]), input')].filter(x => x.offsetParent !== null);
          e?.preventDefault();
          if (!f.length) return;
          const i = f.indexOf(document.activeElement as HTMLElement);
          f[i < 0 ? 0 : (i + (e?.shiftKey ? -1 : 1) + f.length) % f.length].focus();
        },
      },
      cancel: {
        run: () => {
          if (open('#menu')) this.toggleMenu(false);
          else if (this.targetCb) this.endTarget();
          else if (open('#modal')) { if (!this.forcedModal) this.closeModal(); }
          else this.closePanel();
        },
      },
      choice: { when: () => this.forcedModal, run: k => ($(`#modal .opt[data-choice="${+k - 1}"]`) as HTMLElement | null)?.click() },
      report: { when: ready, run: () => this.toggleReport() },
      lens: { when: ready, run: k => { const i = LENSES.findIndex(l => l.id === this.lens); this.setLens(/^[lL]$/.test(k) || !LENSES.some(l => l.id === k) ? LENSES[(i + 1) % LENSES.length].id : k as typeof this.lens); } },
      // 政令台快捷键 1—9
      dock: { when: () => ready() && open('#cmddock'), run: k => ($(`#cmddock .dk-btn[data-key="${k}"]`) as HTMLElement | null)?.click() },
      march: { when: () => ready() && sel(), run: () => $('#ring-march')?.click() },
      hold: { when: () => ready() && sel(), run: () => $('#ring-hold')?.click() },
      // 纯键盘走城：N 下一城、Shift+N 上一城，选中并飞过去（画布之外的完整入口，2026-12-05 UI 专项审查 P1-1）
      city: { when: ready, run: k => {
        const ids = Object.keys(this.s!.cities).sort();
        const i = ids.indexOf(this.map.view.selected ?? '');
        const next = ids[(i + (/^N$/.test(k) ? ids.length - 1 : 1) + ids.length) % ids.length];
        this.map.flyTo(next, Math.max(this.map.cam.z, 2)); this.selectNode(next);
      } },
      zoomIn: { when: ready, run: () => this.map.zoomAt(this.map.w / 2, this.map.h / 2, 1.25) },
      zoomOut: { when: ready, run: () => this.map.zoomAt(this.map.w / 2, this.map.h / 2, 0.8) },
    };
  },

  /** 屏幕按钮执行命令：与快捷键同一处理器，不可用时不做 */
  runCmd(this: App, id: string, arg = '') {
    const hd = this.mapCommands()[id];
    if (hd && (hd.when?.() ?? true)) hd.run(arg);
  },

  onKey(this: App, e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    // 战斗画面自有按键；战报卡播放时的 Esc 只收起战报，不连带关掉背后的面板
    if (!$('#battle').classList.contains('hidden') || (e.key === 'Escape' && $('#news') && !$('#news').classList.contains('hidden'))) return;
    dispatchKey('map', e, this.mapCommands());
  },
};
