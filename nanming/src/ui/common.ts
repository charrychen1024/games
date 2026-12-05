/* 界面共用的小件：名称表、图标与人物像、数字条、月报拆句等 */
import type { GameState, Order, Policy, ReportEntry, ReportCat } from '../core/types';
import { h } from './dom';
import { iconSvg } from './icons';
import { portrait } from './lazy';
import { NODE } from '../data/geography';

/** 从玩家一方看对方：stance(玩家, 对方) 为 overlord 表示玩家是对方的上级，对方即“下属” */
export const STANCE_NAME: Record<string, string> = { war: '交战', neutral: '未战', truce: '停战', alliance: '同盟', overlord: '下属', vassal: '上级', self: '本方' };
export const VOL_NAME = { music: '配乐', amb: '环境', sfx: '音效' } as const;
/** 沿海势力：治所是港口，或多数城池是港口（郑氏） */
export function isCoastal(s: GameState): boolean {
  const f = s.factions[s.player];
  if (!f) return false;
  if (NODE[f.capital]?.kind === 'port') return true;
  const own = Object.values(s.cities).filter(c => c.controller === s.player);
  return own.length > 0 && own.filter(c => NODE[c.id]?.kind === 'port').length * 2 >= own.length;
}
/** 成败印下的一句话 */
export function verdictLine(r?: ReportEntry): string {
  if (!r) return '';
  const t = r.text;
  if (t.includes('劝降')) return r.ok ? '守将应允' : t.includes('扣留') ? '使者被扣' : '无功而返';
  if (t.includes('出使')) return r.ok ? '议成' : '未成';
  if (t.includes('号令')) return t.includes('只遣') ? '半数奉令' : t.includes('下月') ? '推说下月' : r.ok ? '奉令出兵' : '推辞不奉';
  return r.ok ? '成' : '未成';
}
export const FIELD_NAME: Record<string, string> = { grain: '仓粮', silver: '府库', pop: '人口', minxin: '民心', garrison: '驻军', wall: '城防', order: '吏治', agri: '农业', commerce: '商业', edu: '文教' };
export const FIELD_ICON: Record<string, string> = { grain: 'grain', silver: 'silver', pop: 'pop', minxin: 'minxin', garrison: 'troops', wall: 'wall', order: 'order', agri: 'agri', commerce: 'commerce', edu: 'edu' };
export const CAT_ICON: Record<ReportCat, string> = { 急报: 'urgent', 军报: 'war', 易主: 'capture', 交涉: 'envoy', 内政: 'admin', 人事: 'person', 史事: 'event', 线索: 'clue' };
export const POLICY_ICON: Record<Policy, string> = { balanced: 'order', agri: 'agri', commerce: 'commerce', fortify: 'wall', relief: 'minxin', edu: 'edu', levy: 'reward' };
export const ORDER_ICON: Record<Order['kind'], string> = { trade: 'grain', loan: 'silver', policy: 'policy', appoint: 'appoint', transfer: 'transfer', recruit: 'recruit', army: 'army', supply: 'grain', conduct: 'policy', evacuate: 'exit', gift: 'reward', breakAlly: 'close', reinforce: 'reinforce', disband: 'troops', envoy: 'envoy', persuade: 'persuade', command: 'urgent', reward: 'reward', independence: 'crown', war: 'war', raise: 'army', seek: 'chars', prisoner: 'prisoner' };
/** 触屏上的提示文案：去掉键盘与鼠标的说法。
 *  2026-12-05 玩家实测：平板长按「势力」图层钮，提示写「L 键切换图层」——触屏没有键盘。
 *  先去掉括注里的按键（如「（R）」「（空格）」「（L 键切换图层）」），再丢掉整段只讲键鼠的分句。 */
