/* 弹窗外壳、本月得失、玩法、图例 */
import type { GameState, Order } from '../../core/types';
import { h, $, clear, wan } from '../dom';
import { closeSelects } from '../widgets';
import gsap from 'gsap';
import { scroll, stampSfx } from '../audio';
import { portrait, unificationProgress } from '../lazy';
import { cardArt, type Chip, cardShow, type ShowCard } from '../cards';
import { scene } from '../lazy';
import type { SceneKind, SceneOpts } from '../scene';
import { shortDate } from '../../core/calendar';
import { isReduced } from '../motion';
import { inputKind } from '../input/bind';
import { nodeName } from '../../core/state';
import { monthSummary, type Delta } from '../../core/summary';
import type { App } from '../app';
import { ic } from '../common';
import { tierFold, DIALOG_DETAIL } from '../layout/tierFold';
import type { Party, Hat } from '../scene';
import { polityOf } from '../../core/regime';
import { isolate } from '../layout/isolate';

export const miscDialog = {
  /* ================= 弹窗 ================= */
  modal(this: App, icon: string, title: string, sub: string, body: (HTMLElement | string | null)[], buttons: { label: string; icon?: string; primary?: boolean; id?: string; disabled?: boolean; onclick: () => void | boolean }[], size?: 'wide') {
    if ($('#modal').classList.contains('hidden')) this.modalOpener = document.activeElement as HTMLElement | null;
    this.forcedModal = false;
    const m = clear($('#modal'));
    m.classList.remove('hidden');
    // 手机：标题栏左侧一枚返回（规格 E2-7）；从列表点进来的详情，返回回到列表（E2-8）。别的档位不显示
    const back = this.backNext; this.backNext = undefined;
    const db = h('div', { class: 'db' }, ...body);
    const dlg = h('div', { class: 'dialog hud' + (size ? ' ' + size : ''), role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dlg-title' },
      h('div', { class: 'dh' }, buttons.length ? h('button', { class: 'dh-back ph-only', type: 'button', 'aria-label': '返回', onclick: () => { this.closeModal(); if (back) setTimeout(back, 0); } }, '‹') : null,
        h('div', { class: 'emb' }, ic(icon)), h('div', null, h('h2', { id: 'dlg-title' }, title), sub ? h('small', null, sub) : null)),
      db);
    // 首屏与详情（规格 E3-1）：说明性的段落归详情，手机上点“详情”才展开
    tierFold(db, 'dlg:' + title, DIALOG_DETAIL);
    // 顶部一幅会动的小画：调用前指定的（sceneNext），否则按图标配
    const sc = this.sceneNext !== undefined ? this.sceneNext : this.s ? this.defaultScene(icon) : null;
    this.sceneNext = undefined;
    if (sc) dlg.prepend(scene(sc.kind, sc.opts).el);
    if (buttons.length) {
      const foot = h('div', { class: 'df' });
      // 取消、关闭：手机上有了返回钮就不再占底栏
      for (const b of buttons) foot.append(h('button', { class: 'btn' + (b.primary ? ' primary' : '') + (!b.primary && /^(取消|关闭)$/.test(b.label) ? ' btn-cancel' : ''), id: b.id, disabled: b.disabled ? true : undefined, onclick: () => { if (b.onclick() !== false) this.closeModal(); } }, b.icon ? ic(b.icon) : null, b.label));
      dlg.append(foot);
    }
    m.append(dlg);
    // 背景不可交互：Tab 与读屏都留在弹窗里（与选势力、旋转遮罩同一套）
    this.modalUndo?.();   // 弹窗里再开弹窗：先还原上一次的 inert，免得关闭后背景一直不可交互
    // 旋转遮罩比弹窗更外层：开着弹窗时竖过来，「竖屏继续」必须点得动（2026-12-05 复核）
    this.modalUndo = isolate([...$('#app').children], [m, $('#toast'), $('#rotate'), $('#tooltip')]);
    m.onclick = e => { if (e.target === m && buttons.length) this.closeModal(); };
    scroll();
    if (isReduced()) gsap.fromTo(dlg, { opacity: 0 }, { opacity: 1, duration: 0.15 });
    else {
      gsap.fromTo(dlg, { scale: 0.88, opacity: 0, y: 12 }, { scale: 1, opacity: 1, y: 0, duration: 0.3, ease: 'back.out(1.7)' });
      gsap.from(dlg.querySelectorAll('.opt, .gopt, .lrow, .slot, .tile'), { opacity: 0, y: 10, duration: 0.25, stagger: 0.03, delay: 0.1 });
    }
    requestAnimationFrame(() => { if (!dlg.contains(document.activeElement)) dlg.querySelector<HTMLElement>('button:not([disabled]):not(.dh-back)')?.focus({ preventScroll: true }); });
    return dlg;
  },

  closeModal(this: App) {
    const done = this.modalDone; this.modalDone = undefined;
    closeSelects(); this.forcedModal = false;
    this.modalUndo?.(); this.modalUndo = null;
    $('#modal').classList.add('hidden'); clear($('#modal'));
    const o = this.modalOpener; this.modalOpener = null;
    if (o && o.isConnected && !o.closest('#modal')) o.focus({ preventScroll: true });
    done?.();
  },

  cancelBtn(this: App) { return { label: '取消', icon: 'close', onclick: () => {} }; },

  /** 按弹窗图标配小场景：遣使劝降是两人对坐，宣战擂鼓，出兵行军，任命招贤授印，钱粮仓廪，方针朝堂 */
  defaultScene(this: App, icon: string): { kind: SceneKind; opts?: SceneOpts } | null {
    const MAP: Record<string, SceneKind> = { war: 'war', envoy: 'parley', persuade: 'parley', army: 'march', urgent: 'march', reinforce: 'march', appoint: 'appoint', seek: 'recruit', recruit: 'recruit',
      trade: 'econ', loan: 'econ', transfer: 'econ', reward: 'econ', policy: 'court', emperor: 'throne', ruins: 'death', hourglass: 'court' };
    const k = MAP[icon];
    if (!k) return null;
    const me = this.party(this.s!.player);
    return { kind: k, opts: { a: me, b: k === 'appoint' ? me : { color: '#7d7466', hat: 'plain' }, seed: this.s!.turn } };
  },

  /** 本月得失：一排资源卡（卡面大字是增减，下附来由小图示）、人物头像卡（落印：来投、殁、被执、俘获）、城池卡（得、失）、战事卡。看完才开始新的一月 */
  showSummary(this: App, before: GameState, after: GameState, issued: Order[] = []): Promise<void> {
    const sm = monthSummary(before, after, after.player, issued);
    const fast = isReduced();
    const WHY_IC: Record<string, string> = { income: 'commerce', upkeep: 'troops', order: 'appoint', policy: 'policy', event: 'event', battle: 'war', siege: 'siege', disaster: 'urgent', diplomacy: 'envoy', market: 'grain', spoil: 'urgent', remit: 'transfer' };
    const sign = (n: number, f: (x: number) => string) => n > 0 ? `+${f(n)}` : n < 0 ? `−${f(-n)}` : '持平';
    const res = (id: string, icon: string, title: string, color: string, d: Delta, f: (x: number) => string, unit: string): ShowCard => {
      const diff = d.after - d.before;
      return { id, title, art: cardArt(icon, color, id.length), color, big: sign(diff, f), bigTone: diff > 0 ? 'up' : diff < 0 ? 'down' : '', sub: `${f(d.after)} ${unit}`,
        chips: [...d.up, ...d.down].map(w => ({ icon: WHY_IC[w.kind] ?? 'info', text: sign(w.v, f), tone: w.v > 0 ? 'good' : 'bad', tip: w.label })) as Chip[] };
    };
    // 户口：增减按口计（万口取整会抹掉小城生息），总数仍写万口
    const popCard = res('ms-pop', 'pop', '户口', '#3f6f8f', { ...sm.pop, before: sm.pop.before * 10000, after: sm.pop.after * 10000 }, wan, '口');
    popCard.sub = `${Math.round(sm.pop.after * 10) / 10} 万口`;
    const resCards = [res('ms-silver', 'silver', '府库', '#b0702a', sm.silver, wan, '两'), res('ms-grain', 'grain', '仓粮', '#5f8a3a', sm.grain, wan, '石'),
      res('ms-troops', 'troops', '兵力', '#7d1a12', sm.troops, wan, '人'), popCard];
    const people: ShowCard[] = sm.people.map(p => { const c = after.chars[p.id], fc = after.factions[c.faction]; return { id: 'p-' + p.id, title: c.name, sub: fc?.short ?? '', art: portrait(c, fc?.color ?? '#6a5a48', fc?.polity ?? 'none'), portrait: true, color: fc?.color, tip: `${c.name} · ${p.tag}`, dim: p.tag === '殁' || p.tag === '被执' || p.tag === '俘获', stamp: ({ 来投: '投', 殁: '殁', 被执: '执', 离去: '去', 俘获: '俘' } as const)[p.tag], stampTone: p.good ? 'good' : 'bad' }; });
    const cities: ShowCard[] = sm.cities.map(x => { const fc = after.factions[after.cities[x.id].controller]; return { id: 'c-' + x.id, title: nodeName(x.id), sub: fc?.short ?? '', art: cardArt('city', fc?.color ?? '#8c6a35', x.id.length), color: fc?.color, stamp: x.gained ? '得' : '失', stampTone: x.gained ? 'good' : 'bad' }; });
    const own = sm.battlesWon + sm.battlesLost + sm.battlesDrawn, vas = sm.vassalWon + sm.vassalLost + sm.vassalDrawn;
    const rec = (w: number, l: number, d: number) => `${w}胜 ${l}负${d ? ` ${d}平` : ''}`;
    const war: ShowCard[] = own || vas ? [{ id: 'ms-war', title: own ? '本部战事' : '诸镇战事', art: cardArt('war', '#7d1a12', 3), color: '#7d1a12',
      big: own ? rec(sm.battlesWon, sm.battlesLost, sm.battlesDrawn) : rec(sm.vassalWon, sm.vassalLost, sm.vassalDrawn), bigTone: (own ? sm.battlesWon >= sm.battlesLost : sm.vassalWon >= sm.vassalLost) ? 'up' : 'down',
      sub: own && vas ? `所属诸镇 ${rec(sm.vassalWon, sm.vassalLost, sm.vassalDrawn)}` : undefined }] : [];
    const band = (icon: string, label: string, el: HTMLElement) => h('div', { class: 'ms-band' }, h('div', { class: 'ms-tag' }, ic(icon), label), el);
    // 要事（2026-12-04 独立审查）：你的一道命令带来了什么、下个月最急的一件事；点一下关掉总结、飞到那座城
    const FIELD: Record<string, [string, string]> = { garrison: ['troops', '驻军'], grain: ['grain', '仓粮'], silver: ['silver', '府库'], wall: ['wall', '城防'], minxin: ['minxin', '民心'], order: ['order', '吏治'], agri: ['agri', '农'], commerce: ['commerce', '商'], edu: ['edu', '文'] };
    const clip = (t: string, n = 14) => { const x = t.replace(/^【[^】]*】/, '').replace(/（[^）]*）/g, '').split(/[。；]/)[0]; return x.length > n ? x.slice(0, n) + '…' : x; };
    const go = (node: string) => { this.summaryGo = node; this.closeModal(); };
    const tile = (id: string, tone: string, icon: string, tag: string, big: string, label: string, node: string) =>
      h('button', { class: 'ms-focus-t ' + tone, id, type: 'button', 'data-node': node, onclick: () => go(node) },
        h('span', { class: 'mf-tag' }, ic(icon), tag), h('b', { class: 'mf-big' }, big), h('span', { class: 'mf-lb' }, label), h('span', { class: 'mf-city' }, ic('locate'), nodeName(node)));
    const hit = sm.hit, nx = sm.next;
    const hitTile = hit ? (() => {
      if (hit.ok !== undefined) return tile('ms-hit', hit.ok ? 'up' : 'down', 'appoint', '你的命令', hit.ok ? '成' : '未成', clip(hit.text), hit.node);
      const [icn, nm] = FIELD[hit.field!] ?? ['appoint', ''];
      const big = ['garrison', 'grain', 'silver'].includes(hit.field!) ? sign(hit.delta!, wan) : sign(hit.delta!, x => String(Math.round(x * 10) / 10));
      return tile('ms-hit', hit.delta! > 0 ? 'up' : 'down', icn, '你的命令', `${nm} ${big}`, clip(hit.text), hit.node);
    })() : null;
    const nextTile = nx ? tile('ms-next', 'warn', 'urgent', '下月最急', ({ siege: '被围', starve: '缺粮', urgent: '急报' } as const)[nx.why], clip(nx.text), nx.node) : null;
    const focus = hitTile || nextTile ? h('div', { class: 'ms-focus' }, hitTile, nextTile) : null;
    return new Promise(res2 => {
      this.modal('calendar', '本月得失', shortDate(before.turn), [
        h('div', { class: 'ms-wrap', id: 'month-summary' },
          focus ? band('goal', '要事', focus) : null,
          // 一统进度每月露一次（2026-12-05 审查 H6：胜负与中期目标此前只在 tooltip 与外交页里）
          (() => {
            const u = unificationProgress(after);
            const pct = Math.round(u.held / Math.max(1, u.total) * 100);
            return h('div', { class: 'ms-unity', id: 'ms-unity' },
              h('span', { class: 'mu-tag' }, ic('factions'), '一统天下'),
              h('b', { class: 'mu-n' }, `${u.held}`, h('small', null, ` / ${u.total} 城`)),
              h('div', { class: 'mu-bar' }, h('i', { style: { width: pct + '%' } })),
              h('span', { class: 'mu-note' }, u.vassalOf ? `含直辖与归附 · 奉${after.factions[u.vassalOf]?.short ?? ''}号令，须先自立` : u.rivals.length ? `含直辖与归附 · 尚有对手 ${u.rivals.length} 家` : '含直辖与归附 · 天下已归一家'));
          })(),
          band('silver', '钱粮', cardShow(resCards, 'res')),
          people.length ? band('chars', '人物', cardShow(people, 'ppl')) : null,
          cities.length || war.length ? band(cities.length ? 'city' : 'war', cities.length && war.length ? '城池战事' : cities.length ? '城池' : '战事', cardShow([...cities, ...war], 'cty')) : null)],
        [{ label: '开始新的一月', icon: 'next', primary: true, id: 'summary-ok', onclick: () => {} }], 'wide');
      this.modalDone = () => res2();
      // 回车照旧是“开始新的一月”：焦点不落在“要事”钮上
      requestAnimationFrame(() => ($('#summary-ok') as HTMLElement | null)?.focus({ preventScroll: true }));
      if (!fast) {
        gsap.from('#month-summary .ms-focus-t', { x: -30, opacity: 0, duration: 0.35, stagger: 0.1, ease: 'back.out(1.6)', clearProps: 'transform,opacity' });
        gsap.from('#month-summary .gcard', { y: 60, rotateY: 90, opacity: 0, duration: 0.45, stagger: 0.07, ease: 'back.out(1.5)', clearProps: 'transform,opacity' });
        gsap.from('#month-summary .gc-stamp', { scale: 3, opacity: 0, rotate: -30, duration: 0.3, stagger: 0.08, delay: 0.6, ease: 'back.out(2)', onStart: () => stampSfx() });
        gsap.from('#month-summary .gc-big', { scale: 1.8, opacity: 0, duration: 0.35, stagger: 0.07, delay: 0.35, ease: 'back.out(2)' });
      }
    });
  },

  openAbout(this: App) {
    const step = (icon: string, title: string, text: string) => h('div', { class: 'lrow' }, h('div', { class: 'coin', style: { background: '#7d1a12' } }, ic(icon)), h('div', { class: 'nm' }, h('b', null, title), h('small', null, text)));
    // 2026-12-06 主创反馈：新增的操作（军队、顶栏各入口、战斗控制、存档与界面）原来没写进来，按四组补齐
    const sec = (t: string) => h('div', { class: 'lsec' }, t);
    this.modal('help', '玩法', '一月一回合', [h('div', { class: 'list' },
      sec('一月循环'),
      step('city', '点城池', '看实控、所奉、驻军、钱粮；下方政令台就是这座城能做的事'),
      step('policy', '下命令', '方针 · 募兵 · 裁兵 · 调拨 · 任命 · 招贤 · 粜籴 · 劝饷 · 撤离。先显代价与预估，月末前可撤回'),
      step('order', '政令有额度', '顶栏「政令」写着本月已用几道；点它展开命令列表，可逐条复核或撤回'),
      step('next', '结束本月', '各方同时行动；随后播战报、看本月得失'),
      step('why', '钱粮来由', '每笔变化都有出处，红框是你的命令；追到源头那一月'),
      step('event', '史事 · 时事', '史事合乎史实时触发；时事按本局局势而生（灾异、民心、索饷、来投、丰收……），常要你决断'),
      step('ask', '本方大事你点头', '守将请降／请弃城、敌使劝降你的城、继承明室正统要不要拥立，都停下来问你；不准便死守，另有军心代价'),
      sec('地图与军队'),
      step('army', '军队', '左下「军」或点地图上的军旗：看主将、兵力、粮秣与所在；行军、进攻、攻城都在此下令'),
      step('envoy', '号令下属', '四镇等下属之军不受直接调遣，要先「号令」，其是否听命看粮饷与态度'),
      step('factions', '外交', '顶栏「外交」：停战、结盟、赠礼、遣使劝降，并看各家城池多寡'),
      step('chars', '人物 · 在途', '「人物」看谁能领兵治城、谁被俘；「在途」看运送、出使与行军几时到'),
      step('report', '军情', '顶栏「报」：按急报／军报／内政等分类回看，可跳到事发之城'),
      sec('战斗'),
      step('war', '怎么打', '点选一营，再点敌营、城段或地面下令；也可用「全军进攻／死守」按兵种给各营下令'),
      step('auto', '战斗控制', '暂停看局面、1×／2×／4× 倍速；擂鼓、劝降有时机，也可「交部将代打」，战机来时仍停下问你'),
      step('withdraw', '守不住时', '战中「弃城」自己挑退往哪座城：带走守军八成、府库半数，交战营伍再折一成五；月末政令台的「撤离／突围」另可带粮、迁民、焦土'),
      sec('操作'),
      // 分设备写清（2026-12-06 代码审查：电脑玩家不看 README 就不知道右键出征、空格暂停）
      ...(inputKind() === 'touch'
        ? [step('pointing', '触屏', '点城池／军旗即选中；出征等选目标时第一次点只预览路线，再点同一处才下令，点别处或「取消」作罢'),
           step('map', '地图手势', '单指拖动、双指缩放；长按看说明。右缘 +／− 与全屏钮备用'),
           step('war', '战中', '点营卡或场上营伍选中，再点敌营／城段／地面下令；「全选」后可一齐下令')]
        : [step('pointing', '鼠标', '左键选中；选目标时右键或 Esc 取消；悬停看说明'),
           step('map', '键盘', '空格暂停／继续，1／2／4 倍速，N／Shift+N 走城，Enter 确认，Esc 关闭；Shift 排队下令'),
           step('war', '战中', '点营卡或场上营伍选中，再点敌营／城段／地面下令；Tab 在营卡间移动')]),
      sec('界面与存档'),
      step('save', '存档', '开局与每月自动存档，另有三个手动位；菜单里可导出／导入文件留底'),
      step('sound', '设置', '画质、字号、简化演出、音量与战斗默认交由部将；手机上另有网页全屏与「添加到主屏幕」'),
    ), h('div', { class: 'about-sign' }, h('span', { class: 'slogan' }, '山河半壁，天命未定'), h('span', { class: 'by' }, '一尾小石斑 作'))],
    // 方案 4.2：标题页可重看入幕序章（不改“已看过”）；对局里可重开本局地图教学（只重置教学，不动局势）
    [{ label: '开始', icon: 'ok', primary: true, onclick: () => {} },
      this.s
        ? { label: '重开地图教学', icon: 'goal', id: 'about-reteach', onclick: () => { setTimeout(() => this.restartHint(), 0); } }
        : { label: '重看入幕', icon: 'event', id: 'about-prologue', onclick: () => { setTimeout(() => { void import('../screens/prologue').then(m => m.showPrologue(this, { replay: true })).then(() => this.openAbout(), () => this.openAbout()); }, 0); } }]);
  },

  /** 设置与“关于”按需加载（规格 C6-1、C6-3） */
  openSettings(this: App) { void import('./settings').then(m => m.openSettings(this), () => this.toast('界面载入失败，请刷新页面后继续', 'info', 'alert')); },
  openInfo(this: App) { void import('./settings').then(m => m.openInfo(this), () => this.toast('界面载入失败，请刷新页面后继续', 'info', 'alert')); },

  /* ================= 图例 ================= */
  toggleLegend(this: App, force?: boolean) {
    const el = $('#legend');
    const show = force ?? el.classList.contains('hidden');
    el.classList.toggle('hidden', !show);
    if (show) {
      const sw = (cls: string) => h('i', { class: 'sw ' + cls });
      const row = (sample: HTMLElement, b: string, t: string) => h('div', { class: 'lg-row' }, sample, h('div', null, h('b', null, b), h('small', null, t)));
      clear(el).append(
        h('div', { class: 'lg-h' }, ic('map'), h('b', null, '图例'), h('button', { class: 'x', 'aria-label': '关闭', onclick: () => this.toggleLegend(false) }, ic('close'))),
        row(sw('emb'), '城池', '底座颜色 = 实际控制者；旗上字 = 所奉政权'),
        row(sw('tint'), '控制范围示意', '按离城远近自动划分，不是考据过的府县辖境'),
        row(sw('solid'), '实线', '不同政权之间'),
        row(sw('dash'), '虚线', '同一政权下，不同军镇或官府之间'),
        row(sw('q'), '归属待考', '开局归属尚无定论，点城可看考据说明'),
        row(sw('siege'), '被围', '城外有敌军围困，钱粮送不进也运不出'),
        row(sw('road'), '驿路', '陆路行军与运粮'),
        row(sw('sea'), '海路', '有水师方可通行'),
        h('div', { class: 'note' }, '海岸、山川、河道依据真实地理数据；疆界只是示意。'),
      );
      gsap.from(el, { opacity: 0, y: -10, duration: 0.25 });
    }
    if (this.s) this.renderTop();
  },

  /** 某势力在小场景里的样子：旗色、字号、冠帽 */
  party(this: App, fid: string | undefined): Party {
    const s = this.s!, f = fid ? s.factions[fid] : undefined;
    if (!f) return { color: '#7d7466', hat: 'plain' };
    const hat: Hat = f.polity === 'qing' ? 'qing' : f.polity === 'shun' || f.polity === 'xi' ? 'shun' : f.polity === 'ming' ? 'ming' : 'plain';
    return { color: f.color, mark: polityOf(s, f.polity).mark || f.short, hat };
  },
};
