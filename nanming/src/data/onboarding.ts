/* 启动与首次入幕的精选短内容（Docs/启动加载与首次入幕引导方案-2026-12-05.md 第五、六、九节）。
 * 纯数据：不读史事库、不读规则核心，随首屏小模块发布。首条与 index.html 内联启动画面是同一条（id 相同），
 * 主脚本接管后接着显示它，不突然换一条。玩法条目须与当前规则一致，规则改了要同步校对。 */

export type NoteKind = '史事小记' | '舆图识地' | '用兵一得' | '续档提要';
export interface LoadNote { id: string; kind: NoteKind; title: string; text: string; node?: string }

/** 首条（内联启动画面里那一条）的 id */
export const FIRST_NOTE = 'n-jiashen';

export const LOAD_NOTES: LoadNote[] = [
  { id: 'n-jiashen', kind: '史事小记', title: '甲申之变', text: '崇祯十七年三月，北京城破。消息传到南京时，留都百官必须决定由谁继统，又该如何组织江北防务。' },
  { id: 'n-nanjing', kind: '舆图识地', title: '南京', node: 'nanjing', text: '明代留都。弘光开局时，你的朝廷、府库与部分官员都在这里。城郭底色是实控者，旗上字是所奉政权。' },
  { id: 'n-city', kind: '用兵一得', title: '城权与军队不是一回事', text: '野战失利不等于城池易主。陷城、献城、归附、反正等结算，才会改变城池控制权。' },
  { id: 'n-yangzhou', kind: '舆图识地', title: '扬州', node: 'yangzhou', text: '运河与长江的交通要冲。江北军镇、朝廷号令与南下战事，都会让你反复查看这里。' },
  { id: 'n-grain', kind: '用兵一得', title: '先看下月口粮', text: '募兵在月末增加驻军，也增加以后每月的粮饷。确认前先看预估结余与可养月数。' },
  { id: 'n-zhen', kind: '史事小记', title: '扬州以北', text: '高杰、刘泽清、刘良佐、黄得功各握兵权。朝廷的命令能否落实，还看粮饷、利益与将领态度。' },
  { id: 'n-anping', kind: '舆图识地', title: '安平', node: 'anping', text: '郑氏开局的重要港口。海路、贸易与船队，是福建郑氏区别于内陆势力的起点。' },
  { id: 'n-order', kind: '用兵一得', title: '命令在月末施行', text: '本月排下的命令可以在结束前复核、撤回。下月读到结果，还能从钱粮来由追查原因。' },
];

/** 一轮加载最多看几条（不循环播放整本文库） */
export const NOTE_MAX = 3;
/** 每条停留多久后自动淡切下一条（首条从页面开始载入算起）。2026-12-06 主创要求去掉「换一条」按钮、
 *  改自动轮播；全部加载都在第一屏，节奏由 8 秒收到 6 秒，慢网下才看得到第二、三条。 */
export const NOTE_MS = 6000;

/** 下一条：没看过的优先，且尽量换一类；都看过或已到上限则返回 null。extra 为续档提要等本次会话才有的候选 */
export function nextNote(shown: string[], extra: LoadNote[] = []): LoadNote | null {
  if (shown.length >= NOTE_MAX) return null;
  const pool = [...LOAD_NOTES, ...extra].filter(n => !shown.includes(n.id));
  if (!pool.length) return null;
  if (!shown.length) return pool.find(n => n.id === FIRST_NOTE) ?? pool[0];
  const last = [...LOAD_NOTES, ...extra].find(n => n.id === shown[shown.length - 1]);
  return pool.find(n => n.kind !== last?.kind) ?? pool[0];
}