export function touchTip(t: string): string {
  // 只认键鼠说法，别误伤「关键时刻」这类词（2026-12-05）
  const KEY = /[A-Za-z0-9⌘+]\s*键|键盘|按键|空格|回车|Esc|Tab|Enter|Ctrl|Shift|滚轮|悬停|右键|左键|按\s*[0-9]/;
  // 纯按键括注才去掉；带斜杠的是「已用/上限」这类数字，留着（2026-12-05 复核）
  let s = t.replace(/（[^（）]*）/g, m => (KEY.test(m) || (/^（[+\-A-Z0-9 —～]{1,12}）$/.test(m) && !/[/／]/.test(m)) ? '' : m));
  const parts = s.split(' · ');
  const keep = parts.filter(x => x.trim() && !KEY.test(x));
  if (keep.length) s = keep.join(' · ');
  else {
    // 整条都在讲键鼠：抹掉键鼠词，留下动作本身（如「悬停看各策得失 · 按 1—3 速选」→「看各策得失 · 速选」）
    const bare = parts.map(x => x.replace(/悬停|右键|左键|滚轮|双击|空格|回车/g, '')
      .replace(/按\s*[0-9][0-9—～\-]*\s*/g, '').replace(/(Ctrl|Shift|Alt|⌘)\s*\+\s*\S+/g, '')
      .replace(/\b(Esc|Tab|Enter)\b/g, '').replace(/^[ ·、，]+/, '').trim()).filter(Boolean);
    if (bare.length) s = bare.join(' · ');
  }
  return s.replace(/\s{2,}/g, ' ').replace(/[ ·、，；]+$/, '').trim() || t;
}

export const HINT_KEY = 'nanming:hint';

/** 选势力卡片：难度、一句处境、目标。星级按 tools/difficulty.ts 实测定（规格 B2-3，2026-12-04） */
/* 星级按代玩实测（规格 B2-3、B-V5）：2026-12-05 五家各 20 局（种子 1–20，收官门槛修正后），弘光 4、清 1、大顺 5、大西 3、郑 4。
   数据与门槛见 tools/difficulty.ts 的 starsOf 与 Docs/全面独立审查-2026-12-05.md；真人试玩复核尚未做。 */
export const PICK: { id: string; name: string; stars: number; z: number; line: string; situation: string; goal: string }[] = [
  { id: 'hongguang', name: '弘光朝廷', stars: 4, z: 1.5, line: '坐拥江南财赋，号令却出不了南京。', situation: '福王在南京即位。江北四镇各拥重兵，朝中党争不息。', goal: '开局就要处理危机：驾驭四镇，守住长江，再图恢复' },
  { id: 'qing', name: '大清', stars: 1, z: 1.2, line: '铁骑新入关，天下尚未归心。', situation: '清军入北京。大顺西撤，江南另立新君。', goal: '兵强势稳，比的是一统之速：先逐大顺，再定江南' },
  { id: 'shun', name: '大顺', stars: 5, z: 1.3, line: '山海关新败，退守关中。', situation: '李自成弃北京西走。清军与吴三桂紧追不舍。', goal: '先求生存：开局即危，择地站稳，收拾人心' },
  { id: 'xi', name: '张献忠部', stars: 3, z: 1.3, line: '溯江入蜀，天府之国就在眼前。', situation: '西营已据夔州，兵锋直指重庆、成都。四川明军单薄。', goal: '路线要明：取成都，建大西，进而争雄' },
  { id: 'zheng', name: '福建郑氏', stars: 4, z: 1.5, line: '海上船队与贸易都在手里。', situation: '郑芝龙受明封爵，海舶无郑氏令旗不得往来。', goal: '开局就要处理危机：强邻压境，以海养兵，奉明或自立由你' },
];

/** 内联图标元素 */
export const ic = (name: string, cls = 'ic') => { const s = h('span', { style: { display: 'contents' } }); s.innerHTML = iconSvg(name, cls); return s; };
/** 人物像 */
export function face(s: GameState, id: string | undefined, size = 40, cls = 'face'): HTMLElement {
  const c = id ? s.chars[id] : undefined;
  if (!c) return h('div', { class: cls + ' empty', style: { width: size + 'px', height: size + 'px' } });
  const f = s.factions[c.faction];
  return h('img', { class: cls, src: portrait(c, f?.color ?? '#6a5a48', f?.polity ?? 'none'), alt: c.name, draggable: 'false', style: { width: size + 'px', height: Math.round(size * (cls === 'face' ? 1 : 1.25)) + 'px' } });
}
export const meter = (v: number, color: string) => h('div', { class: 'meter' }, h('i', { style: { width: Math.max(0, Math.min(100, v)) + '%', background: color } }));
export const mcol = (v: number) => (v >= 60 ? 'var(--green)' : v >= 35 ? 'var(--amber)' : 'var(--red-2)');

