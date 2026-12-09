/* 按需加载的入幕：两幕交代局势，四幕各讲一个玩法目标。 */
type Illustration = { image: 'throne' | 'city' | 'siege'; caption: string };
type PrologueAct = {
  id: string;
  context: string;
  title: string;
  text: string;
  cue?: string;
  art: Illustration | 'factions' | 'month' | 'realm';
};

export const PROLOGUE: readonly PrologueAct[] = [
  {
    id: 'upheaval', context: '崇祯十七年 · 1644', title: '甲申之变',
    text: '三月，李自成攻入北京，崇祯帝殉国。两个月后，福王朱由崧在南京即位。南边有了新朝廷，北边的仗还在打。你的故事从甲申年五月开始。',
    art: { image: 'throne', caption: '南京 · 福王即位' },
  },
  {
    id: 'rivals', context: '开局局势', title: '天下分立',
    text: '清军入关，大顺西撤。张献忠沿江入蜀，福建郑氏掌握海路。弘光朝廷坐拥江南财赋，江北诸镇却各握兵权。开局可选其中一方。',
    art: 'factions',
  },
  {
    id: 'city', context: '内政', title: '发展城池',
    text: '点都城，看仓粮、府库和城防。想多收田粮，可在「方针」选「劝农」。前线吃紧，就选「整军修城」。方针逐月执行。',
    cue: '都城 → 方针 → 预览每月收支',
    art: { image: 'city', caption: '钱粮是军队的根基' },
  },
  {
    id: 'month', context: '回合操作', title: '运筹一月',
    text: '先读军情，再点城池或军旗下令。一月内可以安排多道命令，直到点「结束本月」，各方才一同结算。结算后用「本月得失」和「钱粮来由」查结果。',
    art: 'month',
  },
  {
    id: 'campaign', context: '用兵', title: '攻城略地',
    text: '兵粮备齐，点己方军旗选「出征」，再选目标。看清路程和粮道，到了敌城再围困或强攻。新占的城也要留兵守住。',
    cue: '军旗 → 出征 → 确认目标',
    art: { image: 'siege', caption: '围城可断粮，强攻能尽早决胜' },
  },
  {
    id: 'realm', context: '剧本目标 · 1662 年末前', title: '统一天下',
    text: '收齐剧本指定的城池（直辖或由下属掌管），让其余争雄势力覆亡或归附。若仍奉他方号令，先自立。',
    cue: '到「外交」查看一统进度。',
    art: 'realm',
  },
];

export const LOOP_STEPS = [
  { icon: 'report', label: '读军情', detail: '了解哪里告急' },
  { icon: 'policy', label: '下命令', detail: '安排内政与军务' },
  { icon: 'next', label: '结束本月', detail: '各方一同结算' },
];

export const inputLine = (touch: boolean) => touch ? '单指拖动 · 双指缩放' : '拖动地图 · 滚轮缩放';
