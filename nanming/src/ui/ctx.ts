/* 面板与表单取数、下令的接口（规格 A1-4）。App 实现它；换外壳（平板、手机布局）时，面板内容只经由这里与主控打交道。 */
import type { GameState, Order } from '../core/types';
import type { MapRenderer } from '../render/map';

export interface Ctx {
  /** 当前局势；标题画面时为 null */
  readonly s: GameState | null;
  /** 本月已排的命令 */
  readonly orders: Order[];
  readonly map: MapRenderer;
  /** 月末结算进行中（此时不受理新命令） */
  readonly resolving: boolean;
  /** 排令后的预计局势 */
  proj(): GameState;
  /** 下一道令（同目标的旧令会被替换） */
  issue(o: Order): void;
  /** 撤一道令 */
  revoke(id: string): void;
  /** 选中城池并打开城池面板 */
  select(node: string): void;
  /** 选中军队 */
  selectArmy(id: string): void;
  /** 局势或命令有变：重画顶栏、令旗、面板、军队栏、图层 */
  refresh(): void;
  toast(text: string, icon?: string, kind?: 'alert'): void;
  modal(icon: string, title: string, sub: string, body: (HTMLElement | string | null)[], buttons: { label: string; icon?: string; primary?: boolean; id?: string; onclick: () => void | boolean }[], size?: 'wide'): void;
  closeModal(): void;
}
