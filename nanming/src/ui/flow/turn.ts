/* 结束本月：结算、战斗、史事抉择 */
import { armyPt } from '../../render/map';
import { h, $, clear } from '../dom';
import gsap from 'gsap';
import { eventSfx, marchSfx, chime, alarm, endTurnSfx, choiceSfx } from '../audio';
import { scene, loadBattle, loadTurn } from '../lazy';
import type { SceneKind, SceneOpts } from '../scene';
import type { Answer } from '../../core/turn';
import { isReduced } from '../motion';
import { topOf } from '../../core/state';
import { orderHit } from '../../core/summary';
import { saveTut } from '../onboard';
import type { PendingChoice } from '../../core/events';
import type { App } from '../app';
import { ic } from '../common';
import { reportError } from '../errors';
import { monthEndRemind } from './remind';
import { cmdAttr } from '../input/commands';

export const turnFlow = {
  async endTurn(this: App) {
    if (!this.s || this.resolving || this.s.ended) return;
    this.resolving = true;
    const run = ++this.runId;
    const live = () => run === this.runId;
    try { await this.resolveTurn(live); } finally { if (live()) { this.resolving = false; this.renderTop(); } }
  },

  async resolveTurn(this: App, live: () => boolean) {
    if (!this.s) return;
    this.renderDock(null);
    endTurnSfx();
    this.hideRing();
    gsap.fromTo('#btn-next', { scale: 0.9 }, { scale: 1, duration: 0.4, ease: 'back.out(3)' });
    this.toggleMenu(false);
    this.closePanel();
    this.endTarget();
    $('#hint').classList.add('hidden');
    this.renderTop();
    const before = this.s;
    const gen = (await loadTurn()).resolveMonth(before, this.orders);
    const approached = new Set<string>();
    let r = gen.next();
    try {
      while (!r.done) {
        const it = r.value;
        let ans: Answer;
        if (it.type === 'battle') {
          await this.approach(before, it.battle, approached);
          if (!live()) return;
          const res = await (await loadBattle()).playBattle(it.state, it.battle, it.side, this.autoBattle);
          ans = { type: 'battle', result: res.result, manual: res.manual };
        } else ans = { type: 'choice', index: await this.choose(it.choice) };
        if (!live()) return;
        r = gen.next(ans);
      }
    } catch (e) {
      console.error(e);
      const msg = (e as Error).message ?? '';
      if (!/dynamically imported module|Importing a module script failed|error loading dynamically/i.test(msg)) reportError(e, 'turn');
      this.toast(/dynamically imported module|Importing a module script failed|error loading dynamically/i.test(msg) ? '游戏已更新，请刷新页面后继续（读“自动存档”即可接着玩）' : '结算出错：' + msg, 'close');
      return;
    }
    const from: Record<string, [number, number]> = {};
    for (const a of Object.values(before.armies)) from[a.id] = this.map.shown[a.id] ?? armyPt(a);
    const marchPaths = this.marchPaths(before, r.value.state, approached);
    this.s = r.value.state;
    const issued = this.orders;
    this.orders = [];
    this.map.view.state = this.s;
    const hops = Math.max(0, ...Object.values(marchPaths).map(p => p.length));
    this.map.view.anim = { from, paths: marchPaths, t0: this.map.lastTime, dur: isReduced() ? 500 : Math.min(3200, 1500 + hops * 260) };
    // 行军声：只看本月真在走的本方之军——有骑军在走才用马蹄声，全是水师则不出步声（2026-11-28 复核）
    const movingMine = Object.keys(marchPaths).map(id => this.s!.armies[id]).filter(a => a && topOf(this.s!, a.faction) === topOf(this.s!, this.s!.player));
    if (movingMine.some(a => a.mix.navy < 0.3)) marchSfx(movingMine.some(a => a.mix.cav >= 0.35));
    this.autoSave();
    this.reportTurn = this.s.turn - (this.s.ended ? 0 : 1);
    this.holdPills = true;
    this.renderAll();
    const urgent = this.s.reports.some(x => x.turn === this.reportTurn && x.urgent && (!x.faction || x.faction === this.s!.player));
    if (urgent) alarm(); else chime();
    // 先回到本方一带：本方各军行进、治所钱粮增减都在眼前（之后战报若在别处，会飞过去再回来）
    this.flyHome();
    this.monthFx(before, this.s);
    await this.monthFlip(before, this.s);
    if (!live()) return;
    // 本月覆亡之家（玩家自己覆亡另有结局画面）
    for (const f of Object.values(this.s.factions)) {
      if (f.id === this.s.player || !f.defunct || before.factions[f.id]?.defunct || f.id === 'local' || f.id === 'helan') continue;
      if (f.capital) { if (isReduced()) this.map.focus(f.capital, 1.6); else this.map.flyTo(f.capital, 1.6); }
      await this.fallFx(this.s, f.id);
      if (!live()) return;
    }
    await this.resultFx(before, this.s, issued);
    if (!live()) return;
    // 顶栏关键数字：此刻才从上月滚到本月，并飘出增减
    this.holdPills = false;
    this.renderTop();
    if (!isReduced()) await new Promise(res => setTimeout(res, 900));
    await new Promise(res => setTimeout(res, isReduced() ? 150 : 500));
    if (!live()) return;
    const wantAll = await this.showSplash();
    if (!live() || !this.s) return;
    this.summaryGo = null;
    if (!this.s.ended) await this.showSummary(before, this.s, issued);
    if (!live() || !this.s) return;
    // 新的一月从本方一带开始；在本月得失卡上点了“要事”，就飞到那座城并打开（2026-12-04 独立审查）
    const go = this.summaryGo as string | null;
    this.summaryGo = null;
    if (!this.s.ended && !go) this.flyHome();
    this.resolving = false;
    this.renderTop();
    $('#report').classList.add('hidden');
    // 第四步：本月首令见效之处就是要回看的城；空过或全部撤令则改看都城账目（方案 8.1）。
    // 必须先立好第四步，再处理「要事」飞城——否则点要事选城时还停在第三步，闭环判定落空
    if (this.hintStep <= 3 && !this.s.ended) {
      const hit = orderHit(this.s, this.reportTurn, this.s.player, issued)?.node ?? null;
      if (this.hintStep < 3) { this.hintHit = hit; this.advanceHint(3); }
      else { this.hintHit = hit ?? this.hintHit; saveTut(this.s, 3, false, this.hintHit); this.showHint(); }
    }
    // 月结时收起的开局八步：没走完就再露出来（2026-12-05 UI 专项审查：空过首月后引导消失）
    else if (this.hintStep < 9 && !this.s.ended) this.showHint();
    if (wantAll && !this.s.ended && !go) this.toggleReport();
    if (go && !this.s.ended && this.s.cities[go]) { this.map.flyTo(go, Math.max(this.map.cam.z, 2.2)); this.selectNode(go); }
    gsap.fromTo('#btn-report', { scale: 1.4 }, { scale: 1, duration: 0.6, ease: 'elastic.out(1, 0.4)' });
    if (this.s.ended) this.showEnd();
    else monthEndRemind(this);   // 未获持久存储：每 12 个月提醒导出存档（C2-3）
  },

  choose(this: App, c: PendingChoice): Promise<number> {
    return new Promise(resolve => {
      this.modalOpener = null;
      const m = clear($('#modal'));
      m.classList.remove('hidden');
      m.onclick = null;
      this.forcedModal = true;   // 史事决断必须作答：Esc、点背景都不关
      const opts = h('div', { class: 'opts' });
      c.options.forEach((o, i) => opts.append(h('button', { class: 'opt' + (o.disabled ? ' off' : ''), 'data-choice': i, ...cmdAttr('choice', String(i + 1)), disabled: o.disabled ? true : undefined, onclick: () => { if (o.disabled) return; this.closeModal(); resolve(i); } },
        h('span', { class: 'num' }, String(i + 1)), h('div', null, h('b', null, o.label), h('small', null, o.desc), o.disabled ? h('small', { class: 'opt-why' }, ic('close'), o.disabled) : null))));
      if (c.tone) eventSfx(c.tone); else choiceSfx();
      const sc = this.eventScene(c.title, c.text);
      m.append(h('div', { class: 'dialog hud', role: 'dialog' }, scene(sc.kind, sc.opts).el,
        h('div', { class: 'dh' }, h('div', { class: 'emb' }, ic('event')), h('div', null, h('h2', null, c.title), h('small', null, `${c.eventId.startsWith('inc:') ? '时事' : c.eventId === 'succession' ? '继统' : '史事'} · ${this.s?.factions[this.s.player]?.name ?? ''}决断`))),
        h('div', { class: 'db' }, h('div', { class: 'lead' }, c.text), opts)));
      // 简化演出：淡入即可，不旋转、不逐条滑入（2026-11-28 复核）
      if (isReduced()) gsap.fromTo('#modal .dialog', { opacity: 0 }, { opacity: 1, duration: 0.15 });
      else {
        gsap.fromTo('#modal .dialog', { scale: 0.85, opacity: 0, rotateX: 20 }, { scale: 1, opacity: 1, rotateX: 0, duration: 0.45, ease: 'back.out(1.6)' });
        gsap.killTweensOf('#modal .opt');
        gsap.fromTo('#modal .opt', { opacity: 0, x: -30 }, { opacity: 1, x: 0, y: 0, duration: 0.35, stagger: 0.1, delay: 0.2, ease: 'power3.out' });
      }
      requestAnimationFrame(() => ($('#modal .opt') as HTMLElement | null)?.focus({ preventScroll: true }));
    });
  },

  /** 史事配图：按标题与正文判断是议和、城破、交兵、即位、亡故、灾荒、出征还是朝议；提到的势力作对方 */
  eventScene(this: App, title: string, text: string): { kind: SceneKind; opts: SceneOpts } {
    const s = this.s!, all = title + text;
    const named = Object.values(s.factions).filter(f => f.id !== s.player && !f.defunct && f.id !== 'local' && (all.includes(f.name) || all.includes(f.short + '军') || (f.short.length > 1 && all.includes(f.short))));
    // 正文提到的人物也算：多铎在则清军，史可法在则弘光
    for (const c of Object.values(s.chars)) if (c.name.length >= 2 && all.includes(c.name) && c.faction !== s.player && s.factions[c.faction] && !named.includes(s.factions[c.faction]) && c.faction !== 'local') named.push(s.factions[c.faction]);
    named.sort((x, y) => (all.indexOf(x.short) < 0 ? 999 : all.indexOf(x.short)) - (all.indexOf(y.short) < 0 ? 999 : all.indexOf(y.short)));
    const foe = named[0]?.id ?? (/清/.test(all) && s.player !== 'qing' ? 'qing' : /顺|李自成/.test(all) && s.player !== 'shun' ? 'shun' : undefined);
    const me = this.party(s.player), other = this.party(foe);
    const T = (re: RegExp) => re.test(title) || re.test(text.slice(0, 60));
    // 先看标题：时事（灾异、索饷、来投……）与死丧按标题定景，免得正文里的“城”“渡河”把丧事画成攻城
    const H = (re: RegExp) => re.test(title);
    const kind: SceneKind =
      H(/殉|卒|死|崩|殒|蒙难|殁/) ? 'death' :
      H(/水患|旱灾|蝗灾|时疫|人心涣散|大火|疫病|灾/) ? 'disaster' :
      H(/秋稔|商舶|捐输|屯田|丰/) ? 'econ' :
      H(/乡勇|工匠|逃兵/) ? 'recruit' :
      H(/来投|投效|贤士/) ? 'appoint' :
      H(/贪墨/) ? 'prison' :
      H(/索饷|哗|盗起/) ? 'war' :
      H(/谍报|集兵|内讧/) ? 'march' :
      H(/失和|流言|掌权|三案/) ? 'court' :
      T(/议和|致书|和议|联明|联合|受封|招抚|款/) ? 'parley' :
      T(/降|开城|献城|反正/) ? 'surrender' :
      T(/破|陷|屠|围|城|之战|之役|入滇|渡|攻|南下|北伐|东征/) ? 'siege' :
      T(/即位|监国|建国|亲政|登基|称帝/) ? 'throne' :
      T(/殉|卒|死|崩|殒|蒙难|殁/) ? 'death' :
      T(/饥|灾|疫|旱|蝗|迁界|流民|扰民/) ? 'disaster' :
      T(/剃发/) ? 'court' :
      T(/战|兵|军|镇|清君侧/) ? 'battle' : 'court';
    const third = named[1] ? this.party(named[1].id) : me;
    const att = kind === 'siege' || kind === 'battle' ? other : me, def = kind === 'siege' || kind === 'battle' ? third : other;
    return { kind, opts: { a: att, b: def, seed: s.turn + title.length } };
  },
};
