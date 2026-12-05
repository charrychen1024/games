/* 即时战斗 · 界面与操控（攻城、守城、野战、水战共用）：一开场就交战（可暂停、倍速、随时改令）→ 打完自动收场。
 * 规则在 core/siege.ts、core/field.ts；画面在 siegeView.ts、fieldView.ts。
 * 只有一种下令法：在战场上点我军一营选中，再点目标——点敌营即进击（火器、炮营即开火），点地面即移阵，
 * 点城墙按兵种定（步营登城、撞门，炮营轰墙，火器压制；守军守段、再点本段修城）。底栏只放看板（各营兵数士气）与全军号令。 */
import type { GameState } from '../core/types';
import type { BattleState } from '../core/battle';
import { cardArt } from './cards';
import { createSiege, stepSiege, aiCommands, command, drum, defDecision, attWithdraw, toBattleResult, runSiege, endSiegeAtLimit, legal, segName, persuade, persuadeOdds, autoMomentS, autoPickS, SEGMENTS, GATE_SEG, WALL_Y, type SUnit, type SOrder } from '../core/siege';
import { createField, stepField, aiField, commandF, drumF, legalF, toFieldResult, runField, KIND_NAME, DUSK, autoMomentF, autoPick, useSkill, skillBlock, setFormation, SKILLS, FORMATIONS, type FUnit, type FOrder, type Formation } from '../core/field';
import { SiegeView } from './siegeView';
import { FieldView } from './fieldView';
import { lookOf } from './battle';
import { retreatCity, siegeRatioText } from '../core/military';
import { commandsArmy, nodeName as nodeNameOf } from '../core/state';
import { portrait } from './portrait';
import { h, $, clear, wan } from './dom';
import { commandsBlocked } from './input/commands';
import { iconSvg } from './icons';
import { setScene, setIntensity, click, gong, battleSfx } from './audio';
import { barkLine } from './barks';
import { isReduced } from './motion';
import { scene, type SceneKind, type Party } from './scene';
import { quickTrials, liveBattle, liveTick, type LivePolicy } from '../core/resolve';
import gsap from 'gsap';
import { bindBattlePointer } from './input/battleInput';
import { inputKind } from './input/bind';
import { battleTouchBar, PHONE_UNIT_R } from './battleTouch';
import { isPhone } from './layout/tier';
import { dispatchKey, cmdAttr, type Handlers } from './input/commands';

const ic = (name: string) => { const sp = h('span', { style: { display: 'contents' } }); sp.innerHTML = iconSvg(name); return sp; };
const KIND_ICON: Record<string, string> = { inf: 'inf', cav: 'cav', gun: 'gun', art: 'bombard', fire: 'fire' };
type AnyUnit = SUnit | FUnit;
type AnyOrder = SOrder | FOrder;

const SIEGE_ORDER_TEXT = (o: SOrder): string => {
  switch (o.t) {
    case 'hold': return '待命'; case 'move': return '移阵'; case 'assault': return `登${segName(o.seg)}`; case 'ram': return '撞城门';
    case 'bombard': return `炮击${segName(o.seg)}`; case 'cover': return `压制${segName(o.seg)}`; case 'enter': return '入城'; case 'retreat': return '撤退';
    case 'man': return `守${segName(o.seg)}`; case 'reserve': return '城内预备'; case 'repair': return `修${segName(o.seg)}`; case 'sortie': return '出城突击';
  }
};
const STATE_TEXT: Record<string, string> = { idle: '列阵', move: '行进', bombard: '炮击中', shoot: '射击中', climb: '攀城中', ram: '撞门中', wall: '在城头', inside: '城中', sortie: '出击中', rout: '溃散', gone: '离场', melee: '接战' };

