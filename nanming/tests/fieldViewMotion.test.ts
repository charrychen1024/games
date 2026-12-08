import { describe, expect, it } from 'vitest';
import { FieldView } from '../src/ui/fieldView';
import type { FUnit } from '../src/core/field';

const moving = (over: Partial<FUnit> = {}) => ({ id: 'a0', side: 'att', kind: 'inf', name: '前营', troops: 1000, start: 1000,
  morale: 70, stamina: 100, x: 500, y: 700, state: 'move', order: { t: 'retreat' }, hit: 0, engaged: false, ...over } as FUnit);

describe('野战与水战的运动语义', () => {
  it('极近裁剪面之外也不会产生 Infinity / NaN 投影', () => {
    const v = Object.create(FieldView.prototype) as FieldView;
    Object.assign(v, { W: 1440, H: 900, o: { me: 'def' }, sim: { mode: 'field', terrain: 'plain', seed: 7 } });
    for (const y of [-5000, -520, -400, 0, 500, 1300, 5000]) {
      const p = v.P(500, y, 20);
      expect(p.every(Number.isFinite), `${y}: ${p}`).toBe(true);
    }
  });

  it('步态由模拟时间驱动，暂停时不原地走路', () => {
    const gait = (FieldView as unknown as { gait: (t: number, seed: number, moving: boolean) => { frame: number; bob: number } }).gait;
    expect(gait(8, 40, true)).toEqual(gait(8, 40, true));
    expect(gait(8, 40, false)).toEqual({ frame: 0, bob: 0 });
    expect(gait(8.2, 40, true)).not.toEqual(gait(8, 40, true));
  });

  it('撤退和溃退转身，水战与野战一致', () => {
    const facing = (FieldView as unknown as { facing: (u: FUnit, me: 'att' | 'def') => string }).facing;
    expect(facing(moving(), 'att')).toBe('front');
    expect(facing(moving(), 'def')).toBe('back');
    expect(facing(moving({ order: { t: 'attack', target: 'd0' } }), 'att')).toBe('back');
    expect(facing(moving({ state: 'rout' }), 'att')).toBe('front');
  });

  it('船首和尾流方向由朝向决定', () => {
    const bow = (FieldView as unknown as { bowSign: (facing: 'back' | 'front') => number }).bowSign;
    expect(bow('back')).toBe(-1);
    expect(bow('front')).toBe(1);
  });

  it('水战火器船与炮船不再一概写成炮击', () => {
    const action = (FieldView as unknown as { actionName: (u: FUnit, naval: boolean) => string | undefined }).actionName;
    expect(action(moving({ kind: 'gun', state: 'shoot' }), true)).toBe('铳击');
    expect(action(moving({ kind: 'art', state: 'shoot' }), true)).toBe('炮击');
    expect(action(moving({ kind: 'gun', state: 'shoot' }), false)).toBe('射击');
    expect(action(moving({ state: 'melee' }), true)).toBe('接战');
  });
});
