/* 开局八步（目标追踪）与回到都城。
 * 2026-12-06 方案第八节：三步扩成闭环——点都城 → 下一道命令 → 结束本月 → 读结果与原因。
 * 同日主创要求再扩四步，把军队与顶栏的关键入口也带到：查看军队 → 出征下令 → 外交 → 人物与在途。
 * 有有效首令时回到受影响的那座城；空过首月或全部撤令时改看都城钱粮来由（可继续玩，但不算完成“首令—结果”闭环）。
 * 进度绑定当前开局（剧本 + 势力 + 种子），换档不沿用；关掉只收起步骤提示，不影响工具提示与军情。 */
import type { GameState } from '../../core/types';
import { nodePt } from '../../render/map';
import { h, $, clear } from '../dom';
import gsap from 'gsap';
import { successSfx } from '../audio';
import { isReduced } from '../motion';
import { nodeName, citiesOf } from '../../core/state';
import type { App } from '../app';
import { ic } from '../common';
import { isPhone } from '../layout/tier';
import { saveTut } from '../onboard';

/** 开局教学步数（2026-12-06 由四步扩到八步） */
export const HINT_STEPS = 8;

export const hintFlow = {
  /* ================= 开局八步（目标追踪） ================= */
  showHint(this: App): void {
    const el = $('#hint');
    if (!this.s || this.hintStep >= HINT_STEPS) { el.classList.add('hidden'); this.map.view.beacon = null; return; }
    const cap = this.s.factions[this.s.player].capital;
    const hit = this.hintHit;
    const ph = isPhone();
    const steps: [string, string][] = [['city', `点你的都城：${nodeName(cap)}`], ['policy', '下一道命令'], ['next', '结束本月'],
      [hit ? 'locate' : 'why', hit ? `打开「钱粮来由」：${nodeName(hit)}` : '打开都城「钱粮来由」'],
      ['army', '查看军队'],
      ['attack', '出征：给军队下令'],
      ['factions', '查看外交'],
      ['chars', '查看人物与在途']];
    const why = ['城郭底色是实控者，旗上字是所奉政权', '命令先显代价与预估，月末前可撤回', '各方同时行动，命令进入结算',
      hit ? '红框是你的命令；逐项看钱粮兵民为何变化' : '自然收支也有出处，账目在「钱粮来由」',
      ph ? '点左下「军」展开军队栏，再点一支军；旗上数字是兵力' : '点左下军旗或「军」；旗上数字是兵力，点开看主将与粮秣',
      '行军、进攻、攻城都在军旗下令；下属之军要先「号令」',
      (ph ? '菜单里的「外交」' : '顶栏「外交」') + '：停战、结盟、赠礼、遣使，也看得见各家城池多寡',
      (ph ? '菜单里的「人物」「在途」' : '顶栏「人物」「在途」') + '：谁能领兵治城；运送、出使与行军几时到'][this.hintStep];
    clear(el);
    el.className = 'hud';
    el.append(h('div', { class: 'q-h' }, ic('goal'), h('b', null, '开局八步'), h('button', { class: 'q-x', 'aria-label': '不再提示', 'data-tip': '不再提示', onclick: () => { this.hintStep = 9; this.hintHit = null; saveTut(this.s!, 9, false); this.showHint(); this.renderTop(); } }, ic('close'))));
    steps.forEach(([icon, text], i) => el.append(h('div', { class: 'q-step' + (i < this.hintStep ? ' done' : i === this.hintStep ? ' now' : '') }, h('i', { class: 'q-box' }, String(i + 1)), ic(icon), h('span', null, text))));
    el.append(h('div', { class: 'q-why' }, why));
    const actLabel = ['定位都城', '去下命令', '去找结束本月', '打开钱粮来由', '查看一支军队', '试一次出征', '打开外交', '查看人物'][this.hintStep];
    el.append(h('button', { class: 'q-act', id: 'hint-act', type: 'button', onclick: (e: Event) => { e.stopPropagation(); this.hintAction(); } }, ic('next'), actLabel));
    // 触屏手势一句（规格 D3-3）：只在触屏输入时显示
    el.append(h('div', { class: 'q-gest touch-only', id: 'hint-gesture' }, ic('pointing'), h('span', null, '双指缩放 · 长按看说明')));
    el.classList.remove('hidden');
    // 军队栏按提示条实际高度让位（八步后更长，写死的 190px 会叠上去）
    document.documentElement.style.setProperty('--hint-h', Math.ceil(el.getBoundingClientRect().height) + 'px');
    // 手机：缩成一行小条，点按展开这一步的说明（规格 E2-13）
    el.onclick = e => { if (isPhone() && !(e.target as HTMLElement).closest('.q-x')) el.classList.toggle('open'); };
    this.map.view.beacon = this.hintStep === 0 ? cap : this.hintStep === 3 ? (hit ?? cap) : null;
    if (!isReduced()) gsap.from('#hint .q-step.now', { x: -10, opacity: 0.3, duration: 0.4 });
  },

  /** 当前步的主动作：只打开正确入口或预览，不替玩家选方针、目标或外交决策。 */
  hintAction(this: App): void {
    if (!this.s) return;
    const cap = this.s.factions[this.s.player].capital;
    const firstArmy = Object.values(this.s.armies).filter(a => a.faction === this.s!.player).sort((a, b) => b.troops - a.troops)[0];
    switch (this.hintStep) {
      case 0: this.flyHome(true); break;
      case 1: this.selectNode(cap); requestAnimationFrame(() => ($('#act-policy') as HTMLElement | null)?.click()); break;
      case 2: ($('#btn-next') as HTMLElement | null)?.focus({ preventScroll: true }); break;
      case 3: this.selectNode(this.hintHit ?? this.homeNode() ?? cap); break;
      case 4: if (firstArmy) this.selectArmy(firstArmy.id); else this.openChars(); break;
      case 5:
        if (firstArmy) { this.selectArmy(firstArmy.id); requestAnimationFrame(() => ($('#act-attack') as HTMLElement | null)?.click()); }
        break;
      case 6: this.openDiplomacy(); break;
      case 7: this.openChars(); break;
    }
  },

  /** 八步完成后的明确说明与去处；弹窗不自动消失，玩家自己决定何时开始经营。 */
  tutorialDoneContent() {
    return {
      title: '教学已完成',
      body: '开局八步已完成。接下来先稳住都城的钱粮，再调兵攻取要地。限期内让所需城池尽归本方、让争雄的对手覆亡或归附，便能统一天下。到「外交」可查看进度。',
      replay: '以后想复习：菜单 → 玩法 → 重开地图教学、查看战斗操作；回到标题页 → 玩法 → 重看入幕。',
      primary: '开始经营势力',
      secondary: '查看玩法',
    };
  },

  /** 八步走完的完成提示：独立遮罩，不被人物／在途等后开的弹窗顶掉；不自动消失。 */
  showTutorialDone(this: App): void {
    document.querySelector('.tc-overlay')?.remove();
    const c = this.tutorialDoneContent();
    let done = false;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
    const close = () => { if (done) return; done = true; window.removeEventListener('keydown', onKey, true); el.remove(); };
    const el = h('div', { class: 'tc-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': c.title },
      h('div', { class: 'tc-card' },
        h('div', { class: 'tc-mark' }, ic('winner')),
        h('h2', null, c.title),
        h('p', null, c.body),
        h('div', { class: 'tc-replay' }, ic('help'), h('span', null, c.replay)),
        h('div', { class: 'tc-btns' },
          h('button', { class: 'btn primary', id: 'tutorial-done-go', type: 'button', onclick: () => close() }, ic('next'), c.primary),
          h('button', { class: 'btn', id: 'tutorial-done-help', type: 'button', onclick: () => { close(); setTimeout(() => this.openAbout(), 0); } }, ic('help'), c.secondary))));
    // 挂到 body：弹窗的 isolate 会把 #app 其余子节点设 inert，完成层若在其中会点不动
    document.body.append(el);
    window.addEventListener('keydown', onKey, true);
    requestAnimationFrame(() => ($('#tutorial-done-go') as HTMLElement | null)?.focus({ preventScroll: true }));
    if (!isReduced()) gsap.from('.tc-card', { opacity: 0, scale: 0.92, y: 12, duration: 0.3, ease: 'back.out(1.6)' });
  },

  /** 完成一步：打勾、下一步。八步走完才算上手；有没有读到首令后果在第四步时记下（loop） */
  advanceHint(this: App, to: number): void {
    if (this.hintStep >= to || this.hintStep >= 9 || !this.s) return;
    this.hintStep = to;
    successSfx();
    // 首令—结果闭环走完（第四步）：记下 loop，但教学继续往军队与顶栏入口走
    if (to === 4) { this.hintLoop = !!this.hintHit; saveTut(this.s, 4, this.hintLoop, this.hintHit); this.showHint(); this.renderTop(); return; }
    if (to >= HINT_STEPS) {
      const loop = this.hintLoop;
      saveTut(this.s, HINT_STEPS, loop);
      this.hintStep = 9;
      this.hintHit = null;
      this.hintLoop = false;
      this.showHint();   // 隐藏步骤条并让顶栏退出“结束本月”引导态
      this.renderTop();
      this.showTutorialDone();
      return;
    }
    saveTut(this.s, to, false, this.hintHit);
    this.showHint();
    this.renderTop();
  },

  /** 读到账目就算读到结果：有首令时看首令见效之城的账，无首令时看都城的账（军情「为什么」也走这里） */
  noteLedgerRead(this: App, id: string): void {
    if (this.hintStep !== 3 || !this.s) return;
    const want = this.hintHit ?? this.homeNode();
    if (id === want) this.advanceHint(4);
  },

  /** 从「玩法」重开本局地图教学：只重置教学状态，不动局势、不读别的存档 */
  restartHint(this: App): void {
    if (!this.s) return;
    this.hintStep = 0; this.hintHit = null; this.hintLoop = false;
    saveTut(this.s, 0, false);
    this.showHint();
    this.renderTop();
    this.flyHome(true);
  },

  /** 本方的“家”：治所仍在手中就是治所，否则取兵最多的己方军队或城池所在 */
  homeNode(this: App, s0?: GameState): string | null {
    const s = s0 ?? this.s!;
    const f = s.factions[s.player];
    if (f && s.cities[f.capital]?.controller === s.player) return f.capital;
    const a = Object.values(s.armies).filter(x => x.faction === s.player).sort((x, y) => y.troops - x.troops)[0];
    if (a) return a.location;
    const c = citiesOf(s, s.player).sort((x, y) => y.garrison - x.garrison)[0];
    return c?.id ?? f?.capital ?? null;
  },

  /** 镜头不在本方一带时飞回去（已在画面中间一带就不动） */
  flyHome(this: App, force = false): boolean {
    const id = this.homeNode(); if (!id) return false;
    const [x, y] = nodePt(id);
    const m = this.map, d = Math.hypot((x - m.cam.x) * m.cam.z, (y - m.cam.y) * m.cam.z);
    if (!force && d < Math.min(m.w, m.h) * 0.3) return false;
    const z = Math.max(1.8, Math.min(2.4, m.cam.z));
    if (isReduced()) m.focus(id, z); else m.flyTo(id, z);
    return true;
  },
};