export async function playRealtime(s: GameState, b0: BattleState, side: 'att' | 'def', fast = false): Promise<{ result: BattleState; manual: boolean }> {
  const siege = b0.kind === 'siege', naval = b0.kind === 'naval';
  const root = $('#battle'), ui = $('#battle-ui'), stage = $('#battle-stage');
  root.classList.remove('hidden');
  root.classList.add('siege2');
  clear(stage); clear(ui);
  const foe: 'att' | 'def' = side === 'att' ? 'def' : 'att';
  setScene(siege ? 'siege' : naval ? 'naval' : 'battle'); setIntensity(0.15);

  if (fast) return finish(siege ? toBattleResult(b0, runSiege(b0)) : toFieldResult(b0, runField(b0)), false);

  const look = { att: lookOf(s, b0.att.faction), def: lookOf(s, b0.def.faction) };
  const ssim = siege ? createSiege(b0) : null;
  const fsim = siege ? null : createField(b0);
  const sim = (ssim ?? fsim)!;
  const cityOwner = s.cities[b0.node]?.controller ?? b0.def.faction;
  const relief = siege && side === 'def' && cityOwner !== s.player;
  const controls = (u: AnyUnit) => u.side === side && (!relief || ('army' in u && !!u.army && commandsArmy(s, u.army)));
  if (ssim && relief) ssim.flags.noDispose = 1;
  const sview = ssim ? new SiegeView(stage, ssim, { me: side, look }) : null;
  const fview = fsim ? new FieldView(stage, fsim, { me: side, look }) : null;
  const view = (sview ?? fview)!;
  view.reduced = isReduced();
  // 手机：每营点按半径 24px、读数字号放大（规格 E4-2）
  const phone = isPhone();
  if (phone) { view.touchR = PHONE_UNIT_R; view.labelMin = 12; view.compact = true; }
  (window as unknown as { NM_siege?: unknown }).NM_siege = { sim, view, get speed() { return speed; }, get paused() { return paused; }, get pauseWhy() { return pauseWhy; } };
  const units = () => sim.units as AnyUnit[];
  const step = (dt: number) => { if (ssim) stepSiege(ssim, dt); else stepField(fsim!, dt); };
  // 电脑下令：野战带上该方军略（坚守营垒、强攻），与快算一致
  const ai = (sd: 'att' | 'def', opts?: { eager?: boolean; hold?: boolean }) => { if (ssim) aiCommands(ssim, sd, opts ?? {}); else aiField(fsim!, sd, opts ?? { hold: !!b0[sd].camp, eager: b0[sd].tactic === 'rush' }); };
  const cmd = (unit: string, o: AnyOrder) => { if (ssim) command(ssim, { unit, side, order: o as SOrder }); else commandF(fsim!, { unit, side, order: o as FOrder }); };
  const isLegal = (u: AnyUnit, o: AnyOrder) => ssim ? legal(u as SUnit, o as SOrder) : legalF(u as FUnit, o as FOrder);
  const orderText = (o: AnyOrder): string => {
    if (ssim) return SIEGE_ORDER_TEXT(o as SOrder);
    const f = o as FOrder, tn = (id?: string) => { const t = sim.units.find(u => u.id === id); return t ? t.name : ''; };
    switch (f.t) { case 'hold': return '坚守'; case 'move': return '移阵'; case 'attack': return `进击${tn(f.target)}`; case 'fire': return f.target ? `射${tn(f.target)}` : '射击'; case 'retreat': return '撤退'; }
  };
  const kindLabel = (u: AnyUnit) => siege ? '' : KIND_NAME[naval ? 'naval' : 'field'][u.kind as keyof typeof KIND_NAME.field];

  /** 测试与“直接看结果”：由部将把余下的仗快进打完 */
  (window as unknown as { NM_siegeSkip?: () => void }).NM_siegeSkip = () => {
    if (phase === 'deploy') start();
    let next = 0;
    // 与快算同一规矩：攻方先下令，每拍之后双方部将自择战机
    while (!sim.over && sim.t < 3600) { if (sim.t >= next) { ai('att'); ai('def'); next = sim.t + 2; } step(0.1); for (const sd of ['att', 'def'] as const) if (!sim.over) { if (ssim) autoMomentS(ssim, sd); else autoMomentF(fsim!, sd); } }
    if (!sim.over && ssim) endSiegeAtLimit(ssim);
  };
  let phase: 'deploy' | 'fight' | 'end' = 'deploy';
  // 手机默认慢一档（½×，规格 E4-3）
  let paused = true, speed = phone ? 0.5 : 1, autoMe = false, manual = false;
  /** 手机遇事自动暂停的缘故（规格 E4-3）；继续之后清空 */
  let pauseWhy = '';
  const pauseEl = h('div', { class: 'bpause hidden', id: 'battle-pause-why', role: 'status' });
  /** 手机：遇事自动暂停并写明缘故；部将代打、已暂停时不停 */
  const autoPause = (why: string) => {
    if (!phone || autoMe || paused || phase !== 'fight') return;
    paused = true; pauseWhy = why; renderUi();
  };
  const warned = new Set<string>();
  let raf = 0, last = performance.now(), acc = 0, lastEv = 0, sfxNext = 0;
  const colorOf = (f: string) => s.factions[f]?.color ?? '#777';
  const myUnits = () => units().filter(u => controls(u) && u.troops >= 1 && (u.state !== 'gone' || phase === 'end'));
  const selUnit = () => units().find(u => u.id === view.selected && controls(u) && u.state !== 'gone');

  /* ---------- 头部：两军主将、军心条、战况 ---------- */
  const hud = h('div', { class: 'shud' });
  const toast = h('div', { class: 'stoast' });
  const banner = h('div', { class: 'sbanner hidden' });
  const tray = h('div', { class: 'selchip hidden' });
  const hint = h('div', { class: 'rt-hint' });
  stage.append(hud, toast, banner, tray, hint, pauseEl);
  // 手机：战报滚动文字默认收起为一行，点按展开（规格 E4-4）
  toast.addEventListener('click', () => { if (phone) toast.classList.toggle('open'); });
  const face = (id: string, sz: number) => { const c = s.chars[id]; const f = c ? s.factions[c.faction] : undefined; return c ? h('img', { class: 'bface', src: portrait(c, f?.color ?? '#6a5a48', f?.polity ?? 'none'), style: { width: sz + 'px', height: sz + 'px' } }) : h('div', { class: 'bface coin', style: { width: sz + 'px', height: sz + 'px', background: '#555' } }, '守'); };
  const resolveBar = (sd: 'att' | 'def') => h('div', { class: 'sres' + (sd === side ? ' mine' : '') }, h('i', { 'data-res': sd }), h('span', { 'data-resv': sd }));
  /** 主帅铭牌：大头像嵌在框内（角上压本方字号印），右侧名号、所属、兵数大字与满宽军心条；敌方左右镜像 */
  const plaque = (sd: 'att' | 'def', cls: 'mine' | 'foe', tag: string) => {
    const mark = lookOf(s, b0[sd].faction).mark;
    return h('div', { class: 'sh-side ' + cls, style: { '--fc': colorOf(b0[sd].faction) } as any },
      h('div', { class: 'sh-card' },
        h('div', { class: 'sh-face' }, face(b0[sd].commander, 88), mark ? h('i', { class: 'sh-mark' }, mark.slice(0, 1)) : null),
        h('div', { class: 'sh-info2' },
          h('div', { class: 'sh-l1' }, h('span', { class: 'bm-tag' }, tag), h('b', null, b0[sd].commanderName)),
          h('small', null, b0[sd].name),
          h('div', { class: 'sh-l3' }, h('span', { class: 'sh-tic', html: iconSvg('troops') }), h('div', { class: 'sh-troops', 'data-troops': sd })),
          resolveBar(sd))));
  };
  // 谁在指挥：随“交部将指挥 / 部将代打 / 收回指挥”而变
  const whoText = () => relief ? `${autoMe ? '部将率' : '你率'}援军助守 · ${b0.def.name}主守` : b0[side].faction === s.player ? (autoMe ? '部将代你指挥' : '你亲自指挥') : `${b0[side].name}奉你号令出战${autoMe ? ' · 部将代打' : ''}`;
  const kindName = siege ? (side === 'att' ? '攻城' : '守城') : naval ? '水战' : '野战';
  const terrainTag = siege ? '' : naval ? '' : b0.terrain === 'hills' ? '丘陵 · 守方据高地' : b0.terrain === 'river' ? '隔河 · 中有浅滩' : '平原';
  hud.append(
    plaque(side, 'mine', relief ? '守方联军' : '我军'),
    h('div', { class: 'sh-mid' }, h('div', { class: 'bh-kind', id: 'battle-where' }, `${b0.nodeName} · ${kindName}`),
      h('div', { class: 'bh-who' }, `${b0.att.name}${siege ? '攻' : '击'}${b0.def.name} · `, h('em', { id: 'battle-who' }, whoText())),
      h('div', { class: 'sh-info' }, h('span', { 'data-clock': '1' }), h('span', { 'data-i1': '1' }), h('span', { 'data-i2': '1' })),
      h('div', { class: 'scap hidden' }, h('b', null, '夺城'), h('div', null, h('i', { 'data-cap': '1' })))),
    plaque(foe, 'foe', '敌军'));

  function say(text: string, kind: 'info' | 'good' | 'bad' = 'info') {
    const el = h('div', { class: 'st-line ' + kind }, text);
    toast.append(el);
    while (toast.children.length > 4) toast.firstElementChild?.remove();
    gsap.fromTo(el, { x: -20, opacity: 0 }, { x: 0, opacity: 1, duration: 0.3 });
    gsap.to(el, { opacity: 0, delay: 5, duration: 0.6, onComplete: () => el.remove() });
  }
  /** 本场已收场：迟到的喊话定时器不再往（复用的）战场里塞气泡 */
  let gone = false;
  function bark(who: 'me' | 'foe', when: Parameters<typeof barkLine>[1]) {
    if (gone) return;
    const sd = who === 'me' ? side : foe;
    const el = h('div', { class: 'bbark ' + (who === 'me' ? 'l mine' : 'r') }, h('b', null, b0[sd].commanderName), h('span', null, barkLine(s.chars[b0[sd].commander], when, Math.round(sim.t))));
    stage.querySelector('.bbark.' + (who === 'me' ? 'l' : 'r'))?.remove();
    stage.append(el);
    (window as unknown as { NM_barks?: number }).NM_barks = ((window as unknown as { NM_barks?: number }).NM_barks ?? 0) + 1;
    gsap.fromTo(el, { scale: 0.6, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.3, ease: 'back.out(2)' });
    gsap.to(el, { opacity: 0, delay: 3, duration: 0.4, onComplete: () => el.remove() });
  }

  function updateHud() {
    for (const sd of ['att', 'def'] as const) {
      const r = Math.round(sim.resolve[sd]);
      const bar = hud.querySelector(`[data-res="${sd}"]`) as HTMLElement, val = hud.querySelector(`[data-resv="${sd}"]`) as HTMLElement;
      bar.style.width = r + '%'; bar.className = r < 15 ? 'crit' : r < 30 ? 'warn' : '';
      val.textContent = `军心 ${r}${r < 15 ? ' · 将溃' : r < 30 ? ' · 动摇' : ''}`;
      const tr = units().filter(u => u.side === sd).reduce((n, u) => n + Math.max(0, u.troops), 0);   // 撤出战场的也还活着
      (hud.querySelector(`[data-troops="${sd}"]`) as HTMLElement).textContent = wan(tr);
    }
    const mm = Math.floor(sim.t / 60), ss = Math.floor(sim.t % 60);
    (hud.querySelector('[data-clock]') as HTMLElement).textContent = `${paused ? '⏸ ' : speed > 1 ? '⏩ ' : ''}${mm}:${String(ss).padStart(2, '0')}`;
    const i1 = hud.querySelector('[data-i1]') as HTMLElement, i2 = hud.querySelector('[data-i2]') as HTMLElement;
    if (ssim) {
      const avg = Math.round(ssim.segs.reduce((n, g) => n + Math.max(0, g.hp), 0) / SEGMENTS);
      i1.textContent = `城防 ${avg}${ssim.segs.some(g => g.hp <= 0) ? ' · 有缺口' : ''}`;
      i2.textContent = ssim.gate.hp <= 0 ? '城门已破' : `城门 ${Math.round(ssim.gate.hp / ssim.gate.max * 100)}%`;
      const cap = hud.querySelector('.scap') as HTMLElement;
      cap.classList.toggle('hidden', ssim.capture <= 0);
      (hud.querySelector('[data-cap]') as HTMLElement).style.width = ssim.capture + '%';
    } else {
      const f = fsim!;
      const left = Math.max(0, DUSK - f.t);
      i1.textContent = left > 120 ? `☀ 距日暮 ${Math.ceil(left / 60)} 刻` : `🌇 日暮将至 ${Math.ceil(left)} 息`;
      i2.textContent = naval ? (f.wind === 0 ? '无风' : (f.wind > 0) === (side === 'att') ? '逆风（风自敌阵来）' : '顺风（风向敌阵）') : terrainTag;
    }
    setIntensity(Math.min(1, 0.2 + (1 - sim.resolve[side] / 100) * 0.6 + (ssim ? ssim.capture / 200 : 0)));
  }

  /* ---------- 选中一营：战场下方一枚小牌，写明此营现况和“点哪里做什么” ---------- */
  function clickGuide(u: AnyUnit): string {
    if (ssim) {
      if (side === 'def') return '点城墙一段：调去守它 · 点本营所守之段：边守边修 · 点城外敌营：开门出击 · 点城内：回城预备';
      if (u.kind === 'art') return '点城墙一段：炮击 · 点地面：移阵';
      if (u.kind === 'gun') return '点城墙一段：火器压制城头 · 点地面：移阵';
      if (u.kind === 'cav') return '点城门或缺口：杀入城中 · 点地面：移阵';
      return '点城门：撞门 · 点城墙：登城 · 点缺口：入城 · 点地面：移阵';
    }
    const ranged = u.kind === 'gun' || u.kind === 'art';
    return `点敌营：${ranged ? (u.kind === 'art' ? '炮击' : '射击') : u.kind === 'cav' ? '冲锋' : u.kind === 'fire' ? '纵火' : naval ? '接舷' : '进击'} · 点地面：移阵 · 再点本营：原地坚守`;
  }
  function renderTray() {
    clear(tray);
    const u = selUnit();
    if (!u || phase === 'end') {
      tray.classList.add('hidden');
      hint.textContent = phase === 'fight' ? (relief ? '点本部营伍或下方援军营牌，再点目标下令' : '点我军一营选中，再点目标下令') + (inputKind() === 'touch' ? ' · 点「取消」或空白处取消 · 点「暂停」看局面' : ' · 右键或 Esc 取消 · 空格暂停') : '';
      hint.classList.toggle('hidden', !hint.textContent);
      return;
    }
    hint.classList.add('hidden');
    tray.classList.remove('hidden');
    const kn = kindLabel(u);
    tray.append(h('div', { class: 'ot-head' }, ic(KIND_ICON[u.kind] ?? 'inf'), h('b', null, u.name), kn ? h('i', null, kn) : null,
      h('span', { class: 'ot-chip' }, ic('troops'), wan(u.troops)), h('span', { class: 'ot-chip' }, ic('morale'), String(Math.round(u.morale))), h('span', { class: 'ot-chip' }, ic('supply'), String(Math.round(u.stamina))),
      h('em', null, `${orderText(u.order)} · ${STATE_TEXT[u.state] ?? ''}`)),
      h('div', { class: 'ot-tip' }, ic('pointing'), clickGuide(u)));
  }

  /* ---------- 底栏：各营卡片 + 全军号令 ---------- */
  /** 攻城方略的快算结果按战局记一次（2026-12-05 审查 F6）：每次重绘都重跑五局，桌面 160–235ms、手机更久。
   *  局面（双方兵力、城防、种子）没变就复用；变了才重算。 */
  let trialCache: { key: string; q: ReturnType<typeof quickTrials> } | null = null;
  const trialsOnce = () => {
    const key = `${b0.seed}|${ssim ? `${ssim.att.start}|${ssim.def.start}|${Math.round(ssim.segs.reduce((n, g) => n + Math.max(0, g.hp), 0))}` : ''}`;
    if (!trialCache || trialCache.key !== key) trialCache = { key, q: quickTrials(b0) };
    return trialCache.q;
  };
  function renderUi() {
    const who = document.getElementById('battle-who'); if (who) who.textContent = whoText();
    if (!paused || phase !== 'fight') pauseWhy = '';
    clear(pauseEl).append(ic('hourglass'), h('b', null, '暂停'), h('span', null, pauseWhy), h('small', null, '点“继续”接着打'));
    pauseEl.classList.toggle('hidden', !pauseWhy);
    // 触屏没有悬停：选中一营后，可下令的城段、敌营常亮（规格 D4-6）
    const hint = inputKind() === 'touch' && phase === 'fight' && !!selUnit();
    if (sview) sview.hintSegs = hint;
    if (fview) fview.hintFoes = hint;
    clear(ui);
    ui.className = 'rt-ui';
    if (phase === 'deploy' && siege && side === 'def') {
      // 守城大计：坚守、开城投降、弃城突围
      const ratio = siegeRatioText(ssim!.att.start / Math.max(1, ssim!.def.start));
      const fallback = retreatCity(s, b0.node);
      const C = (id: string, icon: string, title: string, desc: string, fn: () => void, primary = false) => h('button', { class: 'dchoice' + (primary ? ' primary' : '') + (id === 'battle-auto' ? ' auto-hl' : ''), id, onclick: () => { click(); fn(); } }, ic(icon), h('b', null, title), h('small', null, desc));
      ui.append(h('div', { class: 'dchoices' },
        h('div', { class: 'dc-head' }, h('b', null, relief ? '援军助守' : '守城大计'), h('small', null, `敌众 ${wan(ssim!.att.start)}，守城共 ${wan(ssim!.def.start)}（约 ${ratio}），城防 ${Math.round(ssim!.segs[0].hp)}${relief ? ` · 你指挥援军 ${wan(myUnits().reduce((n, u) => n + u.troops, 0))}，开城与弃守由${b0.def.name}决定` : ''}`)),
        C('def-hold', 'wall', relief ? '率援军守城' : '坚守城池', relief ? '分守城段、修城或出击，城主另行指挥本城守军' : '分守各段，可修城、出击、调预备；战中仍可改弃城或投降', () => { start(); }, true),
        ...(!relief ? [C('def-abandon', 'withdraw', '弃城突围', fallback ? `城归敌手但不遭屠戮；驻军约八成、府库半数退往${nodeNameOf(fallback)}` : '无城可退：城归敌手，驻军就地溃散，府库尽失', () => { defDecision(ssim!, 'abandon'); manual = true; ending(); }),
        C('def-surrender', 'persuade', '开城投降', '免于兵燹；城与守军、主官一并归敌', () => { defDecision(ssim!, 'surrender'); manual = true; ending(); })] : []),
        C('battle-auto', 'auto', '交部将坚守', '由部将按常法守城，你只看战况', () => { autoMe = true; start(); })));
      renderTray();
      return;
    }
    if (phase === 'deploy' && siege && side === 'att') {
      // 攻城方略：开战前写明兵力比与城防，给出建议；可强攻、交部将、或围而不攻
      const wall = Math.round(ssim!.segs.reduce((n, g) => n + Math.max(0, g.hp), 0) / SEGMENTS);
      const ratio = siegeRatioText(ssim!.att.start / Math.max(1, ssim!.def.start));
      const need = 1.6 + wall / 40;   // 约需几比一（墙六十约三比一）
      // 代价：按本场兵力、士气、编成、城防由部将快算五局，写明胜几局、平均折多少；建议与推荐按钮都以此为准（2026-11-28 第三轮审查：写“足以强攻”而快算 0/5）
      const q = trialsOnce(), tWin = q.wins, tLoss = q.avgLoss;
      const cost = `部将快算五局：胜 ${tWin}，我军平均折 ${wan(tLoss)}`;
      const advice = tWin <= 1 ? '强攻多半折兵而无功，宜先围困断粮，或增兵再攻' : tWin <= 3 ? '胜负难料：先炮击、擂鼓，城门一破再全军登城' : '兵力足以强攻：全军撞门登城，宜速战';
      void need;
      const C = (id: string, icon: string, title: string, desc: string, fn: () => void, primary = false) => h('button', { class: 'dchoice' + (primary ? ' primary' : '') + (id === 'battle-auto' ? ' auto-hl' : ''), id, onclick: () => { click(); fn(); } }, ic(icon), h('b', null, title), h('small', null, desc));
      ui.append(h('div', { class: 'dchoices' },
        h('div', { class: 'dc-head' }, h('b', null, '攻城方略'), h('small', null, `我攻 ${wan(ssim!.att.start)}，敌守 ${wan(ssim!.def.start)}（约 ${ratio}），城防 ${wall} · ${advice} · ${cost}${b0.att.faction !== s.player ? ` · 城破归${b0.att.name}` : ''}`)),
        C('att-assault', 'battle', '亲自攻城', '你来指挥：选营撞门、登城、炮击、劝降', () => { start(); }, tWin >= 2),
        C('battle-auto', 'auto', '交部将攻城', '由部将按常法攻城，你只看战况', () => { autoMe = true; start(); }),
        C('att-blockade', 'wall', '围而不攻', '本月不攻，围城断粮；城中粮尽、军心渐衰，下月再定', () => { attWithdraw(ssim!); manual = true; ending(); }, tWin <= 1)));
      renderTray();
      return;
    }
    if (phase === 'deploy' && !siege) {
      // 临阵布阵：择阵形；看敌阵、本方战法、战场地物
      const fs = fsim!, cur = fs.formation[side];
      const forms: Formation[] = naval ? ['normal', 'fangyuan', 'fengshi'] : ['normal', 'fengshi', 'heyi', 'fangyuan', 'yanxing'];
      const feats = fs.features.map(f => f.kind === 'woods' ? '林（可伏兵、避箭）' : '村（据守少伤）');
      const C = (id: string, icon: string, title: string, desc: string, fn: () => void, primary = false) => h('button', { class: 'dchoice' + (primary ? ' primary' : '') + (id === 'battle-auto' ? ' auto-hl' : ''), id, onclick: () => { click(); fn(); } }, ic(icon), h('b', null, title), h('small', null, desc));
      ui.append(h('div', { class: 'dchoices wide' },
        h('div', { class: 'dc-head' }, h('b', null, '临阵布阵'), h('small', null, `敌布${FORMATIONS[fs.formation[foe]].name} · 我军战法：${fs.skills[side].map(k => SKILLS[k].name).join('、') || '无'}${feats.length ? ' · 战场有' + feats.join('、') : ''}`)),
        ...forms.map(f => C('form-' + f, f === 'yanxing' ? 'volley' : f === 'heyi' ? 'flank' : f === 'fangyuan' ? 'hold' : f === 'fengshi' ? 'charge' : 'army', FORMATIONS[f].name, FORMATIONS[f].desc, () => { setFormation(fs, side, f); renderUi(); }, cur === f)),
        C('form-go', 'battle', '擂鼓开战', `以${FORMATIONS[cur].name}出战`, () => start()),
        C('battle-auto', 'auto', '交部将指挥', '部将按常法布阵、指挥；关键时刻仍请你定夺', () => { autoMe = true; start(); })));
      renderTray();
      return;
    }
    const cards = h('div', { class: 'ucards' });
    for (const u of myUnits()) {
      const pct = Math.max(0, u.troops / u.start);
      // 营卡一律可点选（2026-12-05 玩家实测：原来只有援军守城时是按钮，其余仗点营名方块毫无反应，只能去点画布上的人马）
      const selectCard = { type: 'button', 'aria-pressed': String(u.id === view.selected), disabled: phase !== 'fight' || u.state === 'gone',
        onclick: () => { selectUnit(u.id); ui.querySelector<HTMLButtonElement>('button.ucard.on')?.focus({ preventScroll: true }); } };
      cards.append(h('button', { ...selectCard, class: 'ucard' + (u.id === view.selected ? ' on' : '') + (u.state === 'rout' ? ' rout' : ''), 'data-unit': u.id },
        h('div', { class: 'uc-h' }, h('span', { class: 'uc-ic k-' + u.kind }, ic(KIND_ICON[u.kind] ?? 'inf')), h('b', null, u.name), h('em', null, wan(u.troops))),
        h('div', { class: 'uc-bars' }, h('i', { class: 'tr', style: { width: pct * 100 + '%' } }), h('i', { class: 'mo', style: { width: Math.max(0, u.morale) + '%' } })),
        h('small', { class: 'uc-st s-' + u.state }, `${orderText(u.order)} · ${STATE_TEXT[u.state] ?? ''}`)));
    }
    const all = h('div', { class: 'uall' });
    // sub：决策信息（成算、退往何处），触屏下直接写在按钮上（规格 D3-1）
    // 弃城、投降不可撤回：第一次点只亮出后果并要求再点一次（2026-12-05 UI 专项审查）
    const A2 = (id: string, label: string, icon: string, fn: () => void, tip: string) =>
      A(id, armed === id ? '再点确认' : label, icon, () => {
        if (armed !== id) { armed = id; say(tip + '　再点一次即执行'); renderUi(); clearTimeout(armTimer); armTimer = window.setTimeout(() => { if (!gone && armed === id) { armed = null; renderUi(); } }, 5000); return; }
        armed = null; fn();
      }, armed === id, tip, 'warn');
    const A = (id: string, label: string, icon: string, fn: () => void, on = false, tip = '', cls = '', sub = '') => h('button', { class: 'atile' + (on ? ' on' : '') + (cls ? ' ' + cls : ''), id, 'data-tip': tip, title: tip, onclick: () => { click(); fn(); } }, ic(icon), h('b', null, label), sub ? h('small', { class: 'tdi' }, sub) : null);
    if (phase === 'deploy') {
      // 只有守城大计在开战前（见上）
    } else if (phase === 'fight') {
      const S = (id: string, label: string, on: boolean, fn: () => void, tip: string, attrs: Record<string, string>) => h('button', { class: 'spd' + (on ? ' on' : ''), id, title: tip, ...attrs, onclick: () => { click(); fn(); } }, label);
      const cd = sim.drum[side === 'att' ? 'cdAtt' : 'cdDef'];
      const allOrder = siege
        // 「全军」＝按兵种给每一营各自下令，不是把各营都选中（2026-12-05 玩家实测：看不懂这钮做什么）
        ? (side === 'att' ? A('all-assault', '全军进攻', 'storm', () => allCmd('attack'), false, '不改选中：按兵种给每一营下令——炮营轰最弱一段，火器压制，步营登城、撞门，骑营待缺口', '', '各营按兵种自攻')
          : A('all-hold', relief ? '援军固守' : '全军死守', 'hold', () => allCmd('hold'), false, '不改选中：各营守住城段，预备增援最危一段', '', '各营分守城段'))
        : A('all-assault', '全军进击', 'attack', () => allCmd('attack'), false, '不改选中：按兵种给每一营下令——步营压向当面之敌，骑兵寻敌火器与侧背，火器推进射击', '', '各营自寻当面之敌');
      all.append(
        h('div', { class: 'speed' },
          S('siege-pause', paused ? '▶' : '⏸', paused, () => { paused = !paused; renderUi(); }, '暂停 / 继续（空格）', cmdAttr('b.pause')),
          ...(phone ? [S('siege-x05', '0.5×', !paused && speed === 0.5, () => { speed = 0.5; paused = false; renderUi(); }, '慢速', cmdAttr('b.speed', '0.5'))] : []),
          S('siege-x1', '1×', !paused && speed === 1, () => { speed = 1; paused = false; renderUi(); }, '一倍速（1）', cmdAttr('b.speed', '1')),
          S('siege-x2', '2×', !paused && speed === 2, () => { speed = 2; paused = false; renderUi(); }, '两倍速（2）', cmdAttr('b.speed', '2')),
          S('siege-x4', '4×', !paused && speed === 4, () => { speed = 4; paused = false; renderUi(); }, '四倍速（4）', cmdAttr('b.speed', '4'))),
        h('div', { class: 'atiles' },
          allOrder,
          ...(!siege ? [A('all-hold', '全军固守', 'hold', () => allCmd('hold'), false, '不改选中：各营原地结阵，正面来敌少伤一成半，火器原地射击；久守不动会挨炮、被各个击破', '', '各营原地结阵')] : []),
          ...(siege && side === 'att' ? [A('siege-persuade', ssim!.flags.persuaded ? '已劝' : '劝降', 'persuade', () => {
            if (ssim!.flags.persuaded) return;
            manual = true;
            const ok = persuade(ssim!);
            // 先我方喊话，片刻后守将作答：拒降或开城
            bark('me', 'urge');
            window.setTimeout(() => bark('foe', ok ? 'yield' : 'refuse'), isReduced() ? 0 : 900);
            if (ok) battleSfx.persuade(); else battleSfx.rout();
            renderUi();
          }, false, ssim!.flags.persuaded ? '一战只能劝一次' : `遣使入城说降守将（约 ${Math.round(persuadeOdds(ssim!) * 100)}% 能成；不成则守军益坚）。城门已破、守军动摇时更易成`, ssim!.flags.persuaded ? 'cool' : '', ssim!.flags.persuaded ? '' : `成算 ${Math.round(persuadeOdds(ssim!) * 100)}%`)] : []),
          ...(!relief ? [A('siege-drum', cd > 0 ? `擂鼓 ${Math.ceil(cd)}` : '擂鼓', 'battle', () => { if (ssim ? drum(ssim, side) : drumF(fsim!, side)) { battleSfx.ambush(); bark('me', 'lead'); } renderUi(); }, false, '全军士气上扬一阵；六十秒一次', cd > 0 ? 'cool' : '')] : []),
          ...(!siege ? fsim!.skills[side].map(id => { const why = skillBlock(fsim!, side, id); return A('skill-' + id, fsim!.used[side].includes(id) ? `${SKILLS[id].name}·已用` : SKILLS[id].name, SKILLS[id].icon, () => { if (useSkill(fsim!, side, id)) { manual = true; battleSfx.ambush(); bark('me', 'lead'); } else say(why ?? '', 'bad'); renderUi(); }, false, `战法 · ${SKILLS[id].desc}${why ? `（${why}）` : '（一战一次）'}`, why ? 'cool' : 'skill'); }) : []),
          A('siege-auto', autoMe ? '收回指挥' : '部将代打', 'auto', () => { autoMe = !autoMe; if (autoMe) { speed = 4; paused = false; } renderUi(); }, autoMe, relief ? '部将代领援军，城中战机由守将决断；可随时收回援军指挥' : '由部将按常法指挥我军（四倍速推进，可随时收回）；战机来时仍停下请你定夺'),
          ...(siege && side === 'def' ? (relief ? [] : [
            A2('def-abandon2', '弃城', 'withdraw', () => { manual = true; defDecision(ssim!, 'abandon'); }, retreatCity(s, b0.node) ? `弃城突围：驻军退往${nodeNameOf(retreatCity(s, b0.node)!)}（交战中的营伍折损一成五），城归敌手，不可撤回` : '无城可退：弃城则驻军就地溃散，城归敌手，不可撤回'),
            A2('def-surrender2', '投降', 'persuade', () => { manual = true; defDecision(ssim!, 'surrender'); }, '开城投降：城与驻军一并归敌，不可撤回')]) : [
            A('battle-retreat', '鸣金', 'withdraw', () => { manual = true; if (ssim) command(ssim, { unit: 'all', side, order: { t: 'retreat' } }); else commandF(fsim!, { unit: 'all', side, order: { t: 'retreat' } }); say('鸣金收兵，各营撤回。'); renderUi(); }, false, siege ? '全军撤出，结果为“未克”，围城照旧' : '全军撤出战场，保全兵力', 'warn')])));
    }
    ui.append(h('div', { class: 'su-body' }, cards, all), touchBar());
    renderTray();
  }
  /** 营卡一行放不下时横向滚动：选中的营必须露出来。
   *  2026-12-05 玩家实测：按「下一营」轮到最后几营，卡还藏在右边看不见（原来只 focus({preventScroll:true})）。 */
  function revealCard(id: string | null) {
    if (!id) return;
    const el = ui.querySelector<HTMLElement>(`.ucard[data-unit="${id}"]`);
    const strip = el?.parentElement;
    if (!el || !strip || strip.scrollWidth <= strip.clientWidth + 1) return;
    const a = el.getBoundingClientRect(), s = strip.getBoundingClientRect();
    if (a.left < s.left) strip.scrollLeft -= s.left - a.left + 8;
    else if (a.right > s.right) strip.scrollLeft += a.right - s.right + 8;
  }
  let armed: string | null = null, armTimer = 0;
  function setSelection(ids: string[]) {
    const allowed = ids.filter(id => myUnits().some(u => u.id === id));
    view.selected = allowed[0] ?? null; view.group = allowed.slice(1);
    if (fview) fview.aiming = false;
    renderUi();
    revealCard(view.selected);
  }
  function selectUnit(id: string | null) {
    click();
    setSelection(id ? [id] : []);
  }
  let queueNext = false;
  function issue(u: AnyUnit, o: AnyOrder) {
    if (!controls(u) || !isLegal(u, o)) return;
    manual = true;
    // 多营同令：移阵保持彼此相对位置；进击、射击同一目标；按住 Shift 排在当前之令后面（野战）
    const others = myUnits().filter(x => view.group.includes(x.id) && x.id !== u.id);
    const send = (unit: AnyUnit, ord: AnyOrder) => { if (!isLegal(unit, ord)) return; if (fsim) commandF(fsim, { unit: unit.id, side, order: ord as FOrder, queue: queueNext }); else cmd(unit.id, ord); };
    send(u, o);
    for (const x of others) {
      let ord = o;
      if ((o as FOrder).t === 'move') { const m = o as { t: 'move'; x: number; y: number }; ord = { ...m, x: Math.max(30, Math.min(970, m.x + x.x - u.x)), y: Math.max(30, Math.min(970, m.y + x.y - u.y)) } as AnyOrder; }
      if ((o as FOrder).t === 'fire' && !(x.kind === 'gun' || x.kind === 'art')) ord = { t: 'attack', target: (o as { target: string }).target } as AnyOrder;
      if ((o as FOrder).t === 'attack' && (x.kind === 'gun' || x.kind === 'art')) ord = { t: 'fire', target: (o as { target: string }).target } as AnyOrder;
      send(x, ord);
    }
    say(`${others.length ? `${u.name}等 ${others.length + 1} 营` : u.name}：${orderText(o)}${queueNext ? '（排队）' : ''}`);
    if (!siege && (o as FOrder).t === 'attack' && u.kind === 'cav') battleSfx.advance(true);
    renderUi();
  }
  function allCmd(kind: 'attack' | 'hold') {
    manual = true;
    if (relief && ssim) aiCommands(ssim, side, { mayOrder: controls });
    else if (siege) ai(side, { eager: true });
    else if (kind === 'attack') ai(side, { eager: true });
    else for (const u of myUnits()) if (u.state !== 'rout') cmd(u.id, { t: 'hold' } as FOrder);
    say(kind === 'attack' ? (siege ? '全军进攻：炮营轰城、火器压制、步营撞门登城、骑营待缺口' : '全军进击：各营自寻当面之敌')
      : relief ? '援军各守其位！' : siege ? '全军死守：各营分守城段' : '全军固守：各营原地结阵');
    if (kind === 'attack') { battleSfx.advance(false); battleSfx.shout(); }
    renderUi();
  }

  /* ---------- 点战场：唯一的下令法 ---------- */
  /** 攻城一方点了城墙某段：按兵种定做什么 */
  function segOrder(u: SUnit, seg: number): SOrder | null {
    const open = ssim!.segs[seg].hp <= 0 || (seg === GATE_SEG && ssim!.gate.hp <= 0);
    if (side === 'def') return u.state === 'wall' && u.seg === seg ? ((u.order as SOrder).t === 'repair' ? { t: 'man', seg } : { t: 'repair', seg }) : { t: 'man', seg };
    if (u.kind === 'art') return { t: 'bombard', seg };
    if (u.kind === 'gun') return { t: 'cover', seg };
    if (open) return { t: 'enter' };
    if (u.kind === 'cav') return { t: 'enter' };   // 骑兵攀不得城：城下待命，门开或墙破即冲入
    return seg === GATE_SEG ? { t: 'ram' } : { t: 'assault', seg };
  }
  function hoverAt(sx: number, sy: number) {
    const sel = selUnit();
    if (sview) {
      const p = sview.pick(sx, sy);
      const pu = p.unit ? units().find(x => x.id === p.unit) as SUnit : undefined;
      const seg = p.seg ?? (pu && pu.side !== side || (pu && sel && pu.id !== sel.id && side === 'def') ? pu?.seg : undefined);
      sview.hoverSeg = sel && seg !== undefined ? seg : null;
      view.cv.style.cursor = sel && seg !== undefined ? 'crosshair' : pu && controls(pu) ? 'pointer' : 'default';
    }
    if (fview) { const p = fview.pick(sx, sy); const u = p.unit ? units().find(x => x.id === p.unit) : undefined; fview.hoverUnit = u && (u.side === side || sel) ? u.id : null; view.cv.style.cursor = u && u.side === foe && sel ? 'crosshair' : u ? 'pointer' : sel ? 'cell' : 'default'; }
  }
  /** 按下地面：松开时若拖动过即框选，否则照常下令（移阵等） */
  let drag: { sx: number; sy: number; moved: boolean; act: () => void } | null = null;
  const beginDrag = (sx: number, sy: number, act: () => void) => { drag = { sx, sy, moved: false, act }; };
  /** 拖过 8px（输入层判定）即框选 */
  function dragTo(sx: number, sy: number) {
    if (!drag) return;
    drag.moved = true;
    view.box = [Math.min(drag.sx, sx), Math.min(drag.sy, sy), Math.max(drag.sx, sx), Math.max(drag.sy, sy)];
  }
  function onUp() {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.moved && view.box) {
      const [x0, y0, x1, y1] = view.box;
      const ids = myUnits().filter(u => u.state !== 'gone' && u.state !== 'rout').filter(u => { const q = view.unitScreen(u.id); return !!q && q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1; }).map(u => u.id);
      view.box = null;
      if (ids.length) { click(); setSelection(ids); say(`选中 ${ids.length} 营`); }
      return;
    }
    view.box = null;
    d.act();
  }
  const touchPref = () => (inputKind() === 'touch' ? side : undefined);
  function pressAt(sx: number, sy: number, shift: boolean) {
    if (phase === 'end') { done(); return; }
    queueNext = (shift || queueSticky) && !!fsim;
    if (phase !== 'fight') {
      // 布阵时也能点选、框选看看各营
      if (phase === 'deploy') { const pk = sview ? sview.pick(sx, sy, touchPref()).unit : fview!.pick(sx, sy, touchPref()).unit; const pu = pk ? units().find(x => x.id === pk) : undefined; if (pu && pu.side === side) selectUnit(pu.id); else beginDrag(sx, sy, () => {}); }
      return;
    }
    const sel = selUnit();
    // 触屏未选中时，几营重叠优先选我军最近的一营（规格 D4-4）
    const pref = sel ? undefined : touchPref();
    if (sview) {
      const p = sview.pick(sx, sy, pref);
      const pu = p.unit ? units().find(x => x.id === p.unit) as SUnit : undefined;
      // 没选中：点我军一营就选中；点空处可拖框多选
      if (!sel) { if (pu && pu.side === side) selectUnit(pu.id); else if (!pu && p.seg === undefined) beginDrag(sx, sy, () => {}); return; }
      if (pu && pu.id === sel.id) {
        if (side === 'def' && (sel as SUnit).state === 'wall' && (sel as SUnit).seg !== undefined) { click(); issue(sel, segOrder(sel as SUnit, (sel as SUnit).seg!)!); }
        else { click(); issue(sel, side === 'att' ? { t: 'hold', x: sel.x, y: Math.max(sel.y, 560) } : { t: 'reserve' }); }
        return;
      }
      // 点到的是另一营：守方点城头某营即调去增援那一段，其余情况改选那一营
      if (pu && pu.side === side && !(side === 'def' && pu.state === 'wall' && pu.seg !== undefined)) { selectUnit(pu.id); return; }
      const seg = p.seg ?? pu?.seg;
      if (seg !== undefined && (pu === undefined || pu.side !== side || side === 'def')) {
        const o = segOrder(sel as SUnit, seg);
        if (!o || !isLegal(sel, o)) { say('此营做不了这件事'); return; }
        click(); issue(sel, o);
        if (side === 'att' && sel.kind === 'cav' && !ssim!.segs.some(x => x.hp <= 0) && ssim!.gate.hp > 0) say('骑兵攀不得云梯：已到城下待命，城墙轰出缺口、撞开城门或先登步卒自内夺门后即冲入');
        return;
      }
      const [x, y] = view.unproject(sx, sy);
      if (side === 'def') {
        if (pu && pu.side === foe && isLegal(sel, { t: 'sortie' })) { click(); issue(sel, { t: 'sortie' }); return; }
        beginDrag(sx, sy, () => { if (y < WALL_Y) { click(); issue(sel, { t: 'reserve' }); } else selectUnit(null); });
        return;
      }
      beginDrag(sx, sy, () => { if (y > 150) { click(); issue(sel, { t: 'move', x: Math.max(60, Math.min(940, x)), y: Math.min(950, y) }); } });
      return;
    }
    const fv = fview!;
    const p = fv.pick(sx, sy, pref);
    const u = p.unit ? units().find(x => x.id === p.unit) : undefined;
    if (!sel) { if (u && u.side === side) selectUnit(u.id); else if (!u) beginDrag(sx, sy, () => {}); return; }
    if (u && u.id === sel.id) { click(); issue(sel, { t: 'hold' }); return; }
    if (u && u.side === side) { selectUnit(u.id); return; }
    if (u && u.side === foe) {
      // 点敌营：火器、炮射之，其余进击
      const ranged = sel.kind === 'gun' || sel.kind === 'art';
      click(); issue(sel, { t: ranged ? 'fire' : 'attack', target: u.id } as FOrder);
      return;
    }
    if (p.ground) {
      const [x, y] = p.ground;
      beginDrag(sx, sy, () => { click(); issue(sel, { t: 'move', x: Math.max(30, Math.min(970, x)), y: Math.max(30, Math.min(970, y)) }); });
    }
  }
  const unbindPointer = bindBattlePointer(view.cv, { press: pressAt, drag: dragTo, release: onUp, hover: hoverAt, secondary: () => { if (view.selected) selectUnit(null); }, cancel: () => { drag = null; view.box = null; } });
  /* ---------- 快捷键与按钮：经命令注册表（规格 A2-3） ---------- */
  let queueSticky = false;
  const live = () => phase !== 'end' && !momentEl;
  const keyCmds: Handlers<KeyboardEvent> = {
    'b.done': { when: () => phase === 'end', run: (_k, e) => { e?.preventDefault(); done(); } },
    'b.moment': { when: () => phase !== 'end' && !!momentPick, run: (k, e) => { e?.preventDefault(); momentPick!(Number(k) - 1); } },
    // 战机卡在时：Tab 在卡之间移焦点，其余战场按键一概不理（不改选背后的部队）
    'b.focus': { when: () => phase !== 'end' && !!momentEl, run: (k, e) => {
      if (k === 'Tab') { e?.preventDefault(); const cards = [...momentEl!.querySelectorAll<HTMLElement>('.bm-card')]; const i = cards.indexOf(document.activeElement as HTMLElement); cards[(i + (e?.shiftKey ? cards.length - 1 : 1)) % cards.length]?.focus(); }
      else if ((document.activeElement as HTMLElement)?.classList.contains('bm-card')) { e?.preventDefault(); (document.activeElement as HTMLElement).click(); }
    } },
    'b.all': { when: live, run: (_k, e) => { e?.preventDefault(); const ids = myUnits().filter(u => u.state !== 'gone' && u.state !== 'rout').map(u => u.id); if (ids.length) { setSelection(ids); say(`全选 ${ids.length} 营`); } } },
    'b.next': { when: () => live() && phase === 'fight', run: (_k, e) => {
      e?.preventDefault();
      const list = myUnits(); if (!list.length) return;
      const i = list.findIndex(u => u.id === view.selected);
      setSelection([list[(i + (e?.shiftKey ? list.length - 1 : 1)) % list.length].id]);
      ui.querySelector<HTMLButtonElement>('button.ucard.on')?.focus({ preventScroll: true });
    } },
    'b.deselect': { when: live, run: () => setSelection([]) },
    'b.pause': { when: () => live() && phase === 'fight', run: (_k, e) => { e?.preventDefault(); paused = !paused; renderUi(); } },
    'b.speed': { when: () => live() && phase === 'fight', run: k => { speed = Number(k); paused = false; renderUi(); } },
    'b.queue': { when: () => !!fsim, run: () => { queueSticky = !queueSticky; say(queueSticky ? '排队下令：新令排在当前之令后面' : '排队下令已关'); renderUi(); } },
  };
  const runCmd = (id: string, arg = '') => { const c = keyCmds[id]; if (c && (c.when?.() ?? true)) { click(); c.run(arg); } };
  const touchBar = () => battleTouchBar({ run: runCmd, queue: queueSticky, paused, speed, fight: phase === 'fight', queueable: !!fsim, slow: phone });
  const onKey = (e: KeyboardEvent) => {
    // 营卡改成按钮后，焦点常留在卡上；空格仍应暂停，而不是再选一次同一营（2026-12-05 复核）
    if (e.key === ' ' && live()) e.preventDefault();
    dispatchKey('battle', e, keyCmds);
  };
  window.addEventListener('keydown', onKey);
  const onResize = () => view.resize();
  window.addEventListener('resize', onResize);

  /* ---------- 推进 ---------- */
  function start() {
    phase = 'fight'; paused = false; manual = manual || !autoMe;
    if (autoMe) speed = 4;
    // 开战时已能用的计策不算“新可用”，之后才变得可用的才暂停提醒
    if (fsim) for (const id of fsim.skills[side]) if (!skillBlock(fsim, side, id)) warned.add('skill:' + id);
    const who = document.getElementById('battle-who'); if (who) who.textContent = whoText();
    view.selected = null;
    say(siege ? (side === 'att' ? '开战！' : '敌军来攻，各段守军就位！') : naval ? '起锚，迎敌！' : '擂鼓进兵！');
    battleSfx.advance(false);
    bark('me', side === 'att' ? 'open' : 'openDef');
    setTimeout(() => bark('foe', side === 'att' ? 'openDef' : 'open'), 1800);
    renderUi();
  }
  let uiTick = 0;
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dtReal = Math.min(0.1, (now - last) / 1000); last = now;
    // 战机卡在时，战局一律停住（不因按空格、点倍速而推进；2026-11-28 审查）
    // 竖屏遮罩期间战局停表：玩家看不了也操作不了，不该照掉兵（2026-12-05 审查）
    if (phase === 'fight' && !paused && !momentEl && !commandsBlocked()) {
      acc += dtReal * speed;
      while (acc >= 0.1 && !sim.over) {
        acc -= 0.1;
        // 一拍的次序（下令、推进、战机）在 core 的 liveTick，与快算、入口一致性测试同一份
        frameNow = now;
        if (liveTick(drive, policy)) break;
      }
      for (; lastEv < sim.events.length; lastEv++) onEvent(sim.events[lastEv]);
      if (phone) watchMoments();
      if (now > sfxNext) { sfxNext = now + 1100; ambientSfx(); }
      if (sim.over && phase === 'fight') ending();
    }
    view.render(now);
    if (now - uiTick > 250) { uiTick = now; updateHud(); if (phase === 'fight') { refreshCards(); refreshTiles(); } }
  }
  /** 手机遇事自动暂停（规格 E4-3）：城门将破、计策可用（野战新得可用的战法、攻城劝降成算过半）；各只提醒一次 */
  function watchMoments() {
    const once = (k: string, why: string) => { if (warned.has(k)) return; warned.add(k); autoPause(why); };
    if (ssim && ssim.gate.hp > 0 && ssim.gate.hp < ssim.gate.max * 0.25) once('gate', side === 'att' ? '城门将破：可调骑营待命入城' : '城门将破：速调预备守门');
    if (ssim && side === 'att' && !ssim.flags.persuaded && persuadeOdds(ssim) >= 0.5) once('persuade', `计策可用：劝降成算 ${Math.round(persuadeOdds(ssim) * 100)}%`);
    if (fsim) for (const id of fsim.skills[side]) if (!fsim.used[side].includes(id) && !skillBlock(fsim, side, id)) once('skill:' + id, `计策可用：${SKILLS[id].name}`);
  }
  /** 战场的声音：有人厮杀就有兵刃声，有人放铳放炮就有铳炮声 */
  function ambientSfx() {
    const st = (x: string) => units().some(u => u.state === x && u.troops >= 1);
    if (st('melee') || st('climb') || st('inside') || st('sortie')) battleSfx.clash(3);
    if (st('ram')) battleSfx.impact();
    const guns = units().some(u => (u.state === 'shoot') && u.kind === 'gun') || (ssim && units().some(u => u.side === 'def' && u.state === 'wall' && u.engaged));
    if (guns) (ssim && !ssim.def.mix.gun ? battleSfx.arrows : battleSfx.muskets)();
    if (units().some(u => u.kind === 'art' && (u.state === 'shoot' || u.state === 'bombard'))) (naval ? battleSfx.broadside : battleSfx.cannon)();
  }
  /** 随模拟时钟刷新要花机会的按钮：擂鼓冷却、劝降几率 */
  function refreshTiles() {
    const drumEl = ui.querySelector('#siege-drum') as HTMLElement | null;
    if (drumEl) { const cd = sim.drum[side === 'att' ? 'cdAtt' : 'cdDef']; (drumEl.querySelector('b') as HTMLElement).textContent = cd > 0 ? `擂鼓 ${Math.ceil(cd)}` : '擂鼓'; drumEl.classList.toggle('cool', cd > 0); }
    const pers = ui.querySelector('#siege-persuade') as HTMLElement | null;
    if (pers && ssim && !ssim.flags.persuaded) { const tip = `遣使入城说降守将（约 ${Math.round(persuadeOdds(ssim) * 100)}% 能成；不成则守军益坚）。城门已破、守军动摇时更易成`; pers.title = tip; pers.dataset.tip = tip; }
  }
  function refreshCards() {
    for (const el of ui.querySelectorAll<HTMLElement>('.ucard')) {
      const u = units().find(x => x.id === el.dataset.unit); if (!u) continue;
      (el.querySelector('em') as HTMLElement).textContent = wan(u.troops);
      (el.querySelector('.tr') as HTMLElement).style.width = Math.max(0, u.troops / u.start) * 100 + '%';
      (el.querySelector('.mo') as HTMLElement).style.width = Math.max(0, u.morale) + '%';
      const st = el.querySelector('small') as HTMLElement;
      st.textContent = u.kind === 'fire' && u.state === 'gone' ? '火船已焚' : `${orderText(u.order)} · ${STATE_TEXT[u.state] ?? ''}`; st.className = 'uc-st s-' + u.state;
      el.classList.toggle('rout', u.state === 'rout');
      el.classList.toggle('gone', u.state === 'gone');
    }
    const u = selUnit();
    const head = tray.querySelector('.ot-head em'); if (u && head) head.textContent = `${orderText(u.order)} · ${STATE_TEXT[u.state] ?? ''}`;
    const chips = tray.querySelectorAll('.ot-chip'); if (u && chips.length === 3) { chips[0].lastChild!.textContent = wan(u.troops); chips[1].lastChild!.textContent = String(Math.round(u.morale)); chips[2].lastChild!.textContent = String(Math.round(u.stamina)); }
    if (view.selected && !u) { view.selected = null; renderUi(); }
  }
  function onEvent(e: { kind: string; side?: 'att' | 'def'; text: string; unit?: string }) {
    if (e.kind === 'start') return;
    const mine = e.side === side;
    const good = ['gate', 'breach', 'scale', 'enter'].includes(e.kind) ? side === 'att' : ['shaky', 'waver', 'rout', 'supply'].includes(e.kind) ? !mine : e.kind === 'dusk' ? true : mine;
    say(e.text, e.kind === 'dusk' ? 'info' : good ? 'good' : 'bad');
    if (e.kind === 'gate' || e.kind === 'breach') { battleSfx.breach(); view.shake = 10; bark(side === 'att' ? 'me' : 'foe', 'breach'); }
    if (e.kind === 'scale' || e.kind === 'flank') battleSfx.shout();
    if (e.kind === 'enter') battleSfx.clash(8);
    if (e.kind === 'charge') { battleSfx.advance(true); const u = units().find(x => x.id === e.unit); if (u && fview) fview.burst(u as FUnit, 'dust'); }
    if (e.kind === 'fire') { battleSfx.fire(); const u = units().find(x => x.id === e.unit) as FUnit | undefined; const t = u?.target ? units().find(x => x.id === u.target) as FUnit : undefined; if (fview && (t || u)) fview.burst((t ?? u)!, 'fire'); }
    if (e.kind === 'rout') { battleSfx.rout(); if (mine) autoPause(`我军一营溃退${e.unit ? '：' + (units().find(x => x.id === e.unit)?.name ?? '') : ''}`); }
    if (e.kind === 'skill' || e.kind === 'twist' || e.kind === 'ambush') { showBanner(e.text, !e.side || e.side === side ? 'good' : 'bad'); if (e.kind === 'ambush') { battleSfx.shout(); view.shake = 6; } renderUi(); }
    if (e.kind === 'shaky' || e.kind === 'waver') { showBanner(e.text, mine ? 'bad' : 'good'); bark('me', mine ? 'behind' : 'ahead'); }   // 总由我方主将开口：我军动摇时稳住阵脚，敌军动摇时催进
  }
  let momentEl: HTMLElement | null = null;
  let momentPick: ((i: number) => void) | null = null;
  /** 逐拍推进（core/resolve.ts 的 liveTick）：我方下令只在部将代打时由电脑代下（援军守城另由城主守将指挥城中守军）；
   *  敌方的战机由敌将自择，我方的停下请你定夺（部将代打则代你择） */
  let frameNow = 0;
  const drive = liveBattle(b0, sim);
  const policy: LivePolicy = {
    order: sd => { if (sd === foe || autoMe) ai(sd); else if (relief && ssim) aiCommands(ssim, sd, { mayOrder: u => !controls(u) }); },
    ask: sd => sd === side && !relief,
    onAsk: (m, resume) => showMoment(m as unknown as { title: string; text: string; icon?: string; options: MOpt[] }, resume),
    mayAuto: sd => sd === side && relief && !autoMe ? u => !controls(u) : undefined,
    onAuto: (sd, r) => say(`${sd === side ? '守将' : '敌军'}${r.m.title}：${r.m.options[r.k].label}${r.r ? (r.r.ok ? ' · 得手' : ' · 失手') : ''}`, (sd === side) === (r.r?.ok ?? true) ? 'good' : 'bad'),
    afterStep: () => view.harvest(frameNow),
  };
  type MOpt = { label: string; desc: string; icon?: string; odds?: number; apply: (x: never) => { ok: boolean; text: string } | void };
  /** 战机：一手卡牌，每张一个对策，卡面写成算；选定后翻牌揭晓得手与否 */
  function showMoment(m: { title: string; text: string; icon?: string; options: MOpt[] }, after?: () => void) {
    const wasPaused = paused;
    paused = true;
    if (phone && !autoMe) pauseWhy = '战机：' + m.title;
    battleSfx.shout();
    let done = false;
    const pick = (i: number) => {
      const o = m.options[i]; if (!o || !momentEl || done) return;
      done = true;
      click();
      const r = (o.apply as (x: unknown) => { ok: boolean; text: string } | void)(sim);
      after?.();
      const ok = r ? r.ok : true;
      const card = momentEl.querySelectorAll<HTMLElement>('.bm-card')[i];
      momentEl.querySelectorAll<HTMLElement>('.bm-card').forEach((c, k) => { if (k !== i) c.classList.add('dim'); });
      if (card) {
        const seal = h('div', { class: 'bm-seal ' + (ok ? 'ok' : 'bad') }, ok ? '成' : '败');
        card.append(seal);
        if (!isReduced()) { gsap.fromTo(seal, { scale: 3, opacity: 0, rotate: -30 }, { scale: 1, opacity: 1, rotate: -12, duration: 0.3, ease: 'back.out(2)' }); gsap.to(card, { y: -16, scale: 1.06, duration: 0.25 }); }
      }
      const txt = r ? r.text : o.label;
      const res = momentEl.querySelector('.bm-result'); if (res) { res.textContent = txt; res.className = 'bm-result ' + (ok ? 'ok' : 'bad'); }
      if (r && o.odds !== undefined && o.odds < 1) showBanner(`${ok ? '得手' : '失手'} · ${txt}`, ok ? 'good' : 'bad'); else say(`${m.title}：${txt}`, 'good');
      setTimeout(() => {
        momentEl?.remove(); momentEl = null; momentPick = null;
        // 战机择定后恢复原先的暂停状态（2026-12-05 审查 F7：旧写法两支都是 false，玩家按了暂停也被强行继续）
        paused = wasPaused && !autoMe;
        renderUi();
      }, isReduced() ? 300 : 1300);
    };
    momentPick = pick;
    momentEl = h('div', { class: 'bmoment cards' },
      h('div', { class: 'bm-h' }, ic(m.icon ?? 'urgent'), h('b', null, m.title), h('small', null, m.text)),
      h('div', { class: 'bm-cards' }, ...m.options.map((o, i) => {
        const certain = o.odds === undefined || o.odds >= 1;
        const p = certain ? 100 : Math.round((o.odds ?? 0) * 100);
        return h('button', { class: 'bm-card' + (certain ? ' sure' : p >= 60 ? ' hi' : p < 35 ? ' lo' : ''), 'data-moment': String(i), ...cmdAttr('b.moment', String(i + 1)), 'data-tip': o.desc, onclick: () => pick(i) },
          h('div', { class: 'bm-art' }, h('img', { src: cardArt(o.icon ?? 'attack', certain ? '#6d6f75' : p >= 60 ? '#8c6a35' : p < 35 ? '#7d1a12' : '#b0702a', i), alt: '', draggable: 'false' }), h('i', { class: 'bm-key' }, String(i + 1))),
          h('b', { class: 'bm-label' }, o.label),
          h('div', { class: 'bm-odds' }, certain ? '必行' : `成算 ${p}%`),
          o.desc ? h('small', { class: 'tdi bm-desc' }, o.desc) : null,
          h('div', { class: 'bm-bar' }, h('i', { style: { width: p + '%' } })));
      })),
      h('div', { class: 'bm-result' }, inputKind() === 'touch' ? '点卡即选' : '悬停看各策得失 · 按 1—' + m.options.length + ' 速选'));
    stage.append(momentEl);
    if (!isReduced()) gsap.from(momentEl.querySelectorAll('.bm-card'), { y: 60, opacity: 0, duration: 0.35, stagger: 0.08, ease: 'back.out(1.6)', clearProps: 'transform,opacity' });
    renderUi();
    // 部将代打：亮出战机给你看，你不选，部将片刻后自择——成算五成以上者冒险，否则取稳妥之策
    if (autoMe) {
      const k = ssim ? autoPickS(m.options as { odds?: number; dispose?: boolean }[]) : autoPick(m.options);
      if (k < 0) return;
      const res = momentEl.querySelector('.bm-result'); if (res) res.textContent = `部将将择“${m.options[k].label}”……（可抢先选）`;
      // 替你择策的时限是决策时间，不随“简化演出”缩短（2026-11-28 复核）
      setTimeout(() => { if (!done && momentEl) pick(k); }, 1800);
    }
  }
  function showBanner(text: string, kind: 'good' | 'bad') {
    // 大字只写前半句（整句在左下日志里），免得压住两军交锋线（2026-11-28 复核）
    const short = text.length > 12 ? text.split(/[，,；]/)[0].replace(/[！!。]$/, '') : text;
    banner.textContent = short; banner.className = 'sbanner ' + kind;
    gsap.fromTo(banner, { opacity: 0, scale: 1.2 }, { opacity: 1, scale: 1, duration: 0.35 });
    gsap.to(banner, { opacity: 0, delay: 2.6, duration: 0.5, onComplete: () => banner.classList.add('hidden') });
  }
  function resultWord(): { win: boolean; big: string; text: string; tone: 'win' | 'lose' | 'even' } {
    const o = sim.over!;
    const meWin = o.winner === side;
    if (ssim) {
      const wallNow = Math.round(ssim.segs.reduce((n, g) => n + Math.max(0, g.hp), 0) / SEGMENTS), wall0 = Math.round(b0.wall ?? wallNow);
      const wallText = wallNow < wall0 ? `城防由 ${wall0} 降至 ${wallNow}` : `城防 ${wallNow}，未损`;
      const table: Record<string, [string, string, string, string]> = {
        breach: ['破城', `${b0.att.name}夺下${b0.nodeName}。`, '城破', `${b0.nodeName}失守。`],
        surrender: ['城降', `${b0.nodeName}守军开城出降。`, '城降', ssim.events.at(-1)?.text ?? `${b0.nodeName}守军开城出降。`],
        collapse: ['城降', `${b0.nodeName}守军崩溃。`, '城降', `${b0.nodeName}守军崩溃。`],
        blockade: ['围城', '本月不攻，深沟高垒断其粮道；城中粮尽则守军逃散、守将或献城。', '被围', `${b0.att.name}围而不攻，城中粮道已断。`],
        retreat: ['未克', `收兵回营，城未克；各军改为围困（要再攻须重新下令）。${wallText}${ssim.gate.hp <= 0 ? '，城门已破' : ''}。`, '守住', `${b0.att.name}收兵退去，${b0.nodeName}守住了。`],
        repulsed: ['受挫', `攻城受挫，${b0.att.name}溃退。`, '击退', `击退${b0.att.name}。`],
        abandon: ['入城', `${b0.def.name}弃城而走，${b0.nodeName}到手。`, '弃城', `弃${b0.nodeName}而走，残部退往邻城。`],
      };
      const row = table[o.outcome];
      const r = side === 'att' ? { big: row[0], text: row[1] } : { big: row[2], text: row[3] };
      return { win: meWin, ...r, tone: meWin ? 'win' : o.outcome === 'retreat' || o.outcome === 'blockade' ? 'even' : 'lose' };
    }
    const f = fsim!.over!;
    const enemy = b0[foe].name;
    if (f.outcome === 'held') {
      if (f.verdict === '相持') return { win: false, big: '相持', text: `日暮收兵，两军相持。`, tone: 'even' };
      return meWin ? { win: true, big: '小胜', text: `日暮收兵，${enemy}折损更多。`, tone: 'win' } : { win: false, big: '小挫', text: `日暮收兵，我军折损较多。`, tone: 'even' };
    }
    if (f.outcome === 'retreat') return meWin ? { win: true, big: '敌退', text: `${enemy}鸣金退走，战场归我。`, tone: 'win' } : { win: false, big: '收兵', text: `我军收兵退走，保全了兵力。`, tone: 'even' };
    return meWin ? { win: true, big: '大胜', text: `${enemy}全军溃败。`, tone: 'win' } : { win: false, big: '溃败', text: `我军溃败。`, tone: 'lose' };
  }
  function ending() {
    momentEl?.remove(); momentEl = null; momentPick = null;
    phase = 'end';
    gsap.killTweensOf(banner); banner.classList.add('hidden');
    paused = false;
    view.selected = null;
    const r = resultWord();
    gong(r.win);
    bark('me', r.win ? 'win' : r.tone === 'even' ? 'behind' : 'lose');
    // 战果配一幅小画：破城、城降、野战交锋
    const pty = (f: string): Party => { const lk = lookOf(s, f); return { color: colorOf(f), mark: lk.mark, hat: lk.helmet === 'xi' ? 'shun' : lk.helmet === 'plain' ? 'plain' : lk.helmet }; };
    const oc = sim.over!.outcome as string;
    // 与月报同一画法：陷城破门换旗；献城、弃城为移交；未克、围城为“围而未破”（2026-11-28 复核）
    const sk: SceneKind = ssim ? (oc === 'breach' ? 'siege' : oc === 'surrender' || oc === 'collapse' || oc === 'abandon' ? 'surrender' : 'siege') : naval ? 'naval' : 'battle';
    const scn = scene(sk, { a: pty(b0.att.faction), b: pty(b0.def.faction), seed: b0.seed, hold: !!ssim && sk === 'siege' && oc !== 'breach' });
    scn.el.classList.add('sr-scene');
    const card = h('div', { class: 'sresult ' + r.tone, ...cmdAttr('b.done') }, scn.el, h('b', null, r.big), h('p', null, r.text),
      h('small', null, `历时 ${Math.floor(sim.t / 60)} 分 ${Math.round(sim.t % 60)} 秒 · 我军伤亡 ${wan(lost(side))} · 敌军伤亡 ${wan(lost(foe))}`),
      h('i', { class: 'sr-timer' }), h('em', { class: 'sr-auto' }, '片刻后自回地图 · 点一下即走'));
    stage.append(card);
    gsap.fromTo(card, { opacity: 0, scale: 1.4 }, { opacity: 1, scale: 1, duration: 0.5, ease: 'back.out(1.5)' });
    renderUi();
    // 不必点确认：战果亮出数秒后自行收场回地图（点一下或按回车可提早）
    card.addEventListener('click', () => done());
    gsap.to(card.querySelector('.sr-timer'), { scaleX: 0, duration: AUTO_EXIT / 1000, ease: 'none' });
    exitTimer = window.setTimeout(() => done(), AUTO_EXIT);
  }
  const AUTO_EXIT = 8000;   // 战果停留够读伤亡与说明（2026-11-28 复核：3.6 秒即离场）
  let exitTimer = 0, closed = false;
  const lost = (sd: 'att' | 'def') => Math.round(sim[sd].start - units().filter(u => u.side === sd).reduce((n, u) => n + Math.max(0, u.troops), 0));

  let resolveFn!: (v: { result: BattleState; manual: boolean }) => void;
  const finished = new Promise<{ result: BattleState; manual: boolean }>(r => (resolveFn = r));
  function done() {
    if (closed) return;
    closed = true; gone = true;
    clearTimeout(exitTimer);
    clearTimeout(armTimer);
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey);
    unbindPointer();
    window.removeEventListener('resize', onResize);
    resolveFn(finish(ssim ? toBattleResult(b0, ssim) : toFieldResult(b0, fsim!), manual));
  }
  renderUi(); updateHud();
  raf = requestAnimationFrame(frame);
  // 不另布阵：各营按常法列阵，一开场就交战（攻守城先定方略、大计；部将代打则直接开打）
  if (autoMe && !(siege && side === 'def')) start();
  return finished;

  function finish(result: BattleState, man: boolean) {
    setScene('map');
    root.classList.add('hidden'); root.classList.remove('siege2');
    clear(ui); clear(stage);
    return { result, manual: man };
  }
}
