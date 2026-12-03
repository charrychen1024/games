/* 战场输入（规格 A2-7）：选中、下令、拖框多选经由输入层；编队、排队等快捷键在触屏下有对应按钮（具体触屏布局见规格 D4） */
import { h } from '../dom';
import { ic } from '../common';
import { bindGestures } from './bind';
import { cmdAttr } from './commands';

export interface BattlePointer {
  /** 按下（按下即选中、下令，与原来一致）；shift 为排队 */
  press(sx: number, sy: number, shift: boolean): void;
  /** 拖动到（框选） */
  drag(sx: number, sy: number): void;
  /** 松开 */
  release(): void;
  hover(sx: number, sy: number): void;
  /** 右键：取消选择 */
  secondary(): void;
  cancel(): void;
}

/** 战场画布接到输入层：拖框起动距离 8px，拖动时光标照常随悬停变化。返回解绑函数 */
export function bindBattlePointer(cv: HTMLElement, p: BattlePointer): () => void {
  return bindGestures(cv, it => {
    if (it.type === 'press') p.press(it.x, it.y, it.shift);
    else if (it.type === 'pan' && it.fingers === 1) p.drag(it.x, it.y);
    else if (it.type === 'tap' || it.type === 'panEnd') p.release();
    else if (it.type === 'hover') p.hover(it.x, it.y);
    else if (it.type === 'secondary') p.secondary();
    else if (it.type === 'cancel') p.cancel();
  }, { mouseSlop: 8, hoverWhilePan: true });
}

/** 触屏的战场按钮条：排队、下一营、取消选择、编队与唤回（鼠标输入时不显示） */
export function battleTouchBar(o: { run: (id: string, arg?: string) => void; queue: boolean; arm: boolean; setArm: (v: boolean) => void; groups: Record<string, string[]> }): HTMLElement {
  const B = (attrs: Record<string, string>, icon: string, label: string, on: boolean, fn: () => void) => h('button', { class: 'bt-b' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(on), ...attrs, onclick: fn }, ic(icon), h('b', null, label));
  return h('div', { class: 'btouch' },
    B(cmdAttr('b.queue'), 'calendar', '排队', o.queue, () => o.run('b.queue')),
    B(cmdAttr('b.next'), 'target', '下一营', false, () => o.run('b.next', 'Tab')),
    B(cmdAttr('b.deselect'), 'close', '取消', false, () => o.run('b.deselect')),
    B(cmdAttr('b.grpSet'), 'army', '编队', o.arm, () => o.setArm(!o.arm)),
    ...['5', '6', '7', '8', '9'].map(k => B(cmdAttr('b.grpGet', k), 'army', k, !!o.groups[k]?.length, () => { if (o.arm) { o.setArm(false); o.run('b.grpSet', k); } else o.run('b.grpGet', k); })));
}
