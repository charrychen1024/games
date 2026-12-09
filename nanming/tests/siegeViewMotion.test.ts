import { describe, expect, it } from 'vitest';
import { WALL_Y, type SUnit } from '../src/core/siege';
import { RtView } from '../src/ui/rtView';
import { SiegeView } from '../src/ui/siegeView';

const WALL_Z = 78;
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

function unit(order: SUnit['order'], x: number, y: number, state: SUnit['state'] = 'move'): SUnit {
  return { id: 'def-test', side: 'def', kind: 'inf', name: '测试守军', troops: 1000, start: 1000,
    morale: 70, stamina: 100, x, y, order, state, hit: 0, engaged: false };
}

function viewFor(u: SUnit): SiegeView {
  const v = Object.create(SiegeView.prototype) as SiegeView;
  Object.assign(v, { W: 1440, H: 900, dpr: 1, o: { me: 'def' }, sim: { units: [u], seed: 7 }, moveTracks: new Map() });
  return v;
}

describe('守城投影与行军', () => {
  it('城外地面和攻城士兵不会被城内马道额外抬高', () => {
    const v = viewFor(unit({ t: 'reserve' }, 500, 50));
    const got = v.P(500, WALL_Y + 80, 0);
    const ground = RtView.prototype.P.call(v, 500, WALL_Y + 80, 0);
    expect(got[1]).toBeCloseTo(ground[1], 8);
    expect(got[2]).toBeCloseTo(ground[2], 8);
  });

  it('城头守军站在马道内，不与外缘垛口共用一条线', () => {
    const u = unit({ t: 'man', seg: 0 }, 100, WALL_Y, 'wall');
    u.seg = 0;
    const w = viewFor(u).where(u)!;
    expect(w.z).toBe(WALL_Z);
    expect(w.y).toBeLessThan(WALL_Y - 5);
    expect(w.y).toBeGreaterThan(WALL_Y - 35);
  });

  it('城内预备登城时沿马道逐渐升高，抵达城头不瞬移', () => {
    const u = unit({ t: 'man', seg: 0 }, 500, 50);
    const v = viewFor(u);
    const start = v.where(u)!;
    expect(start.z).toBe(0);
    u.x = 350; u.y = 75;
    const middle = v.where(u)!;
    expect(middle.z).toBeGreaterThan(0);
    expect(middle.z).toBeLessThan(WALL_Z);
    u.x = 100.1; u.y = 99.9;
    const before = v.where(u)!;
    u.x = 100; u.y = WALL_Y; u.state = 'wall'; u.seg = 0;
    const arrived = v.where(u)!;
    expect(Math.abs(before.x - arrived.x)).toBeLessThan(1);
    expect(Math.abs(before.y - arrived.y)).toBeLessThan(1);
    expect(Math.abs(before.z - arrived.z)).toBeLessThan(1);
  });

  it('城头回撤经马道下行，不在第一道移动拍跌落墙内', () => {
    const u = unit({ t: 'reserve' }, 100, WALL_Y);
    const v = viewFor(u);
    const start = v.where(u)!;
    expect(start.z).toBe(WALL_Z);
    u.x = 250; u.y = 75;
    const middle = v.where(u)!;
    expect(middle.z).toBeGreaterThan(0);
    expect(middle.z).toBeLessThan(WALL_Z);
    u.x = 500; u.y = 50; u.state = 'inside';
    expect(v.where(u)!.z).toBe(0);
  });

  it('墙顶横向调防始终留在城头', () => {
    const u = unit({ t: 'man', seg: 4 }, 100, WALL_Y);
    const v = viewFor(u);
    expect(v.where(u)!.z).toBe(WALL_Z);
    u.x = 500;
    const middle = v.where(u)!;
    expect(middle.z).toBe(WALL_Z);
    expect(middle.y).toBeLessThan(WALL_Y);
  });

  it('开门出击经城门穿过城墙，不斜穿墙体', () => {
    const u = unit({ t: 'sortie' }, 100, WALL_Y);
    const v = viewFor(u);
    expect(v.where(u)!.z).toBe(WALL_Z);
    u.x = 300; u.y = 150;
    const middle = v.where(u)!;
    expect(middle.z).toBe(0);
    expect(Math.abs(middle.x - 500)).toBeLessThan(35);
    expect(clamp(middle.y, 60, 210)).toBe(middle.y);
  });

  it('守城近景不再绘制底边两侧的突兀民居', () => {
    const v = viewFor(unit({ t: 'reserve' }, 500, 50));
    const houses: [number, number][] = [];
    v.cityHouse = ((_g: CanvasRenderingContext2D, x: number, y: number) => { houses.push([x, y]); }) as SiegeView['cityHouse'];
    const gradient = { addColorStop: () => {} };
    const g = new Proxy({ createLinearGradient: () => gradient }, {
      get: (target, key) => key in target ? target[key as keyof typeof target] : () => {},
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    v.cityStreets(g, () => 0.5);
    expect(houses).toEqual([[150, 46], [850, 46]]);
  });

  it('步态跟随模拟时间，暂停和倍速不会另走一套墙钟动画', () => {
    const gait = (SiegeView as unknown as { gait: (t: number, seed: number, moving: boolean) => { frame: number; bob: number } }).gait;
    expect(gait(12, 30, true)).toEqual(gait(12, 30, true));
    expect(gait(12, 30, false)).toEqual({ frame: 0, bob: 0 });
    expect(gait(12.2, 30, true)).not.toEqual(gait(12, 30, true));
    expect(gait(12, 30, true).frame).toBeGreaterThanOrEqual(0);
    expect(gait(12, 30, true).frame).toBeLessThanOrEqual(1);
  });

  it('回撤、溃退和出击使用行进方向，不倒着走', () => {
    const facing = (SiegeView as unknown as { facing: (u: Pick<SUnit, 'side' | 'state' | 'order'>, me: 'att' | 'def') => string }).facing;
    expect(facing(unit({ t: 'reserve' }, 100, 100), 'def')).toBe('front');
    expect(facing(unit({ t: 'man', seg: 0 }, 500, 50), 'def')).toBe('back');
    expect(facing(unit({ t: 'sortie' }, 100, 100), 'def')).toBe('back');
    const rout = unit({ t: 'retreat' }, 500, 700, 'rout');
    rout.side = 'att';
    expect(facing(rout, 'att')).toBe('front');
    expect(facing(rout, 'def')).toBe('back');
  });
});
