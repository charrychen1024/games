/* 命令注册表（规格 A2-3、验收 A-V6）：凡有快捷键的功能都在这里登记编号、名称、图标、快捷键与屏幕按钮。
 * 键盘与屏幕按钮都经由注册表：按键查表得到命令，再交给所在画面提供的处理器执行；处理器的 when 即“当前是否可用”。
 * 屏幕按钮带 data-cmd="<编号>"（同一命令多枚按钮时再带 data-arg），保证触屏上每个快捷键都有对应按钮。
 * 纯数据与纯函数；仅统一入口读取全局旋转遮罩状态，遮住时不把任何按键交给地图或战场。 */

export type Scope = 'map' | 'battle';

export interface KeyLike { key: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }

export interface Command {
  id: string;
  name: string;
  icon: string;
  scope: Scope;
  /** 给人看的快捷键写法 */
  keys: string;
  /** 匹配 e.key；null 为修饰键（如 Shift 排队），不单独成键 */
  key: RegExp | null;
  /** 须按住 Ctrl（或 ⌘） */
  ctrl?: boolean;
  /** 只是键盘焦点切换、没有对应功能按钮的，写明理由（触屏直接点按即可） */
  noButton?: string;
}

const C = (scope: Scope, id: string, name: string, icon: string, keys: string, key: RegExp | null, extra: Partial<Command> = {}): Command => ({ id, name, icon, scope, keys, key, ...extra });

/** 顺序即匹配优先级：同一按键对应多个命令时（如 1～9），取第一个“当前可用”的 */
export const COMMANDS: Command[] = [
  /* —— 地图 —— */
  C('map', 'focus', '焦点轮换', 'pointing', 'Tab', /^Tab$/, { noButton: '浮层、菜单内的键盘焦点轮换；触屏直接点按' }),
  C('map', 'cancel', '取消', 'close', 'Esc', /^Escape$/),
  C('map', 'choice', '史事选项', 'ok', '1～9', /^[1-9]$/),
  C('map', 'report', '军情', 'report', 'R', /^[rR]$/),
  C('map', 'lens', '地图视角', 'map', 'L', /^[lL]$/),
  C('map', 'dock', '政令', 'policy', '1～9', /^[1-9]$/),
  C('map', 'march', '出征', 'move', 'M', /^[mM]$/),
  C('map', 'hold', '驻扎', 'hold', 'H', /^[hH]$/),
  C('map', 'city', '下一城', 'city', 'N / Shift+N', /^[nN]$/, { noButton: '纯键盘依次走过各城（画布点选之外的入口）；触屏与鼠标直接点城' }),
  C('map', 'zoomIn', '放大', 'locate', '+', /^[+=]$/),
  C('map', 'zoomOut', '缩小', 'map', '-', /^-$/),
  /* —— 战场 —— */
  C('battle', 'b.done', '收场', 'ok', 'Enter / 空格 / Esc', /^(Enter| |Escape)$/),
  C('battle', 'b.moment', '战机选项', 'star', '1～9', /^[1-9]$/),
  C('battle', 'b.focus', '战机卡焦点', 'pointing', 'Tab / Enter', /^(Tab|Enter)$/, { noButton: '战机卡之间的键盘焦点轮换；触屏直接点卡' }),
  C('battle', 'b.next', '下一营', 'target', 'Tab', /^Tab$/, { noButton: '2026-12-05 按玩家意见去掉按钮：营卡可横滑、可点选，Tab 只作键盘上的轮换' }),
  C('battle', 'b.all', '全选', 'army', 'A', /^[aA]$/),
  C('battle', 'b.deselect', '取消选择', 'close', 'Esc / 右键', /^Escape$/),
  C('battle', 'b.pause', '暂停', 'hourglass', '空格', /^ $/),
  C('battle', 'b.speed', '速度', 'next', '1 / 2 / 4', /^[124]$/),
  C('battle', 'b.queue', '排队下令', 'calendar', 'Shift+点', null),
];

export const CMD: Record<string, Command> = Object.fromEntries(COMMANDS.map(c => [c.id, c]));

/** 按键匹配到的命令（按优先级）；arg 为所按之键（政令、编队的序号等） */
export function keyMatches(scope: Scope, e: KeyLike): { cmd: Command; arg: string }[] {
  const ctrl = !!(e.ctrlKey || e.metaKey);
  return COMMANDS.filter(c => c.scope === scope && c.key && c.key.test(e.key) && (!c.ctrl || ctrl)).map(cmd => ({ cmd, arg: e.key }));
}

export interface Handler<E = KeyLike> {
  /** 当前是否可用（缺省为可用） */
  when?: () => boolean;
  run: (arg: string, e?: E) => void;
}
export type Handlers<E = KeyLike> = Partial<Record<string, Handler<E>>>;

/** 旋转遮罩（含平板可关闭提示）显示时，底层命令一律不可执行 */
export const commandsBlocked = () => typeof document !== 'undefined' && !!document.documentElement.dataset.rotate;

/** 按键交给第一个可用的命令执行；返回执行的命令编号（没有则 null） */
export function dispatchKey<E extends KeyLike>(scope: Scope, e: E, handlers: Handlers<E>): string | null {
  if (commandsBlocked()) return null;
  const matches = keyMatches(scope, e);
  // 按着 ⌘/Ctrl 时，若此键没有专设的组合命令，就不执行普通命令：
  // ⌘R 本该刷新页面、⌘3 本该切标签页，旧写法却顺带开了军情、开了政令表单（2026-12-05 审查）
  if ((e.ctrlKey || e.metaKey) && !matches.some(m => m.cmd.ctrl)) return null;
  for (const { cmd, arg } of matches) {
    const h = handlers[cmd.id];
    if (h && (h.when?.() ?? true)) { h.run(arg, e); return cmd.id; }
  }
  return null;
}

/** 屏幕按钮的命令标记：h('button', { ...cmdAttr('report') }) */
export const cmdAttr = (id: string, arg?: string): Record<string, string> => (arg === undefined ? { 'data-cmd': id } : { 'data-cmd': id, 'data-arg': arg });
