/* 人物：名册、人物卡、俘虏 */
import type { Order, Character } from '../../core/types';
import { h, signed } from '../dom';
import gsap from 'gsap';
import { click } from '../audio';
import { hashKeys } from '../../core/rng';
import type { SceneKind, Party, Hat } from '../scene';
import { traitsOf, TRAITS } from '../../core/people';
import { shortDate } from '../../core/calendar';
import { isReduced } from '../motion';
import { nodeName } from '../../core/state';
import { polityOf } from '../../core/regime';
import type { App } from '../app';
import { ic, face, radar } from '../common';

export const peopleDialog = {
  openChars(this: App, group: 'mine' | 'vassal' | 'others' | 'prisoners' = 'mine') {
    const s = this.s!;
    const held = Object.values(s.chars).filter(c => c.status === 'captured' && c.captor === s.player);
    const tabs = h('div', { class: 'tabs', style: { margin: '0 0 10px' } }, ...([['mine', 'chars', '本方'], ['vassal', 'urgent', '诸镇'], ['others', 'factions', '他方'], ['prisoners', 'prisoner', `俘虏${held.length ? ' ' + held.length : ''}`]] as const)
      .map(([k, icon, n]) => h('button', { class: 'tab' + (k === group ? ' on' : ''), onclick: () => { this.closeModal(); this.openChars(k); } }, ic(icon), n)));
    const list = group === 'prisoners' ? held : Object.values(s.chars).filter(c => c.status !== 'offstage' && (group === 'mine' ? c.faction === s.player : group === 'vassal' ? s.factions[c.faction]?.overlord === s.player : c.faction !== s.player && s.factions[c.faction]?.overlord !== s.player && s.factions[c.faction] && !s.factions[c.faction].defunct && (s.factions[c.faction].leader === c.id || c.ab.wang >= 60)))
      .sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active') || Number(s.factions[b.faction]?.leader === b.id) - Number(s.factions[a.faction]?.leader === a.id) || Math.max(b.ab.tong, b.ab.zheng) - Math.max(a.ab.tong, a.ab.zheng));
    const grid = h('div', { class: 'roster' });
    for (const c of list) {
      const f = s.factions[c.faction];
      const best = ([['统', c.ab.tong], ['政', c.ab.zheng], ['谋', c.ab.mou], ['外', c.ab.wai]] as const).slice().sort((x, y) => y[1] - x[1])[0];
      const post = Object.values(s.cities).find(x => x.governor === c.id)?.id;
      const leads = Object.values(s.armies).find(a => a.commander === c.id);
      grid.append(h('button', { class: 'rcard' + (c.status !== 'active' ? ' gone' : ''), 'data-char': c.id, style: { '--cc': f?.color ?? '#6a5a48' } as any, onclick: () => { click(); this.openChar(c.id); } },
        face(s, c.id, 96, 'rface'),
        f?.leader === c.id ? h('span', { class: 'r-lead' }, ic('crown')) : null,
        c.status !== 'active' ? h('span', { class: 'r-st' }, c.status === 'captured' ? '被执' : '已故') : null,
        h('b', null, c.name), h('small', null, leads ? `统 ${leads.name}` : post ? `守${nodeName(post)}` : c.title),
        h('div', { class: 'r-stat' }, h('span', null, `${best[0]} ${best[1]}`), group !== 'others' ? h('span', { class: c.att.loyalty >= 60 ? 'up' : 'down' }, `忠 ${Math.round(c.att.loyalty)}`) : null),
        traitsOf(c).length ? h('div', { class: 'r-traits' }, ...traitsOf(c).map(t => h('i', { class: TRAITS[t].tone, 'data-tip': `${TRAITS[t].name}：${TRAITS[t].desc}` }, TRAITS[t].name))) : null,
        group === 'prisoners' ? this.prisonerBtns(c) : null));
    }
    const empty = group === 'prisoners' ? '眼下没有俘虏。城破被执、阵前被擒、扣下的敌使都会押到这里，由你劝降、索赎、释放或处斩。' : '无';
    this.modal('chars', '人物', group === 'prisoners' ? `${list.length} 人在押 · 点“处置”看各种处置的后果与成算；月末施行` : `${list.length} 人 · 点人物看档案`, [tabs, list.length ? grid : h('div', { class: 'note' }, empty)], [{ label: '关闭', icon: 'close', onclick: () => {} }], 'wide');
    gsap.from('#modal .rcard', { opacity: 0, y: 20, scale: 0.9, duration: 0.3, stagger: 0.02, ease: 'back.out(1.6)' });
  },

  openChar(this: App, id: string) {
    const s = this.s!;
    const c = s.chars[id];
    const f = s.factions[c.faction];
    const own = c.faction === s.player || f?.overlord === s.player;
    const pol = f ? polityOf(s, f.polity) : null;
    const post = Object.values(s.cities).find(x => x.governor === c.id)?.id;
    const leads = Object.values(s.armies).find(a => a.commander === c.id);
    const bar = (label: string, v: number, good: boolean, icon: string) => h('div', { class: 'p-bar' }, ic(icon), h('span', null, label), h('div', { class: 'meter' }, h('i', { style: { width: Math.max(0, Math.min(100, v)) + '%', background: good ? 'var(--green)' : 'var(--red-2)' } })), h('b', null, String(Math.round(v))));
    const card = h('div', { class: 'profile', style: { '--cc': f?.color ?? '#6a5a48' } as any },
      h('div', { class: 'p-left' },
        face(s, c.id, 210, 'pface'),
        h('div', { class: 'p-seal', style: { background: f?.color ?? '#555' } }, pol?.mark || f?.short || '?'),
        c.status !== 'active' ? h('div', { class: 'p-ribbon' }, c.status === 'captured' ? '被 执' : '已 故') : null,
        h('div', { class: 'p-name' }, c.name), h('div', { class: 'p-title' }, c.title)),
      h('div', { class: 'p-right' },
        h('div', { class: 'tags', style: { marginTop: '0' } },
          h('span', { class: 'tag' }, ic('factions'), f?.name ?? '无所属'),
          h('span', { class: 'tag', style: { cursor: 'pointer' }, onclick: () => { this.closeModal(); this.map.flyTo(c.location, Math.max(this.map.cam.z, 2.2)); this.selectNode(c.location); } }, ic('locate'), nodeName(c.location)),
          f?.leader === c.id ? h('span', { class: 'tag' }, ic('crown'), '主君') : null,
          post ? h('span', { class: 'tag' }, ic('appoint'), `主官 · ${nodeName(post)}`) : null,
          leads ? h('span', { class: 'tag' }, ic('army'), `统 ${leads.name}`) : null),
        c.gen ? h('div', { class: 'p-gen' }, ic('info'), '本局生成之人（非史籍人物），履历为本局所拟') : null,
        h('div', { class: 'p-bio' }, '“', c.bio, '”'),
        this.traitChips(c),
        h('div', { class: 'p-mid' }, radar(c.ab), h('div', { class: 'p-abil' }, ...([['统军', c.ab.tong, 'army'], ['政务', c.ab.zheng, 'admin'], ['谋略', c.ab.mou, 'event'], ['外交', c.ab.wai, 'envoy'], ['威望', c.ab.wang, 'crown']] as const)
          .map(([k, v, icon]) => h('div', { class: 'pa' }, ic(icon), h('span', null, k), h('b', { class: v >= 70 ? 'hi' : v < 40 ? 'lo' : '' }, String(v)))))),
        own ? h('div', { class: 'p-bars' }, bar('忠诚', c.att.loyalty, c.att.loyalty >= 50, 'morale'), bar('降意', c.att.surrender, c.att.surrender < 40, 'prisoner'), bar('主战', (c.att.hawk + 100) / 2, true, 'war')) : h('div', { class: 'note' }, '敌方人物的心思不得而知。'),
      ));
    const body: HTMLElement[] = [card];
    if (own && c.attLog.length) {
      const rows = h('div', { class: 'p-log', id: 'att-log' });
      for (const l of [...c.attLog].reverse().slice(0, 12)) rows.append(h('div', { class: 'pl' }, h('em', null, shortDate(l.turn)), h('span', null, l.reason),
        h('b', { class: (l.field === 'surrender' ? -l.delta : l.delta) >= 0 ? 'up' : 'down' }, `${{ loyalty: '忠', surrender: '降', hawk: '战' }[l.field]} ${signed(l.delta)}`)));
      body.push(h('div', { class: 'sec-title' }, ic('history'), '心迹'), rows);
    }
    // 顶部小画：此人此刻在做什么——主君登基、统兵行军、主官授印、被执下狱、已故国丧、闲居武将练兵、闲居文臣灯下著书
    {
      const me = this.party(c.faction);
      const kind: SceneKind = c.status === 'dead' ? 'death' : c.status === 'captured' ? 'prison' : f?.leader === c.id ? 'throne' : leads ? 'march' : post ? 'appoint' : c.ab.tong > c.ab.zheng + 5 ? 'recruit' : 'study';
      this.sceneNext = { kind, opts: { a: { ...me, hat: c.female ? 'plain' : me.hat }, b: kind === 'prison' ? this.party(c.captor) : me, seed: hashKeys(c.id) % 1000, hero: kind === 'march' || kind === 'recruit' } };
    }
    const dlg = this.modal('person', c.name, `${f?.name ?? ''} · ${c.title}`, body, [{ label: '人物', icon: 'chars', onclick: () => { setTimeout(() => this.openChars(c.faction === s.player ? 'mine' : f?.overlord === s.player ? 'vassal' : 'others'), 0); } }, { label: '关闭', icon: 'close', onclick: () => {} }], 'wide');
    dlg.classList.add('pdlg');
    // 生平逐字显出；头像缓缓呼吸、隔一阵扫过一道光（CSS）
    const bio = dlg.querySelector('.p-bio') as HTMLElement | null;
    if (bio && !isReduced()) {
      const full = bio.textContent ?? '';
      const o = { n: 0 };
      bio.style.minHeight = bio.offsetHeight + 'px';
      gsap.to(o, { n: full.length, duration: Math.min(2.4, full.length * 0.03), delay: 0.5, ease: 'none', onUpdate: () => { if (bio.isConnected) bio.textContent = full.slice(0, Math.round(o.n)) + (o.n < full.length ? '▍' : ''); } });
    }
    gsap.fromTo(card, { rotateY: -70, opacity: 0 }, { rotateY: 0, opacity: 1, duration: 0.55, ease: 'back.out(1.3)' });
    gsap.from(dlg.querySelector('.p-seal'), { scale: 3, rotate: -40, opacity: 0, duration: 0.45, delay: 0.35, ease: 'back.out(2)' });
    gsap.from(dlg.querySelectorAll('.p-bar .meter i, .pa'), { scaleX: 0, opacity: 0, transformOrigin: 'left', duration: 0.4, stagger: 0.04, delay: 0.3 });
  },

  /** 俘虏卡下的三个处置：劝降（把握）、释放、处斩；已排的显示为已定 */
  prisonerBtns(this: App, c: Character): HTMLElement {
    const s = this.s!;
    const queued = this.orders.find(o => o.kind === 'prisoner' && o.char === c.id) as Extract<Order, { kind: 'prisoner' }> | undefined;
    const held = s.turn - (c.capturedAt ?? s.turn);
    const NAME = { recruit: '劝降', release: '释放', execute: '处斩', ransom: '索赎' } as const;
    const open = (e: Event) => { e.stopPropagation(); click(); this.formPrisoner(c.id); };
    return h('div', { class: 'pr-acts' },
      h('small', { class: 'pr-held' }, `原属${s.factions[c.faction]?.short ?? '—'} · 在押 ${held} 月`),
      queued
        ? h('span', { class: 'pr-b on', role: 'button', id: 'pr-q-' + c.id, 'data-tip': '月末结算时施行；点此改换或撤销', onclick: open }, `已定：${NAME[queued.act]} · 月末见分晓`)
        : h('span', { class: 'pr-b', role: 'button', id: 'pr-open-' + c.id, onclick: open }, ic('prisoner'), '处置'));
  },

  /** 某势力在小场景里的样子：旗色、字号、冠帽 */
  party(this: App, fid: string | undefined): Party {
    const s = this.s!, f = fid ? s.factions[fid] : undefined;
    if (!f) return { color: '#7d7466', hat: 'plain' };
    const hat: Hat = f.polity === 'qing' ? 'qing' : f.polity === 'shun' || f.polity === 'xi' ? 'shun' : f.polity === 'ming' ? 'ming' : 'plain';
    return { color: f.color, mark: polityOf(s, f.polity).mark || f.short, hat };
  },
};
