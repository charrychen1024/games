/* 战场输入（规格 A2-7）：选中、下令、拖框多选经由输入层；编队、排队等快捷键的触屏按钮条见 ui/battleTouch.ts（规格 D4-3） */
import { bindGestures } from './bind';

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