/** 把一条月报拆成“标题 + 细节” */
export function splitReport(r: ReportEntry): { hl: string; more: string } {
  const t = r.text;
  let m = t.match(/^【(.+?)】(.*)$/);
  if (m) return { hl: m[1], more: m[2] };
  m = t.match(/^(.+?(?:野战|攻城战))：.+?。(.+?。)(.*)$/);
  if (m) return { hl: `${m[1]} · ${m[2].replace(/。$/, '')}`, more: t.slice(m[1].length + 1) };
  m = t.match(/^(.+?易主（.+?）)：.*?(现由.+?控制)。/);
  if (m) return { hl: `${m[1]} → ${m[2].replace('现由', '').replace('控制', '')}`, more: t.slice(m[1].length + 1) };
  m = t.match(/^(号令.+?)：.*?结果：(.+?)。/);
  if (m) return { hl: `${m[1].replace(/（.+?）/, '')} → ${m[2]}`, more: t.slice(m[1].length + 1) };
  const i = t.indexOf('。');
  if (i > 0 && i < t.length - 1) return { hl: t.slice(0, i), more: t.slice(i + 1) };
  return { hl: t.replace(/。$/, ''), more: '' };
}


export function sameTarget(a: Order, b: Order): boolean {
  switch (a.kind) {
    case 'policy': return (b as any).node === a.node;
    case 'army': return (b as any).army === a.army;
    case 'supply': return (b as any).army === a.army;
    case 'command': return (b as any).army === a.army;
    case 'appoint': return (b as any).node === a.node;
    case 'persuade': return (b as any).node === a.node;   // 同城只派一路使者，后派者替换前派
    case 'trade': case 'loan': case 'evacuate': return (b as any).node === a.node;   // 同城一月一笔
    default: return false;
  }
}
export const pct = (v: number) => Math.round(v * 100) + '%';
export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(c + (k < 0 ? c * k : (255 - c) * k))));
  return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(f).map(v => v.toString(16).padStart(2, '0')).join('');
}

/** 五维能力的雷达图 */
export function radar(ab: { tong: number; zheng: number; mou: number; wai: number; wang: number }): HTMLCanvasElement {
  const S = 170, cv = document.createElement('canvas'); cv.width = S * 2; cv.height = S * 2; cv.className = 'p-radar';
  const g = cv.getContext('2d')!; g.scale(2, 2);
  const cx = S / 2, cy = S / 2 + 6, R = 58;
  const keys = ['tong', 'zheng', 'mou', 'wai', 'wang'] as const, names = ['统', '政', '谋', '外', '望'];
  const pt = (i: number, r: number) => [cx + Math.cos(-Math.PI / 2 + i * Math.PI * 2 / 5) * r, cy + Math.sin(-Math.PI / 2 + i * Math.PI * 2 / 5) * r];
  g.strokeStyle = 'rgba(217,173,91,0.3)'; g.lineWidth = 1;
  for (const k of [0.25, 0.5, 0.75, 1]) { g.beginPath(); for (let i = 0; i <= 5; i++) { const [x, y] = pt(i % 5, R * k); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
  for (let i = 0; i < 5; i++) { const [x, y] = pt(i, R); g.beginPath(); g.moveTo(cx, cy); g.lineTo(x, y); g.stroke(); }
  g.beginPath(); keys.forEach((k, i) => { const [x, y] = pt(i, R * ab[k] / 100); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath();
  g.fillStyle = 'rgba(224,80,63,0.45)'; g.fill(); g.strokeStyle = '#f0cf86'; g.lineWidth = 2; g.stroke();
  keys.forEach((k, i) => { const [x, y] = pt(i, R * ab[k] / 100); g.fillStyle = '#fff3d9'; g.beginPath(); g.arc(x, y, 2.5, 0, Math.PI * 2); g.fill(); });
  g.fillStyle = '#e8d9b4'; g.font = '700 13px "Noto Serif SC", serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  names.forEach((n, i) => { const [x, y] = pt(i, R + 15); g.fillText(n, x, y); });
  return cv;
}

/** 遣使卡的把握分解：底数、使者本人的长处逐项写，其余局势（交战、兵势、同仇、主战主和）合成一项，各项加起来对得上总数 */
export function envoyNote(factors: string[], who: string): string {
  const num = (f: string) => { const m = f.match(/([+−-])\s?(\d+)$/); return m ? (m[1] === '+' ? 1 : -1) * Number(m[2]) : 0; };
  const personal = factors.filter(f => f.startsWith(who));
  const rest = factors.filter(f => !f.startsWith(who) && !f.startsWith('底数')).reduce((n, f) => n + num(f), 0);
  return [factors.find(f => f.startsWith('底数')) ?? '', ...personal, rest ? `局势 ${rest > 0 ? '+' : '−'}${Math.abs(rest)}` : ''].filter(Boolean).join(' · ');
}
