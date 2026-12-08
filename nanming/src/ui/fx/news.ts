/* 月末演出：战报卡、行军回放、陷城、月末翻页 */
import type { GameState, Order, ReportEntry, ReportCat } from '../../core/types';
import { nodePt, armyPt, roadPts, legFrac } from '../../render/map';
import { h, $, clear, wan } from '../dom';
import gsap from 'gsap';
import type { BattleState } from '../../core/battle';
import { newsSfx, resultSfx, marchSfx, alarm, monthSfx, captureSfx, distantBattle, gong } from '../audio';
import { portrait, newsArt } from '../lazy';
import type { ArtCat } from '../newsArt';
import { eraYear, monthName, lunarOf, shortDate, TOTAL_TURNS, ganzhi as ganzhiOf } from '../../core/calendar';
import { isReduced } from '../motion';
import { inputKind } from '../input/bind';
import { planNews, groupNews, newsReadMs, type NewsPlan, type NewsGroup } from '../newsFx';
import { shortestPath } from '../../data/geography';
import { nodeName, topOf } from '../../core/state';
import { polityOf } from '../../core/regime';
import type { App } from '../app';
import { verdictLine, CAT_ICON, ic, splitReport } from '../common';
import { commandsBlocked } from '../input/commands';

export const newsFx = {
  /** 返回 true 表示玩家要看全部军情 */
  showSplash(this: App): Promise<boolean> {
    return new Promise(resolve => {
      const s = this.s!;
      const t = this.reportTurn;
      const all = s.reports.filter(r => r.turn === t && (!r.faction || r.faction === s.player));
      const me = topOf(s, s.player);
      const mineNode = (n?: string) => !!n && !!s.cities[n] && topOf(s, s.cities[n].controller) === me;
      // 易主：本方直辖得失最先；下属、盟友之城的得失（如远方的各省官府失城）与他处易主同列，不再月月占头条
    const direct = (r: ReportEntry) => r.from === s.player || r.to === s.player || (!!r.node && s.cities[r.node]?.controller === s.player);
    const rank = (r: ReportEntry) => (r.cat === '易主' && direct(r) ? 0 : r.urgent && r.cat !== '易主' ? 1 : r.cat === '易主' ? 2 : r.cat === '史事' ? 3 : r.cat === '军报' && mineNode(r.node) ? 4 : r.cat === '人事' ? 5 : r.cat === '军报' ? 6 : r.cat === '交涉' ? 6 : r.cat === '线索' ? 7 : 8);
      const groups = this.splashGroups();
      const top = groups.map(g => g.lead);
      void rank;
      if (!top.length) { resolve(false); return; }
      const home = { ...this.map.cam };
      const COL: Record<string, string> = { 急报: '#b5342a', 军报: '#7d1a12', 史事: '#8c6a35', 线索: '#3f6f8f', 内政: '#5f8a3a', 交涉: '#2f6f8f', 人事: '#6a4a8a', 易主: '#b5342a' };
      let i = -1, timer = 0, paused = false;
      const bar = h('i');
      const artFx = newsArt();
      const art = artFx.el;
      const cat = h('span', { class: 'nw-cat' }), count = h('span', { class: 'nw-count' });
      const hl = h('div', { class: 'nw-hl' }), more = h('div', { class: 'nw-more' }), seals = h('div', { class: 'nw-seals' });
      // 悬停暂停只对真鼠标生效：触屏点按会补发 mouseenter 却永不 mouseleave，
      // 旧写法让手机战报自动播放永久停住、进度条恒 0%（2026-12-05 审查）
      // 悬停暂停只在真鼠标玩法下生效：iPad 接了触控板／笔也会报 mouse，一停就再也不自动播，
      // 玩家只能一条条点「下一条」（2026-12-06 主创反馈）。另外悬停最多停 12 秒，之后照播，免得卡死。
      let hoverAt = 0;
      const hover = (on: boolean) => (e: PointerEvent) => {
        if (e.pointerType !== 'mouse' || inputKind() !== 'mouse') return;
        paused = on; hoverAt = on ? Date.now() : 0;
      };
      const card = h('div', { class: 'nw-card hud', onclick: () => { paused = false; next(); }, onpointerenter: hover(true), onpointerleave: hover(false) }, art, h('div', { class: 'nw-body' }, h('div', { class: 'nw-top' }, cat, count), hl, more, seals), h('div', { class: 'nw-prog' }, bar));
      const el = h('div', { id: 'news' },
        h('div', { class: 'nw-head' }, h('b', null, s.ended ? '本局终' : `${shortDate(t)} · 战报`), h('small', null, `共 ${all.length} 条，择要 ${top.length} 条`)),
        card,
        h('div', { class: 'nw-ctl' },
          h('button', { class: 'nw-b', id: 'news-prev', 'aria-label': '上一条', onclick: (e: Event) => { e.stopPropagation(); show(Math.max(0, i - 1)); } }, '‹'),
          h('button', { class: 'nw-b', id: 'news-next', 'aria-label': '下一条', onclick: (e: Event) => { e.stopPropagation(); next(); } }, '›'),
          h('button', { class: 'nw-b nw-mode' + (this.newsMode === 'major' ? ' on' : ''), id: 'news-mode', 'data-tip': '以后只播要紧事（本方城池易主、急报）与史事；其余军报、人事、交涉可在军情里看', onclick: (e: Event) => {
            e.stopPropagation();
            this.newsMode = this.newsMode === 'major' ? 'all' : 'major';
            try { localStorage.setItem('nanming:news', this.newsMode); } catch { /* 偏好只在本次有效 */ }
            (e.currentTarget as HTMLElement).classList.toggle('on', this.newsMode === 'major');
            this.toast(this.newsMode === 'major' ? '以后只播要紧战报' : '以后照常择要播放', 'report');
          } }, ic('urgent'), '只播要紧'),
          h('button', { class: 'nw-skip', id: 'news-skip', onclick: (e: Event) => { e.stopPropagation(); done(true); } }, ic('report'), '看全部军情')));
      const onKey = (e: KeyboardEvent) => {
        // 与地图、战场同一旋转遮罩阻断；不 preventDefault，遮罩自身按钮仍可用键盘
        if (commandsBlocked()) return;
        // 焦点在战报里的按钮上：回车、空格交给按钮自己
        const tgt = e.target as HTMLElement | null;
        if ((e.key === ' ' || e.key === 'Enter') && tgt?.tagName === 'BUTTON' && el.contains(tgt)) return;
        if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') { e.preventDefault(); next(); } else if (e.key === 'ArrowLeft') show(Math.max(0, i - 1)); else if (e.key === 'Escape') done();
      };
      /** 每张卡排下的声音与动效定时：换卡或离开时撤销，不让上一条的声音落到下一条上 */
      let pend: number[] = [];
      const later = (fn: () => void, ms: number) => { pend.push(window.setTimeout(fn, isReduced() ? 0 : ms)); };
      const cancelPend = () => { pend.forEach(clearTimeout); pend = []; };
      window.addEventListener('keydown', onKey, true);
      let ended = false;
      const done = (all = false) => {
        if (ended) return; ended = true;
        clearInterval(timer); cancelPend(); artFx.stop(); window.removeEventListener('keydown', onKey, true);
        gsap.to(el, { opacity: 0, y: 30, duration: 0.3, onComplete: () => { el.remove(); resolve(all); } });
        this.map.target = { x: home.x, y: home.y, z: home.z };
      };
      const next = () => { if (i >= top.length - 1) done(); else show(i + 1); };
      const show = (k: number) => {
        i = k;
        cancelPend();
        const r = top[k];
        const sp = splitReport(r);
        const c: ReportCat = r.urgent && r.cat !== '史事' && r.cat !== '线索' && r.cat !== '易主' && r.cat !== '军报' ? '急报' : r.cat;
        const node = r.node && s.cities[r.node] ? r.node : undefined;
        const ctrl = node ? s.factions[s.cities[node].controller] : undefined;
        // 插画：提到的人物用其像，否则按类别作画
        const who = Object.values(s.chars).filter(x => x.status !== 'offstage' && r.text.includes(x.name)).sort((a, b) => r.text.indexOf(a.name) - r.text.indexOf(b.name))[0];
        const usePt = !!who && (c === '人事' || c === '史事' || c === '交涉');
        // 城破、献城、议和、交兵：换成会动的小画
        // 史事、线索也配会动的小画（与抉择弹窗同一套按内容定景），不再只显示人物头像
        const scn = this.reportScene(r, k + s.turn, c === '史事' || c === '线索') ?? undefined;
        artFx.show({ cat: c as ArtCat, icon: CAT_ICON[c] ?? 'info', color: c === '易主' && ctrl ? ctrl.color : COL[c] ?? '#8c6a35', seed: k, scene: scn,
          portrait: !scn && usePt ? portrait(who, s.factions[who.faction]?.color ?? '#6a5a48', s.factions[who.faction]?.polity ?? 'none') : undefined });
        clear(cat).append(ic(CAT_ICON[c] ?? 'info'), c);
        cat.style.background = c === '易主' && ctrl ? ctrl.color : COL[c] ?? '#8c6a35';
        count.textContent = `${k + 1} / ${top.length}`;
        hl.textContent = sp.hl;
        more.textContent = (sp.more.split('。')[0] ?? '').slice(0, 70) + (sp.more ? '。' : '');
        // 同城同月的其余军报：一行附注（攻城战的伤亡、相应的史事），不再各自成卡
        const rest = groups[k].rest;
        if (rest.length) more.append(h('div', { class: 'nw-also' }, ...rest.slice(0, 3).map(x => h('span', { class: 'nw-also-i' }, ic(CAT_ICON[x.cat] ?? 'info'), x.cat === '史事' || x.cat === '线索' ? (x.text.match(/【([^】]+)】/)?.[1] ?? x.text.slice(0, 16)) : splitReport(x).hl.slice(0, 26)))));
        clear(seals);
        const fs = Object.values(s.factions).filter(f => !f.defunct && f.id !== 'local' && (f.name.length >= 2 ? r.text.includes(f.name) || (f.short.length >= 2 && r.text.includes(f.short)) : ['军', '廷', '朝', '兵'].some(k => r.text.includes(f.name + k)))).slice(0, 3);
        for (const f of fs) seals.append(h('span', { class: 'nw-seal', style: { background: f.color } }, polityOf(s, f.polity).mark || f.short));
        if (node) seals.append(h('span', { class: 'nw-loc' }, ic('locate'), nodeName(node)));
        const spl = r.spoils;
        if (spl && (spl.silver >= 1000 || spl.grain >= 1000 || spl.troops >= 100 || spl.captives.length)) {
          more.append(h('div', { class: 'nw-spoils' }, h('b', null, '所获'),
            spl.silver >= 1000 ? h('span', null, ic('silver'), wan(spl.silver)) : null, spl.grain >= 1000 ? h('span', null, ic('grain'), wan(spl.grain)) : null,
            spl.troops >= 100 ? h('span', null, ic('troops'), wan(spl.troops)) : null, ...spl.captives.map(n => h('span', null, ic('prisoner'), n))));
        }
        card.classList.toggle('urgent', !!r.urgent);
        if (isReduced()) gsap.fromTo(card, { opacity: 0 }, { opacity: 1, duration: 0.15 });
        else {
          gsap.fromTo(card, { x: 60, opacity: 0, rotateY: -25 }, { x: 0, opacity: 1, rotateY: 0, duration: 0.45, ease: 'back.out(1.5)' });
        }
        // 镜头、地图动效与声音：按这条军报的事件原因与我方关系（见 newsFx.ts）
        const plan = planNews(s, r);
        card.dataset.visual = plan.visual; card.dataset.sound = plan.sound; card.dataset.persp = plan.persp;
        if (node) {
          if (isReduced()) this.map.focus(node, Math.max(2.1, Math.min(2.8, this.map.cam.z))); else this.map.flyTo(node, Math.max(2.1, Math.min(2.8, this.map.cam.z)));
          this.newsFx(plan, node, ctrl?.color, r.from ? s.factions[r.from]?.color : undefined, (ctrl && polityOf(s, ctrl.polity).mark) || ctrl?.short || '易', r);
        }
        later(() => newsSfx(plan.sound), node ? 350 : 60);
        const readMs = newsReadMs([sp.hl, sp.more, ...rest.map(x => x.text)].join(''));
        let left = readMs;
        clearInterval(timer);
        bar.style.width = '0%';
        timer = window.setInterval(() => {
          if (paused) { if (hoverAt && Date.now() - hoverAt > 12000) { paused = false; hoverAt = 0; } else return; }
          // 后台与旋转遮罩不偷走阅读时间；减少动画也不会缩短正文展示。
          if (document.hidden || commandsBlocked()) return;
          left -= 50; bar.style.width = Math.max(0, 100 - left / (readMs / 1000)) + '%'; if (left <= 0) next();
        }, 50);
      };
      $('#app').append(el);
      gsap.from('#news .nw-head', { opacity: 0, y: -20, duration: 0.35 });
      show(0);
    });
  },

  /** 本月战报要播哪几张卡：先按城合并，再按轻重挑前六张（“只播要紧”只留易主与急报） */
  splashGroups(this: App): NewsGroup[] {
    const s = this.s!;
    const t = this.reportTurn;
    const all = s.reports.filter(r => r.turn === t && (!r.faction || r.faction === s.player));
    const me = topOf(s, s.player);
    const mineNode = (n?: string) => !!n && !!s.cities[n] && topOf(s, s.cities[n].controller) === me;
    // “由你作主”的史实提示只进军情面板，不占战报
    // 易主：本方直辖得失最先；下属、盟友之城的得失（如远方的各省官府失城）与他处易主同列，不再月月占头条
    const direct = (r: ReportEntry) => r.from === s.player || r.to === s.player || (!!r.node && s.cities[r.node]?.controller === s.player);
    const rank = (r: ReportEntry) => (r.cat === '易主' && direct(r) ? 0 : r.urgent && r.cat !== '易主' ? 1 : r.cat === '易主' ? 2 : r.ok !== undefined ? 2 : r.cat === '史事' ? 3 : r.cat === '军报' && mineNode(r.node) ? 4 : r.cat === '人事' ? 5 : r.cat === '军报' ? 6 : r.cat === '交涉' ? 6 : r.cat === '线索' && !r.text.includes('由你作主') ? 7 : 9);
    const cap = this.newsMode === 'major' ? 1 : 7;
    const seen = new Set<string>();
    return groupNews(all.filter(r => rank(r) <= 8))
      .sort((a, b) => rank(a.lead) - rank(b.lead))
      // 史事每月照播，“只播要紧”也不省（那只省一般军报、人事、交涉）
      .filter(g => { const k = splitReport(g.lead).hl; if (seen.has(k)) return false; seen.add(k); return rank(g.lead) <= cap || g.lead.cat === '史事'; })
      .slice(0, 6);
  },

  /** 军报在地图上的动效：陷城有火烟与“破”印；献城、归附、反正只换旗落印；交战才有刀光；围城、解围、退兵、行军各有其形 */
  newsFx(this: App, plan: NewsPlan, node: string, color = '#c8352a', color2 = '#7a6a58', mark = '易', r?: ReportEntry) {
    const m = this.map;
    switch (plan.visual) {
      case 'verdict': {
        // 使者持节而往，到了再落成败之印
        const path = r?.origin && r.origin !== node ? shortestPath(r.origin, node, true) ?? shortestPath(r.origin, node, false) : null;
        const ride = path && path.length ? Math.min(1600, 500 + path.length * 160) : 0;
        if (ride && !isReduced()) m.addFx({ kind: 'envoy', node: r!.origin, path: [r!.origin!, ...path!], color: this.s!.factions[this.s!.player].color, dur: ride });
        m.addFx({ kind: 'verdict', node, ok: !!r?.ok, stamp: plan.stamp, color: this.s!.factions[this.s!.player].color, text: verdictLine(r), dur: 2200, delay: isReduced() ? 0 : ride });
        break;
      }
      case 'breach': m.addFx({ kind: 'capture', node, color, color2, text: mark, dur: 2600, delay: 350 }); this.spoilFx(node, r, plan, 1700); break;
      case 'handover': m.addFx({ kind: 'capture', node, color, color2, text: mark, quiet: true, stamp: plan.stamp, dur: 2400, delay: 300 }); this.spoilFx(node, r, plan, 1500); break;
      case 'clash': m.addFx({ kind: 'clash', node, dur: 1700, delay: 300 }); break;
      case 'siege': m.addFx({ kind: 'ripple', node, color: '#e0503f', dur: 1600, delay: 250 }); m.addFx({ kind: 'stamp', node, text: '围', color: '#a0301f', dur: 1500, delay: 450 }); break;
      case 'lift': m.addFx({ kind: 'ripple', node, color: '#9fd18f', dur: 1600, delay: 250 }); m.addFx({ kind: 'stamp', node, text: '解', color: '#3f7a4a', dur: 1500, delay: 450 }); break;
      case 'camp': m.addFx({ kind: 'camp', node, color: plan.act === 'retreat' ? '#8a7a68' : '#f0cf86', text: plan.act === 'retreat' ? '退' : '营', dur: 1800, delay: 300 }); break;
      case 'event': m.addFx({ kind: 'stamp', node, text: plan.stamp ?? '史', color: plan.sound === 'ev:lament' || plan.sound === 'ev:death' ? '#3a3330' : plan.stamp === '线' ? '#3f6f8f' : '#8c6a35', dur: 1500, delay: 300 }); break;
      default: m.addFx({ kind: 'ripple', node, color: plan.sound === 'urgent' ? '#e0503f' : '#f0cf86', dur: 1400, delay: 300 });
    }
  },

  /** 号令回报：本月派出的使者上路；本月有结果的号令落成败之印；方针、募兵、任命、调拨的实际增减飘在城上 */
  async resultFx(this: App, before: GameState, after: GameState, issued: Order[] = []): Promise<void> {
    const m = this.map, t = before.turn, me = after.player;
    const col = after.factions[me].color;
    let span = 0, first: string | undefined;
    const fast = isReduced();
    // 1. 新派的使者：从出发地沿路去往目标（路远则本月只走到半路）
    for (const ms of after.missions.filter(x => x.issuedTurn === t && x.faction === me)) {
      const o = ms.order;
      const target = o.kind === 'persuade' ? o.node : o.kind === 'envoy' ? after.factions[o.target]?.capital : undefined;
      const from = after.chars[(o as { char?: string }).char ?? '']?.location ?? after.factions[me].capital;
      if (!target || !from || target === from) continue;
      const p = shortestPath(from, target, true) ?? shortestPath(from, target, false);
      if (!p?.length) continue;
      const months = Math.max(1, ms.arriveTurn - ms.issuedTurn);
      const part = [from, ...p].slice(0, Math.max(2, Math.ceil((p.length + 1) / months)));
      if (!fast) m.addFx({ kind: 'envoy', node: from, path: part, color: col, dur: 1700 });
      m.addFx({ kind: 'float', node: part[part.length - 1], text: months > 1 ? `使者在途 · 约 ${months} 月到` : '使者已至', color: '#f0cf86', dur: 1900, delay: fast ? 0 : 1500 });
      first ??= from; span = Math.max(span, 2200);
    }
    // 2. 结果：使者成败、藩镇奉令（同一结果在战报里还会再讲一遍）
    let k = 0;
    const told = new Set(this.splashGroups().map(g => g.lead.node).filter(Boolean) as string[]);
    for (const r of after.reports.filter(x => x.turn === t && x.ok !== undefined && x.node && !told.has(x.node) && (!x.faction || x.faction === me))) {
      const plan = planNews(after, r);
      const delay = fast ? 0 : 300 + k++ * 500;
      m.addFx({ kind: 'verdict', node: r.node, ok: !!r.ok, stamp: plan.stamp, color: col, text: verdictLine(r), dur: 2200, delay });
      setTimeout(() => resultSfx(!!r.ok), delay);
      first ??= r.node; span = Math.max(span, delay + 2200);
    }
    // 3. 方针、募兵、任命、调拨：账上的实际增减，按城按项飘字
    const SHOW: Record<string, string> = { agri: '农业', commerce: '商业', edu: '文教', order: '吏治', minxin: '民心', garrison: '驻军', grain: '粮', silver: '银', wall: '城防' };
    const sum = new Map<string, number>();
    for (const e of after.ledger) {
      // 本月下的号令所致；方针只在本月新定方针的城显示，免得每月满屏飘字
      if (e.turn !== t || !SHOW[e.field] || !((e.src.kind === 'order' && (!e.src.faction || e.src.faction === me)) || (e.src.kind === 'policy' && issued.some(o => o.kind === 'policy' && o.node === e.node)))) continue;
      if (topOf(after, after.cities[e.node]?.controller ?? '') !== topOf(after, me)) continue;
      const key = e.node + '|' + e.field;
      sum.set(key, (sum.get(key) ?? 0) + e.delta);
    }
    const perNode = new Map<string, number>();
    for (const [key, d] of sum) {
      if (Math.abs(d) < (key.endsWith('grain') || key.endsWith('silver') || key.endsWith('garrison') ? 100 : 0.5)) continue;
      const [node, field] = key.split('|');
      const n = perNode.get(node) ?? 0; perNode.set(node, n + 1);
      if (n >= 3) continue;
      const big = field === 'grain' || field === 'silver' || field === 'garrison';
      const delay = fast ? 0 : 400 + n * 380;
      m.addFx({ kind: 'float', node, text: `${SHOW[field]} ${d > 0 ? '+' : '−'}${big ? wan(Math.abs(d)) : Math.round(Math.abs(d) * 10) / 10}`, color: d > 0 ? '#bfe6b7' : '#ffb3a6', dur: 2000, delay, dy: -n * 16 });
      first ??= node; span = Math.max(span, delay + 1800);
    }
    if (!span) return;
    if (first && !fast) m.flyTo(first, Math.max(1.4, Math.min(2.2, m.cam.z)));
    if (span) marchSfx(false);
    await new Promise(res => setTimeout(res, fast ? 600 : Math.min(3400, span)));
  },

  /** 各军本月走过的路：从上次画到的位置出发，沿驿路逐站走到本月所在（开战前已开到战场的，从战场接着走） */
  marchPaths(this: App, before: GameState, after: GameState, approached: Set<string>): Record<string, [number, number][]> {
    const out: Record<string, [number, number][]> = {};
    for (const a of Object.values(after.armies)) {
      const b = before.armies[a.id];
      if (!b) continue;
      const start = this.map.shown[a.id] ?? armyPt(b), end = armyPt(a);
      if (Math.hypot(start[0] - end[0], start[1] - end[1]) < 1) continue;
      // 沿驿路弧线逐站走（与地图上画的路同一条）；最后一段走到路途中所在之处
      let pts: [number, number][] = [start];
      if (!approached.has(a.id)) {
        const i = b.path.indexOf(a.location);
        const via = i >= 0 ? b.path.slice(0, i + 1) : [];
        if (via.length) pts = [start, ...roadPts(b.location, via, legFrac(b)).slice(1)];
        if (a.progress > 0 && a.path.length && (via.length || a.location === b.location)) {
          const t0 = via.length ? 0 : legFrac(b), t1 = legFrac(a);
          pts.push(...roadPts(a.location, [a.path[0]]).filter((_, k, l) => k / (l.length - 1) > t0 && k / (l.length - 1) < t1));
        }
      }
      pts.push(end);
      out[a.id] = pts;
    }
    return out;
  },

  /** 开战之前：镜头飞到战地，参战各军沿路开到阵前，交锋火光一闪，再进战斗画面 */
  async approach(this: App, before: GameState, b: BattleState, approached: Set<string>) {
    const ids = [...b.att.armies, ...b.def.armies].filter(id => before.armies[id]);
    const paths: Record<string, [number, number][]> = {};
    let hops = 0;
    for (const id of ids) {
      const a = before.armies[id];
      const start = this.map.shown[id] ?? armyPt(a), end = nodePt(b.node);
      if (Math.hypot(start[0] - end[0], start[1] - end[1]) < 1) continue;
      const i = a.path.indexOf(b.node);
      const via = i >= 0 ? roadPts(a.location, a.path.slice(0, i + 1), legFrac(a)).slice(1) : [end];
      paths[id] = [start, ...via];
      hops = Math.max(hops, i >= 0 ? i + 1 : 1);
      approached.add(id);
    }
    const fast = isReduced();
    if (fast) this.map.focus(b.node, Math.max(1.8, this.map.cam.z)); else this.map.flyTo(b.node, Math.max(1.8, Math.min(2.6, this.map.cam.z)));
    const dur = Object.keys(paths).length ? (fast ? 400 : Math.min(2200, 900 + hops * 300)) : 0;
    if (dur) {
      // 已经在画面上的位置都保持住：前一场仗开到阵前的军队不会弹回原处
      const keep = this.map.view.anim?.paths ?? {};
      const held: Record<string, [number, number][]> = {};
      for (const [id, p] of Object.entries(keep)) if (!paths[id]) held[id] = [p[p.length - 1], p[p.length - 1]];
      this.map.view.anim = { from: {}, paths: { ...held, ...paths }, t0: this.map.lastTime, dur, hold: true };
      marchSfx(b.att.mix.cav >= 0.35);
      await new Promise(res => setTimeout(res, dur + (fast ? 0 : 450)));
    } else await new Promise(res => setTimeout(res, fast ? 100 : 650));
    this.map.addFx({ kind: 'battle', node: b.node, dur: 900 });
    distantBattle();
    await new Promise(res => setTimeout(res, fast ? 150 : 650));
  },

  /** 得城所获飘在城上：银、粮、降卒、俘将（只给得城一方看） */
  spoilFx(this: App, node: string, r: ReportEntry | undefined, plan: NewsPlan, delay: number) {
    const sp = r?.spoils;
    if (!sp || plan.persp !== 'gain') return;
    const items = [sp.silver >= 1000 ? `+${wan(sp.silver)} 两` : '', sp.grain >= 1000 ? `+${wan(sp.grain)} 石` : '', sp.troops >= 100 ? `+${wan(sp.troops)} ${plan.act === 'breach' ? '降卒' : '兵'}` : '', ...sp.captives.map(n => `俘 ${n}`)].filter(Boolean);
    items.forEach((text, i) => this.map.addFx({ kind: 'float', node, text, color: text.startsWith('俘') ? '#ffd27a' : text.includes('石') ? '#e8d48a' : '#bfe6b7', dur: 2000, delay: isReduced() ? 0 : delay + i * 260, dy: -i * 17 }));
  },

  /* ================= 月度推进 ================= */
  /** 翻月：旧月翻过，新月落下 */
  /** 一方覆亡：天下大事，全屏演出——残旗坠地、旗面裂开、墨色漫开，“某某亡”大字落下，并写亡于何处、首领下落 */
  fallFx(this: App, after: GameState, fid: string): Promise<void> {
    return new Promise(resolve => {
      const f = after.factions[fid];
      const r = after.reports.filter(x => x.act === 'fall' && x.from === fid).pop();
      const lead = after.chars[f.leader];
      const mark = polityOf(after, f.polity).mark || f.short.slice(0, 1);
      const el = h('div', { id: 'fall', role: 'dialog', 'aria-label': `${f.name}覆亡`, style: { '--fc': f.color } as any },
        h('div', { class: 'fall-ink' }),
        h('div', { class: 'fall-banner' }, h('div', { class: 'fall-half l' }, h('b', null, mark)), h('div', { class: 'fall-half r' }, h('b', null, mark)), h('i', { class: 'fall-pole' })),
        h('div', { class: 'fall-text' }, h('h1', null, `${f.short}亡`), h('small', null, `${f.name}${lead ? ` · ${lead.name}` : ''} · ${shortDate(Math.max(0, after.turn - (after.ended ? 0 : 1)))}`), r ? h('p', null, r.text) : null),
        h('div', { class: 'fall-skip' }, '点击继续'));
      $('#app').append(el);
      alarm();
      const gongT = window.setTimeout(() => gong(false), 900);
      const fast = isReduced();
      let done = false;
      // 跳过则不再补响锣（2026-11-28 复核）
      const finish = () => { if (done) return; done = true; clearTimeout(gongT); gsap.to(el, { opacity: 0, duration: 0.4, onComplete: () => { el.remove(); resolve(); } }); };
      el.onclick = finish;
      if (fast) { gsap.from(el, { opacity: 0, duration: 0.3 }); setTimeout(finish, 2600); return; }
      const tl = gsap.timeline({ onComplete: () => setTimeout(finish, 2200) });
      tl.from(el, { opacity: 0, duration: 0.3 })
        .from('#fall .fall-banner', { y: -260, rotate: -6, duration: 0.7, ease: 'power3.in' })
        .to('#fall .fall-banner', { rotate: 14, y: 40, duration: 0.5, ease: 'power2.out' })
        .to('#fall .fall-half.l', { x: -60, rotate: -18, opacity: 0.55, duration: 0.6, ease: 'power2.out' }, '+=0.1')
        .to('#fall .fall-half.r', { x: 60, rotate: 22, y: 30, opacity: 0.55, duration: 0.6, ease: 'power2.out' }, '<')
        .fromTo('#fall .fall-ink', { scale: 0.2, opacity: 0 }, { scale: 1.6, opacity: 0.9, duration: 1.1, ease: 'power2.out' }, '<')
        .from('#fall .fall-text h1', { scale: 2.4, opacity: 0, duration: 0.45, ease: 'back.out(1.4)' }, '-=0.6')
        .from('#fall .fall-text small, #fall .fall-text p', { opacity: 0, y: 12, duration: 0.4, stagger: 0.15 })
        .from('#fall .fall-skip', { opacity: 0, duration: 0.3 });
    });
  },

  monthFlip(this: App, before: GameState, after: GameState): Promise<void> {
    return new Promise(resolve => {
      const pol = polityOf(after, after.factions[after.player].polity);
      const lmA = lunarOf(before.turn), lmB = lunarOf(Math.min(after.turn, TOTAL_TURNS - 1));
      const yearChanged = lmA.year !== lmB.year;
      const face = (cls: string, lm: ReturnType<typeof lunarOf>, turn: number) => h('div', { class: 'flip-face ' + cls },
        h('small', null, `${eraYear(polityOf(after, after.factions[after.player].polity), turn)}`), h('b', null, monthName(lm)), h('em', null, `公元 ${lm.year}`));
      const el = h('div', { id: 'flip' }, h('div', { class: 'flip-card' }, face('old', lmA, before.turn), face('new', lmB, Math.min(after.turn, TOTAL_TURNS - 1))),
        yearChanged ? h('div', { class: 'flip-year' }, `${ganzhiOf(lmB.year)}年 · ${eraYear(pol, Math.min(after.turn, TOTAL_TURNS - 1))}`) : null);
      $('#app').append(el);
      monthSfx(yearChanged);
      // 简化演出：不翻页，新月份淡入片刻即去
      if (isReduced()) { (el.querySelector('.old') as HTMLElement | null)?.remove(); gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.15, onComplete: () => { setTimeout(() => { el.remove(); resolve(); }, yearChanged ? 700 : 350); } }); return; }
      const tl = gsap.timeline({ onComplete: () => { el.remove(); resolve(); } });
      tl.from(el, { opacity: 0, duration: 0.2 })
        .fromTo('#flip .old', { rotateX: 0 }, { rotateX: -90, duration: 0.45, ease: 'power2.in' })
        .fromTo('#flip .new', { rotateX: 90 }, { rotateX: 0, duration: 0.5, ease: 'back.out(1.6)' })
        .from('#flip .flip-year', { opacity: 0, scale: 1.5, duration: 0.4 }, '-=0.2')
        .to(el, { opacity: 0, y: -20, duration: 0.35, delay: yearChanged ? 0.8 : 0.45 });
    });
  },

  /** 月末地图动效：易主冲击波、交战火光、新围城、本方钱粮飘字 */
  monthFx(this: App, before: GameState, after: GameState) {
    const m = this.map;
    const t = before.turn;
    let k = 0;
    const told = new Set(this.splashGroups().map(g => g.lead.node).filter(Boolean) as string[]);
    for (const r of after.reports.filter(x => x.turn === t && x.cat === '易主' && x.node)) {
      const c = after.cities[r.node!];
      const f = after.factions[c?.controller ?? ''];
      if (!c || before.cities[r.node!]?.controller === c.controller || told.has(r.node!)) continue;
      const plan = planNews(after, r);
      m.addFx({ kind: 'capture', node: r.node, color: f?.color ?? '#c8352a', color2: before.factions[before.cities[r.node!]?.controller ?? '']?.color, text: polityOf(after, f?.polity ?? 'none').mark || f?.short || '易', quiet: plan.visual === 'handover', stamp: plan.stamp, dur: 2600, delay: 500 + (k++ % 8) * 260 });
    }
    after.battles.filter(b => b.turn === t && !told.has(b.node)).slice(-12).forEach((b, i) => m.addFx({ kind: 'clash', node: b.node, dur: 1700, delay: 200 + i * 160 }));
    for (const r of after.reports.filter(x => x.turn === t && x.cat === '交涉' && /结盟|停战|议和|和好/.test(x.text) && !/未成|拒/.test(x.text))) {
      const fs = Object.values(after.factions).filter(f => r.text.includes(f.name)).slice(0, 2);
      const node = fs[1]?.capital ?? fs[0]?.capital;
      if (node) m.addFx({ kind: 'treaty', node, color: fs[0]?.color, color2: fs[1]?.color, text: '约', dur: 2600, delay: 700 });
    }
    if (after.battles.some(b => b.turn === t)) setTimeout(distantBattle, 300);
    const me = after.player;
    const lost = Object.keys(after.cities).some(id => before.cities[id]?.controller === me && after.cities[id].controller !== me);
    const won = Object.keys(after.cities).some(id => before.cities[id]?.controller !== me && after.cities[id].controller === me);
    if (lost || won) setTimeout(() => captureSfx(!lost), 650);
    this.musicForState();
    for (const node of Object.keys(after.sieges)) if (!before.sieges[node]) m.addFx({ kind: 'ripple', node, color: '#e0503f', dur: 1600, delay: 900 });
    const cap = after.factions[after.player].capital;
    const b0 = before.cities[cap], a0 = after.cities[cap];
    if (b0 && a0) {
      const ds = a0.silver - b0.silver, dg = a0.grain - b0.grain;
      if (Math.abs(ds) >= 100) m.addFx({ kind: 'float', node: cap, text: `${ds > 0 ? '+' : '−'}${wan(Math.abs(ds))} 两`, color: ds > 0 ? '#bfe6b7' : '#ffb3a6', dur: 1900, delay: 1200 });
      if (Math.abs(dg) >= 100) m.addFx({ kind: 'float', node: cap, text: `${dg > 0 ? '+' : '−'}${wan(Math.abs(dg))} 石`, color: dg > 0 ? '#e8d48a' : '#ffb3a6', dur: 1900, delay: 1500, dy: 18 });
    }
  },
};
