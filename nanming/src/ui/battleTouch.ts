/* 战场触屏操作条（规格 D4-3）：只在 data-input=touch 时显示，随战斗分包按需加载。
 * 全选；排队（替代 Shift）；下一营；取消选择（替代右键）；暂停与速度。
 * 2026-12-05 玩家实测：编队一、二、三太繁琐，已去掉；多营下令用框选或全选。 */
import { h } from './dom';
import { ic } from './common';
import { cmdAttr } from './input/commands';
import { SEGMENTS, GATE_SEG, type SUnit } from '../core/siege';

/** 触屏点按每营的半径下限（规格 D4-4）；手机放大到 24px（E4-2） */
export const TOUCH_UNIT_R = 22;
export const PHONE_UNIT_R = 24;

/** 速度档：手机多一档慢速 ½×，默认即此档（规格 E4-3） */
export const speedsOf = (slow: boolean) => slow ? [0.5, 1, 2, 4] : [1, 2, 4];
export const speedLabel = (v: number) => String(v);

/** 几营重叠时取哪一营（纯函数）：优先我军中离点按处最近的一营，没有我军才取最近的（规格 D4-4） */
export function preferUnit(hits: { id: string; side: string; d: number }[], side: string): string | undefined {
  const by = (xs: typeof hits) => [...xs].sort((a, b) => a.d - b.d)[0]?.id;
  return by(hits.filter(x => x.side === side)) ?? by(hits);
}

export interface TouchBarOpts {
  run: (id: string, arg?: string) => void;
  queue: boolean;
  paused: boolean;
  speed: number;
  /** 当前是否在交战（布阵时只有全选、取消可用） */
  fight: boolean;
  /** 能否排队下令（只有野战、水战有命令队列；攻守城不显示此钮） */
  queueable: boolean;
  /** 手机：多一档慢速 */
  slow?: boolean;
}

export function battleTouchBar(o: TouchBarOpts): HTMLElement {
  const B = (attrs: Record<string, string>, icon: string, label: string, on: boolean, fn: () => void, id?: string) =>
    h('button', { class: 'bt-b' + (on ? ' on' : ''), type: 'button', id, 'aria-pressed': String(on), ...attrs, onclick: fn }, ic(icon), h('b', null, label));
  const sp = speedsOf(!!o.slow), cur = sp.indexOf(o.speed);
  const nextSpeed = String(sp[(cur + 1) % sp.length]);
  return h('div', { class: 'btouch', id: 'btouch' },
    B(cmdAttr('b.all'), 'army', '全选', false, () => o.run('b.all'), 'bt-all'),
    o.queueable ? B(cmdAttr('b.queue'), 'calendar', '排队', o.queue, () => o.run('b.queue'), 'bt-queue') : null,
    B(cmdAttr('b.next'), 'target', '下一营', false, () => o.run('b.next', 'Tab'), 'bt-next'),
    B(cmdAttr('b.deselect'), 'close', '取消', false, () => o.run('b.deselect'), 'bt-deselect'),
    ...(o.fight ? [
      B(cmdAttr('b.pause'), o.paused ? 'play' : 'hourglass', o.paused ? '继续' : '暂停', o.paused, () => o.run('b.pause'), 'bt-pause'),
      B(cmdAttr('b.speed', nextSpeed), 'next', `${o.paused && !o.slow ? 1 : speedLabel(o.speed)}×`, o.speed > 1 && !o.paused, () => o.run('b.speed', nextSpeed), 'bt-speed'),
    ] : []));
}

/** 一营负责的城段（纯函数，2026-12-04 独立审查）：攻方按所攻、所炮击、所压制之段（撞门为门段，登城、攀城按所在段），守方城头按所在位置；其余为 null */
export function respSeg(u: Pick<SUnit, 'side' | 'order' | 'state' | 'seg' | 'x'>): number | null {
  const o = u.order as { t: string; seg?: number };
  if (o.t === 'ram' || u.state === 'ram') return GATE_SEG;
  if (o.seg !== undefined) return o.seg;
  if (u.seg !== undefined && (u.state === 'climb' || u.state === 'wall' || u.state === 'inside')) return u.seg;
  if (u.side === 'def' && u.state === 'wall') return Math.max(0, Math.min(SEGMENTS - 1, Math.floor(u.x / (1000 / SEGMENTS))));
  return null;
}

/** 营头读数的样子（纯函数）：小屏（compact）敌军为红底燕尾旗、左侧旗杆垂到本营，我军为深底金框牌；大屏照旧（深底、左侧色条） */
export function labelLook(mine: boolean, compact: boolean): { shape: 'box' | 'flag'; fill: string; edge: string; frame: boolean; pole: boolean } {
  if (!compact) return { shape: 'box', fill: mine ? 'rgba(20,12,6,0.86)' : 'rgba(70,14,8,0.86)', edge: mine ? '#e8c26a' : '#e0503f', frame: false, pole: false };
  return mine ? { shape: 'box', fill: 'rgba(16,12,8,0.9)', edge: '#e8c26a', frame: true, pole: false } : { shape: 'flag', fill: 'rgba(158,30,20,0.94)', edge: '#ffcfb8', frame: false, pole: true };
}
