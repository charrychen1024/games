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
  // 2026-12-06 主创要求：条目多一些、按定时往后跳，慢网下也不至于只看一条
  { id: 'n-hongguang', kind: '史事小记', title: '福王继统', text: '崇祯十七年五月，福王朱由崧在南京即位，改元弘光。朝廷新立，江北诸镇却各握重兵。' },
  { id: 'n-wuchang', kind: '舆图识地', title: '武昌', node: 'wuchang', text: '长江上游的重镇。左良玉一军在此，顺流东下便是南京的心腹之患。' },
  { id: 'n-budget', kind: '用兵一得', title: '政令有额度', text: '每月的政令数目有限，顶栏「政令」写着已用几道。要紧的事先排，其余留到下月。' },
  { id: 'n-xian', kind: '舆图识地', title: '西安', node: 'xian', text: '大顺的根基。李自成由此东渡黄河入山西，一路直抵北京。' },
  { id: 'n-siege', kind: '用兵一得', title: '围而不攻', text: '兵力不足以登城时，围困断粮往往比强攻划算：城中粮尽、军心渐衰，下月再定。' },
  { id: 'n-chengdu', kind: '舆图识地', title: '成都', node: 'chengdu', text: '大西据蜀之地。四塞之国，出兵不易，守成有余；东出夔门便是湖广。' },
  { id: 'n-grainroad', kind: '用兵一得', title: '钱粮分存各城', text: '府库是所辖各城存银之和，调拨要走粮道。远处孤城即便有粮，也未必接济得上。' },
  { id: 'n-shengjing', kind: '舆图识地', title: '盛京', node: 'shengjing', text: '清入关前的都城。入关之后，重心渐移北京，此处仍是根本之地。' },
  { id: 'n-jiangyin', kind: '史事小记', title: '江阴', text: '剃发令下，江南州县多有反抗。江阴一城守了八十余日，是甲申以后最烈的一处。' },
  { id: 'n-auto', kind: '用兵一得', title: '交部将指挥', text: '战况吃紧或不想微操时，可交部将代打，四倍速推进；战机来时仍会停下请你定夺。' },
  { id: 'n-anping2', kind: '用兵一得', title: '海路要港口', text: '船队走海路，起讫都须有港。断了港口，海上之路也就断了。' },
  { id: 'n-fuzhou', kind: '舆图识地', title: '福州', node: 'fuzhou', text: '唐王在福建称帝之所。依山面海，与郑氏的船队互为倚仗。' },
];

/** 一轮加载最多看几条（不循环播放整本文库）。2026-12-06 主创要求条目多些，由 3 放到 8 */
export const NOTE_MAX = 8;
/** 每条停留多久后自动淡切下一条。**按定时走，与实际加载进度无关**（2026-12-06 主创要求）：
 *  原先首条要等满 6 秒、且从导航开始算，正常网速下常常一条都没换就进标题页了。 */
export const NOTE_MS = 2600;

/** 下一条：没看过的优先，且尽量换一类；都看过或已到上限则返回 null。extra 为续档提要等本次会话才有的候选 */
export function nextNote(shown: string[], extra: LoadNote[] = []): LoadNote | null {
  if (shown.length >= NOTE_MAX) return null;
  const pool = [...LOAD_NOTES, ...extra].filter(n => !shown.includes(n.id));
  if (!pool.length) return null;
  if (!shown.length) return pool.find(n => n.id === FIRST_NOTE) ?? pool[0];
  const last = [...LOAD_NOTES, ...extra].find(n => n.id === shown[shown.length - 1]);
  return pool.find(n => n.kind !== last?.kind) ?? pool[0];
}
