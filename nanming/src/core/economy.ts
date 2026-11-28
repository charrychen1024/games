/* 内政与钱粮。每座城自己收支，所有变动记入因果账。
 * 收入：赋税（人口 × 商业 × 吏治）、田粮（人口 × 农业 × 民心，秋收加成）、海贸。
 * 支出：驻军粮饷、以本城为粮台的军队粮饷、方针开销、起运上缴。 */
import { supplyRoute } from './route';
import type { City, GameState, LedgerEntry, Policy } from './types';
import { bump, report, nodeName, topOf, troopsText, charName, hostile, friendly, mineSide } from './state';
import { neighbors, NODE, shortestPath, pathDays } from '../data/geography';
import { lunarOf } from './calendar';
import { shortDate, TOTAL_TURNS } from './calendar';
import { govEffects } from './people';
import { devStep, garrisonGrainMul, noteMilestone, popGrowth } from './develop';

export const POLICY_NAME: Record<Policy, string> = {
  balanced: '均衡', agri: '劝农', commerce: '通商', fortify: '整军修城', relief: '赈济', edu: '兴学', levy: '加派',
};
export const POLICY_HINT: Record<Policy, string> = {
  balanced: '不偏不倚，按常例征收。',
  agri: '每月花些银两，农业上升：田粮增加、户口生息加快；七十“沃野”后驻军口粮省二成。',
  commerce: '每月花些银两，商业上升：赋税增加、市面扩大；七十“商贾辐辏”后募兵省银、出兵多火器。',
  fortify: '每月花较多银两，城防上升。',
  relief: '开仓放粮，民心上升，消耗仓粮。',
  edu: '每月花些银两，文教上升：主官整饬吏治更高、士绅守节难被劝降、招贤多能吏；七十“文风鼎盛”后士人来投。',
  levy: '赋税加征，民心三成以上可多收五成、越低越少；民心与吏治每月下降。',
};

/* 兵的月费按明季“本色（米）+ 折色（银）”：口粮连马料、家口每人每月四斗，饷银驻军四钱五分、出征七钱。
 * 合银约八钱（驻军）至一两一钱（出征），与旧值相当；只是粮、银的比例与收入（田粮、赋税约各半）相称，
 * 免得粮食年年堆积而银两入不敷出。 */
export const GRAIN_PER_SOLDIER = 0.4; // 石/月
export const SILVER_PER_SOLDIER = 0.45; // 两/月（驻军）
export const SILVER_PER_FIELD_SOLDIER = 0.7; // 两/月（出征）
/** 就地筹粮的比重：八旗有圈地与掳掠，流动作战的大顺、大西军就粮于地方；其余各家多赖粮台 */
export function forageShare(s: GameState, faction: string): number {
  const pol = s.factions[faction]?.polity;
  const top = topOf(s, faction);
  if (top === 'qing' || pol === 'qing') return 0.6;
  if (pol === 'shun' || pol === 'xi' || faction === 'shun' || faction === 'xi') return 0.75;
  return 0.2;
}
/** 一支军队取于地方的口粮饷银之比：各家常例之上，就粮 +0.35（至多九成）；在敌城抄掠则全取于敌 */
export function armyForage(s: GameState, a: { faction: string; forage?: 'forage' | 'plunder'; location: string }): number {
  const base = forageShare(s, a.faction);
  if (!a.forage) return base;
  const here = s.cities[a.location];
  if (a.forage === 'plunder' && here && hostile(s, a.faction, here.controller)) return 1;
  return Math.min(0.9, base + 0.35);
}
export const plundering = (s: GameState, a: { faction: string; forage?: string; location: string }) => a.forage === 'plunder' && !!s.cities[a.location] && hostile(s, a.faction, s.cities[a.location].controller);
/** 纵掠之名：十二个月内，凡被此家劝降的城都更死守 */
export const PLUNDER_INFAMY = 12;
export const RECRUIT_SILVER = 3; // 两/人
/** 裁兵每人遣散银（两）；军队另须结清所欠之饷 */
export const DISBAND_SILVER = 0.5;
/** 赈济：每万口每月放粮一百石（大城约当一月田粮的六七成），民心 +3 */
export const reliefGrain = (pop: number) => Math.round(pop * 100);
/** 仓储损耗：超出本城六个月用度的存粮，每月霉变鼠耗百分之一（陈粮不耐久存） */
export const SPOIL_RATE = 0.01;
export const spoilage = (s: GameState, c: City) => Math.round(Math.max(0, c.grain - upkeepOf(s, c).grain * 6 - c.pop * 300) * SPOIL_RATE);
export const REMIT_RATE = 0.3; // 直辖城起运上缴比例
/** 起运：本月赋税海贸的三成解往治所（出征各军多由治所支饷，钱要集中到治所才用得上） */
export const remitAmount = (_c: { garrison: number }, income: number) => Math.round(income * REMIT_RATE);


/** 田粮的季节系数：秋收（七至九月）1.7，五六月 0.9，其余 0.75；全年平均约为 1 */
export function harvestFactor(turn: number): number {
  const lm = lunarOf(turn);
  return lm.month >= 7 && lm.month <= 9 ? 1.7 : lm.month >= 5 && lm.month <= 6 ? 0.9 : 0.75;
}
/** 互市之约：每一家（未交战）赋税 +5%，至多三家 */
export function tradePacts(s: GameState, f: string): number {
  let n = 0;
  for (const [k, v] of Object.entries(s.flags)) {
    if (!k.startsWith('trade_') || Number(v) <= s.turn) continue;
    const [a, b] = k.slice(6).split('|');
    if (a !== f && b !== f) continue;
    const other = a === f ? b : a;
    if (s.factions[other] && !s.factions[other].defunct && !hostile(s, f, other)) n++;
  }
  return Math.min(3, n);
}
/** 加派实增几成：民心三成以上才收得足五成，越低越少（2026-11-28 复核：界面一律写五成） */
export const levyGain = (c: City) => Math.round(50 * Math.min(1, c.minxin / 30));
export function monthlyIncome(s: GameState, c: City): { silver: number; grain: number; trade: number } {
  const harvest = harvestFactor(s.turn);
  const ge = govEffects(s, c);
  const sieged = !!s.sieges[c.id];
  let silver = c.pop * (c.commerce / 100) * (0.5 + c.order / 100) * 160 * ge.silverMul;
  // 民心四成以下，赋税渐收不上来（至零时只得五成）；加派之利随民心而尽，民心三成以下越加越少
  silver *= c.minxin >= 40 ? 1 : 0.5 + c.minxin / 80;
  if (c.policy === 'levy') silver *= 1 + 0.5 * Math.min(1, c.minxin / 30);
  silver *= 1 + 0.05 * tradePacts(s, c.controller);
  let grain = c.pop * (c.agri / 100) * (0.55 + c.minxin / 220) * 260 * harvest * ge.grainMul;
  const trade = c.trade ? c.trade * 2600 * (c.commerce / 100) : 0;
  if (sieged) { silver *= 0.1; grain *= 0.15; }
  return { silver: Math.round(silver), grain: Math.round(grain), trade: Math.round(sieged ? 0 : trade) };
}

export function upkeepOf(s: GameState, c: City): { grain: number; silver: number } {
  let grain = c.garrison * GRAIN_PER_SOLDIER * garrisonGrainMul(c), silver = c.garrison * SILVER_PER_SOLDIER;
  for (const a of Object.values(s.armies)) if (a.supply === c.id) { const k = 1 - armyForage(s, a); const keep = supplyLegOf(s, a).keep || 1; grain += a.troops * GRAIN_PER_SOLDIER * k / keep; silver += a.troops * SILVER_PER_FIELD_SOLDIER * k; }
  if (s.sieges[c.id]) grain += c.garrison * GRAIN_PER_SOLDIER * 0.5;
  return { grain: Math.round(grain), silver: Math.round(silver) };
}

/* ---------------- 每月钱粮预估 ----------------
 * 按月结的同一套算法逐项估本城本月的收支：收入（赋税、田粮、海贸、各城起运）、支出（驻军、守城加给、
 * 以本城为粮台的各军、补发旧欠、方针开销、起运治所）。视情况才发生的自动市籴、市粜不计。 */
export interface ForecastItem { label: string; v: number; kind: 'income' | 'garrison' | 'army' | 'policy' | 'remit' | 'siege' }
export interface CityForecast { grain: { items: ForecastItem[]; net: number }; silver: { items: ForecastItem[]; net: number }; /** 按此刻局面月末会自动粜籴（不计入 net，另列） */ auto?: { grain: number; silver: number } }
const POLICY_COST: Partial<Record<Policy, (p: number) => { silver?: number; grain?: number }>> = {
  agri: p => ({ silver: Math.round(p * 20) }), commerce: p => ({ silver: Math.round(p * 15) }), fortify: p => ({ silver: Math.round(p * 40 + 2000) }),
  relief: p => ({ grain: reliefGrain(p) }), edu: p => ({ silver: Math.round(p * 25) }),
};
/** 本城本月起运或解饷出去多少银（按本月赋税海贸收入） */
function remitOut(s: GameState, c: City, silverIncome: number): { to: string; amt: number; label: string } | null {
  const f = s.factions[c.controller];
  if (!f || silverIncome <= 0) return null;
  const cap = s.cities[f.capital];
  const amt = remitAmount(c, silverIncome);
  if (amt > 0 && c.id !== f.capital && cap && cap.controller === f.id && !supplyBlock(s, f.id, c.id, f.capital)) return { to: f.capital, amt, label: `起运${nodeName(f.capital)}（收入三成）` };
  return null;
}
function provRemit(s: GameState, c: City, silverIncome: number): { to: string; amt: number; label: string } | null {
  const f = s.factions[c.controller];
  if (!f || !f.overlord || f.id !== 'mingprov' || silverIncome <= 0) return null;
  const lord = s.factions[f.overlord]; const lcap = lord && s.cities[lord.capital];
  if (lcap && lcap.controller === lord.id && !supplyBlock(s, f.id, c.id, lord.capital)) return { to: lord.capital, amt: Math.round(silverIncome * 0.08), label: `解饷${nodeName(lord.capital)}（收入八分）` };
  return null;
}
export function cityForecast(s: GameState, c: City): CityForecast {
  const G: ForecastItem[] = [], S: ForecastItem[] = [];
  const inc = monthlyIncome(s, c);
  const sieged = !!s.sieges[c.id];
  if (inc.silver) S.push({ label: sieged ? '赋税（被围，几近断绝）' : c.policy === 'levy' ? `赋税（加派实增 ${levyGain(c)}%）` : '赋税', v: inc.silver, kind: 'income' });
  if (inc.grain) G.push({ label: sieged ? '田粮（被围，难入城）' : '田粮', v: inc.grain, kind: 'income' });
  if (inc.trade) S.push({ label: '海贸', v: inc.trade, kind: 'income' });
  const pc = POLICY_COST[c.policy]?.(c.pop);
  if (pc?.silver) S.push({ label: `方针“${POLICY_NAME[c.policy]}”开销`, v: -pc.silver, kind: 'policy' });
  if (pc?.grain) G.push({ label: `方针“${POLICY_NAME[c.policy]}”放粮`, v: -pc.grain, kind: 'policy' });
  if (c.garrison) {
    G.push({ label: `驻军 ${troopsText(c.garrison)} 人口粮${garrisonGrainMul(c) < 1 ? '（沃野军屯，省二成）' : ''}`, v: -Math.round(c.garrison * GRAIN_PER_SOLDIER * garrisonGrainMul(c)), kind: 'garrison' });
    S.push({ label: `驻军 ${troopsText(c.garrison)} 人月饷`, v: -Math.round(c.garrison * SILVER_PER_SOLDIER), kind: 'garrison' });
    if (sieged) G.push({ label: '守城加给', v: -Math.round(c.garrison * GRAIN_PER_SOLDIER * 0.5), kind: 'siege' });
  }
  for (const a of Object.values(s.armies).sort((x, y) => x.id.localeCompare(y.id))) {
    if (a.supply !== c.id) continue;
    const mine = c.controller === a.faction || topOf(s, c.controller) === topOf(s, a.faction);
    if (!mine || (a.location !== c.id && supplyBlock(s, a.faction, c.id, a.location))) continue;
    const fs = armyForage(s, a);
    const leg = supplyLegOf(s, a);
    const g = Math.round(a.troops * GRAIN_PER_SOLDIER * (1 - fs) / (leg.keep || 1)), sv = Math.round(a.troops * SILVER_PER_FIELD_SOLDIER * (1 - fs));
    const note = fs >= 0.5 ? `（${Math.round(fs * 100)}% 就粮于地方）` : '';
    const haul = leg.days ? `（转运 ${leg.days} 日，途耗 ${Math.round((1 - leg.keep) * 100)}%）` : '';
    if (g) G.push({ label: `${a.name} ${troopsText(a.troops)} 人支粮${note}${haul}`, v: -g, kind: 'army' });
    if (sv) S.push({ label: `${a.name}关饷${note}`, v: -sv, kind: 'army' });
    if (a.arrears) S.push({ label: `补发${a.name}旧欠（府库一半为限）`, v: -Math.min(a.arrears, Math.floor(Math.max(0, c.silver) * 0.5)), kind: 'army' });
  }
  const silverIncome = inc.silver + inc.trade;
  // 起运本势力治所、各省官府另解饷宗主治所，两笔都要列
  for (const out of [remitOut(s, c, silverIncome), provRemit(s, c, silverIncome)]) if (out) S.push({ label: out.label, v: -out.amt, kind: 'remit' });
  // 治所：各城起运、各省解饷进来
  let inRemit = 0;
  for (const o of Object.values(s.cities)) {
    if (o.id === c.id) continue;
    const oi = monthlyIncome(s, o); const si = oi.silver + oi.trade;
    const r = remitOut(s, o, si); if (r && r.to === c.id) inRemit += r.amt;
    const pr = provRemit(s, o, si); if (pr && pr.to === c.id) inRemit += pr.amt;
  }
  if (inRemit) S.push({ label: '各城起运、解饷', v: inRemit, kind: 'remit' });
  // 霉变按本月收支之后的存粮算
  const sp = spoilage(s, { ...c, grain: Math.max(0, c.grain + G.reduce((n, i) => n + i.v, 0)) });
  if (sp) G.push({ label: '陈粮霉变鼠耗（超出六月用度之存粮百分之一）', v: -sp, kind: 'policy' });
  const sum = (l: ForecastItem[]) => l.reduce((n, i) => n + i.v, 0);
  const gN = sum(G), sN = sum(S);
  // 按月末（常规收支之后）的仓粮府库，看会不会触发自动粜籴（审查：预估增粮而当月自动卖掉两万多石）
  // 月结里自动粜籴在起运、解饷之前：按起运前的库存判断（2026-11-28 复核：预告卖两万多石而实际未卖）；下属之城只自动买、不自动卖，由 autoMarket 内部区分
  const pre = (items: ForecastItem[]) => items.filter(i => i.kind !== 'remit' && !/霉变/.test(i.label)).reduce((n, i) => n + i.v, 0);
  const m = autoMarket(s, c, c.grain + pre(G), c.silver + pre(S));
  return { grain: { items: G, net: gN }, silver: { items: S, net: sN }, ...(m ? { auto: { grain: m.grain, silver: m.silver } } : {}) };
}
/** 一年展望：按当前城权、驻军、方针不变，逐月滚动（田粮随季节变），看一年内粮、银最低到多少、哪个月起见底，
 *  以及再养多少驻军能保一年内粮银都不断（feed）。围城、战事、命令之外的变故都不计。 */
/** feed：动用现存粮银、一年之内不断还能多养几人；sustain：按全年平均结余可长期多养几人（不动存量） */
export interface Outlook { months: number; minGrain: number; minSilver: number; shortGrain: number | null; shortSilver: number | null; feed: number; sustain: number; netGrain: number; netSilver: number }
export function yearOutlook(s: GameState, c: City, months = 12): Outlook {
  // 最后一年只看到剧本终了（2026-11-28 审查：末十一月展望越过历法末端而报错）
  months = Math.max(1, Math.min(months, TOTAL_TURNS - s.turn));
  let grain = c.grain, silver = c.silver;
  let minGrain = grain, minSilver = silver, shortGrain: number | null = null, shortSilver: number | null = null;
  let feedG = Infinity, feedS = Infinity, cumG = 0, cumS = 0;
  // 以本城为粮台的各军旧欠：补发了就销账，不在以后各月重复扣
  let armies = s.armies;
  for (let k = 1; k <= months; k++) {
    const t: GameState = { ...s, turn: s.turn + k - 1, armies, cities: { ...s.cities, [c.id]: { ...c, grain, silver } } };
    const f = cityForecast(t, t.cities[c.id]);
    const owing = Object.values(armies).filter(a => a.supply === c.id && a.arrears);
    if (owing.length) {
      armies = { ...armies };
      for (const a of owing) armies[a.id] = { ...a, arrears: Math.max(0, a.arrears! - Math.min(a.arrears!, Math.floor(Math.max(0, silver) * 0.5))) };
    }
    cumG += f.grain.net; cumS += f.silver.net;
    grain = Math.max(0, grain + f.grain.net); silver = Math.max(0, silver + f.silver.net);
    minGrain = Math.min(minGrain, grain); minSilver = Math.min(minSilver, silver);
    if (shortGrain === null && c.grain + cumG < 0) shortGrain = k;
    if (shortSilver === null && c.silver + cumS < 0) shortSilver = k;
    // 多养 n 人，第 k 月累计多耗 n×每人月费×k，存量不得为负
    feedG = Math.min(feedG, (c.grain + cumG) / (GRAIN_PER_SOLDIER * k));
    feedS = Math.min(feedS, (c.silver + cumS) / (SILVER_PER_SOLDIER * k));
  }
  const feed = Math.max(0, Math.floor(Math.min(feedG, feedS) / 100) * 100);
  const sustain = Math.max(0, Math.floor(Math.min(cumG / months / GRAIN_PER_SOLDIER, cumS / months / SILVER_PER_SOLDIER) / 100) * 100);
  return { months, minGrain, minSilver, shortGrain, shortSilver, feed, sustain, netGrain: Math.round(cumG / months), netSilver: Math.round(cumS / months) };
}
/** 本城能长期多养多少驻军：按全年平均结余，粮、银取其紧者（不动存量，按百人取整） */
export function feedable(s: GameState, c: City): number {
  return yearOutlook(s, c).sustain;
}

/* ---------------- 粮价、粜籴、劝捐 ----------------
 * 粮价按城浮动：地区（江南、湖广鱼米之乡粮贱，北方、边地粮贵）、季节（秋收贱，青黄不接贵）、
 * 战事（被围飞涨，敌军压境上扬）、本城存粮（仓满则贱，仓空则贵）。单位：两/石。 */
const AREA_PRICE: Record<string, number> = { 南直隶: 0.9, 浙江: 0.95, 湖广: 0.85, 江西: 0.9, 四川: 0.95, 福建: 1.1, 广东: 1.05, 广西: 1.1, 云贵: 1.2, 河南: 1.25, 北直隶: 1.3, 山东: 1.25, 山西: 1.35, 陕西: 1.4, 辽东: 1.4, 台湾: 1.1 };
export function grainPrice(s: GameState, c: City): number {
  const m = lunarOf(s.turn).month;
  const season = m >= 8 && m <= 10 ? 0.8 : m >= 11 || m === 1 ? 0.95 : m >= 2 && m <= 3 ? 1.15 : 1.3;   // 四至七月青黄不接
  const area = AREA_PRICE[NODE[c.id]?.area ?? ''] ?? 1.1;
  const need = upkeepOf(s, c).grain * 3 + c.pop * 120;
  const stock = Math.max(0.75, Math.min(1.45, 1.35 - 0.35 * (c.grain / Math.max(1, need))));
  let war = 1;
  if (s.sieges[c.id]) war = 2.2;
  else if (Object.values(s.armies).some(a => hostile(s, a.faction, c.controller) && (a.location === c.id || neighbors(c.id).some(n => n.to === a.location)))) war = 1.25;
  return Math.round(Math.max(0.4, Math.min(4, area * season * stock * war)) * 100) / 100;
}
/** 市面一月所容的粮食买卖量（石）：人口、商业、海贸 */
export function marketCap(s: GameState, c: City): number {
  void s;
  return Math.round((c.pop * 450 * (0.4 + c.commerce / 100) + (c.trade ?? 0) * 6000) / 100) * 100;
}
/** 粜籴报价：grain 为正是籴（买进），为负是粜（卖出）；量越大越不利（每用满一成市面，价差多 1.5%） */
export function tradeQuote(s: GameState, c: City, grain: number): { unit: number; silver: number; price: number } {
  const price = grainPrice(s, c);
  const cap = Math.max(1, marketCap(s, c));
  const used = c.tradeTurn === s.turn ? c.tradeN ?? 0 : 0;
  const share = (Math.abs(grain) + used) / cap;
  const unit = grain >= 0 ? price * (1.05 + 0.15 * share) : price * (0.85 - 0.15 * share);
  return { unit: Math.round(unit * 1000) / 1000, silver: Math.round(Math.abs(grain) * unit), price };
}
/** 劝捐助饷：向本城绅商劝捐一笔（人口、商业越大越多），民心、吏治受损，同城六月一次 */
export function loanAmount(s: GameState, c: City): number {
  void s;
  return Math.round(c.pop * 130 * (0.5 + c.commerce / 100) * (0.6 + c.minxin / 125) / 100) * 100;
}
export const LOAN_COOLDOWN = 6;

/* ---------- 欠饷 ----------
 * 本月饷银发不足一成以上，记入积欠、连续欠饷月数加一。欠一两月只压低士气上限（每月 −3）；
 * 连欠满四月起就所驻本方城池索饷（民心 −3、吏治 −1）；索不到而本方本可发饷（有可设为粮台的城存银够三个月，却不改粮台、不调银），每月逃散 1%，逐月加重，至多 4%，按所欠比例折算。粮台有余银即补发旧欠，补清则军心回升。 */
export const arrearsPenalty = (a: { unpaid?: number }) => Math.min(24, (a.unpaid ?? 0) * 3);
export function payArrears(s: GameState, a: import('./types').Army, owed: number, from?: string) {
  const need = Math.round(a.troops * SILVER_PER_FIELD_SOLDIER * (1 - armyForage(s, a)));
  const ours = mineSide(s, a.faction);
  if (owed > need * 0.1) {
    a.unpaid = (a.unpaid ?? 0) + 1;
    let left = owed;
    if (a.unpaid >= 4) {
      // 久欠之兵就所驻本方城池索饷：取城中银两，民心、吏治受损
      const here = s.cities[a.location];
      if (here && (here.controller === a.faction || topOf(s, here.controller) === topOf(s, a.faction)) && here.silver > 0) {
        const take = Math.round(Math.min(here.silver, owed));
        left -= take;
        bump(s, here.id, 'silver', -take, `${a.name}久欠饷，纵兵索饷`, { kind: 'upkeep', ref: a.id });
        bump(s, here.id, 'minxin', -3, `${a.name}纵兵索饷`, { kind: 'upkeep', ref: a.id });
        bump(s, here.id, 'order', -1, `${a.name}纵兵索饷`, { kind: 'upkeep', ref: a.id });
        if (ours && a.unpaid === 4) report(s, { cat: '急报', urgent: a.faction === s.player, node: here.id, text: `${a.name}连欠饷 ${a.unpaid} 月，就${nodeName(here.id)}索饷 ${take} 两，地方骚然（民心 −3、吏治 −1）。`, src: { kind: 'upkeep', ref: a.id } });
      }
      // 索不到的部分：本方府库有银而不发（挪饷）则士卒逃散，欠得越久越多，按所欠比例折算；
      // 举镇皆穷者只压士气、扰地方，不另逃散
      a.arrears = Math.round((a.arrears ?? 0) + left);
      const neglect = payableSilver(s, a) >= need * 3;
      const lost = !neglect ? 0 : Math.round(a.troops * Math.min(0.04, 0.01 * (a.unpaid - 3)) * Math.min(1, left / Math.max(1, need)));
      if (lost > 0) {
        a.troops -= lost;
        a.morale = Math.max(0, a.morale - 2);
        if (ours) report(s, { cat: '急报', urgent: a.faction === s.player, node: a.location, text: `${a.name}连欠饷 ${a.unpaid} 月、积欠 ${troopsText(a.arrears)} 两，士卒怨望，逃散 ${lost} 人。`, src: { kind: 'upkeep', ref: a.id } });
      }
    } else a.arrears = Math.round((a.arrears ?? 0) + left);
    return;
  }
  if (!a.arrears || !from) return;
  const sup = s.cities[from];
  const back = Math.min(a.arrears, Math.floor(Math.max(0, sup.silver) * 0.5));
  if (back <= 0) return;
  bump(s, from, 'silver', -back, `补发${a.name}旧欠饷银`, { kind: 'upkeep', ref: a.id });
  a.arrears -= back;
  if (a.arrears <= 0) {
    const months = a.unpaid ?? 0;
    a.arrears = 0; a.unpaid = 0;
    const lift = Math.min(10, 3 + months);
    a.morale = Math.min(100, a.morale + lift);
    if (ours) report(s, { cat: '内政', node: a.location, text: `${a.name}旧欠饷银补发清楚（${back} 两），军心回升（士气 +${lift}）。`, src: { kind: 'upkeep', ref: a.id } });
  }
}

/** 一个月的内政与钱粮结算 */
export function runEconomy(s: GameState) {
  const cities = Object.values(s.cities).sort((a, b) => a.id.localeCompare(b.id));
  const garrisonFed = new Map<string, { need: number; got: number }>(), garrisonPay = new Map<string, number>();
  // 1. 收入与方针
  for (const c of cities) {
    const inc = monthlyIncome(s, c);
    bump(s, c.id, 'silver', inc.silver, s.sieges[c.id] ? '被围，赋税几近断绝' : c.policy === 'levy' ? `赋税（加派实增 ${levyGain(c)}%）` : '赋税', { kind: 'income' });
    bump(s, c.id, 'grain', inc.grain, s.sieges[c.id] ? '被围，田粮难入城' : '田粮', { kind: 'income' });
    if (inc.trade) bump(s, c.id, 'silver', inc.trade, '海贸', { kind: 'income' });
    applyPolicy(s, c);
  }
  // 2. 驻军与军队粮饷
  for (const c of cities) {
    // 记下应发与实发之差：断粮与否按此判，不看月底仓里还剩没剩（2026-11-28 复核：足额发粮仍判逃散）
    const g1 = Math.round(c.garrison * GRAIN_PER_SOLDIER * garrisonGrainMul(c)), g2 = s.sieges[c.id] ? Math.round(c.garrison * GRAIN_PER_SOLDIER * 0.5) : 0;
    // 发粮之前：仓里不够而府库有银、未被围，按市价加一成五当场急籴（占本月市面）——不至有钱而饿散（2026-11-28 第三轮审查）
    if (!s.sieges[c.id] && c.grain < g1 + g2 && c.silver > 0) {
      const unit = grainPrice(s, c) * 1.15, used = c.tradeTurn === s.turn ? c.tradeN ?? 0 : 0;
      const buy = Math.min(g1 + g2 - c.grain, Math.floor(c.silver / unit), Math.max(0, marketCap(s, c) - used));
      if (buy > 0) {
        bump(s, c.id, 'silver', -Math.round(buy * unit), `急籴军粮 ${buy} 石（每石 ${unit.toFixed(2)} 两）`, { kind: 'upkeep', ref: 'market' });
        bump(s, c.id, 'grain', buy, '急籴军粮', { kind: 'upkeep', ref: 'market' });
        if (c.tradeTurn !== s.turn) { c.tradeTurn = s.turn; c.tradeN = 0; } c.tradeN = (c.tradeN ?? 0) + buy;
      }
    }
    const got1 = -bump(s, c.id, 'grain', -g1, `驻军 ${troopsText(c.garrison)} 人口粮${garrisonGrainMul(c) < 1 ? '（沃野军屯）' : ''}`, { kind: 'upkeep', ref: 'garrison' });
    const sNeed = Math.round(c.garrison * SILVER_PER_SOLDIER);
    const sGot = -bump(s, c.id, 'silver', -sNeed, `驻军 ${troopsText(c.garrison)} 人月饷`, { kind: 'upkeep', ref: 'garrison' });
    if (sNeed > 0 && sGot < sNeed) garrisonPay.set(c.id, (sNeed - sGot) / sNeed);
    const got2 = g2 ? -bump(s, c.id, 'grain', -g2, '守城加给', { kind: 'siege', ref: c.id }) : 0;
    if (g1 + g2 > 0) garrisonFed.set(c.id, { need: g1 + g2, got: got1 + got2 });
  }
  fixForeignSupply(s);
  // 当地每月可征之粮有限：四乡按户口（每万口六百石），抄掠者另可搜刮城中存粮；同城各军分食（2026-11-28 审查：空城抄掠全军不饥）
  const localLeft = new Map<string, number>(), silverLeft = new Map<string, number>();
  for (const a of Object.values(s.armies).sort((x, y) => x.id.localeCompare(y.id))) {
    const mine = (id: string) => { const c = s.cities[id]; return !!c && (c.controller === a.faction || topOf(s, c.controller) === topOf(s, a.faction)); };
    // 就地筹粮：一部分口粮饷银取于所过地方，所在城民心随之下降
    const fs = armyForage(s, a);
    const where = s.cities[a.location];
    if (plundering(s, a)) plunder(s, a);
    else if (fs > 0 && where) bump(s, where.id, 'minxin', -Math.min(3, Math.round(a.troops * fs / 15000 * 10) / 10), `${a.name}就粮于地方`, { kind: 'upkeep', ref: a.id });
    const needG = Math.round(a.troops * GRAIN_PER_SOLDIER * (1 - fs)), needS = Math.round(a.troops * SILVER_PER_FIELD_SOLDIER * (1 - fs));
    const localNeed = Math.round(a.troops * GRAIN_PER_SOLDIER * fs);
    let localGot = localNeed;
    if (where && localNeed > 0) {
      if (!localLeft.has(where.id)) localLeft.set(where.id, Math.round(where.pop * 600));
      const avail = localLeft.get(where.id)!;
      localGot = Math.min(localNeed, avail);
      localLeft.set(where.id, avail - localGot);
      // 抄掠：四乡不够，搜刮城中存粮
      if (localGot < localNeed && plundering(s, a) && where.grain > 0) { const take = Math.min(where.grain, localNeed - localGot); bump(s, where.id, 'grain', -take, `${a.name}搜刮存粮`, { kind: 'upkeep', ref: a.id }); localGot += take; }
    }
    // 就地取饷同样以当地为限（四乡每万口三百两，抄掠者另取城中府库）；不够者记为欠饷（2026-11-28 复核：无银之城抄掠仍无欠饷）
    const localSNeed = Math.round(a.troops * SILVER_PER_FIELD_SOLDIER * fs);
    let localSShort = 0;
    if (where && localSNeed > 0) {
      if (!silverLeft.has(where.id)) silverLeft.set(where.id, Math.round(where.pop * 300));
      const av = silverLeft.get(where.id)!;
      let gotS = Math.min(localSNeed, av);
      silverLeft.set(where.id, av - gotS);
      if (gotS < localSNeed && plundering(s, a) && where.silver > 0) { const take = Math.min(where.silver, localSNeed - gotS); bump(s, where.id, 'silver', -take, `${a.name}搜刮府库充饷`, { kind: 'upkeep', ref: a.id }); gotS += take; }
      localSShort = localSNeed - gotS;
    }
    let got = 0, paid = 0;
    const sup = s.cities[a.supply];
    const cut = sup && a.location !== a.supply ? supplyBlock(s, a.faction, a.supply, a.location) : null;
    if (sup && mine(a.supply) && !cut) {
      // 粮台不在军中：转运途中有耗，粮台须多发；运到的才算军中所得
      const leg = supplyLegOf(s, a);
      const keep = leg.keep || 1;
      const send = Math.min(sup.grain, Math.round(needG / keep));
      got = Math.round(send * keep);
      bump(s, sup.id, 'grain', -send, `${a.name} ${troopsText(a.troops)} 人支粮${leg.days ? `（转运 ${leg.days} 日，途耗 ${send - got} 石）` : ''}${got < needG ? '（不足）' : ''}`, { kind: 'upkeep', ref: a.id });
      paid = Math.max(0, Math.min(sup.silver, needS));
      if (paid) bump(s, sup.id, 'silver', -paid, `${a.name}关饷${paid < needS ? '（不足）' : ''}`, { kind: 'upkeep', ref: a.id });
    }
    payArrears(s, a, needS - paid + localSShort, sup && mine(a.supply) && !cut ? sup.id : undefined);
    // 粮台不足：就地征粮（所在城为己方或同阵营时），扰民
    const here = s.cities[a.location];
    if (got < needG && here && here.id !== a.supply && mine(here.id) && here.grain > 0) {
      const take = Math.min(here.grain, needG - got);
      got += take;
      bump(s, here.id, 'grain', -take, `${a.name}就地征粮`, { kind: 'upkeep', ref: a.id });
      bump(s, here.id, 'minxin', -2, `${a.name}就地征粮`, { kind: 'upkeep', ref: a.id });
    }
    if (got + localGot < (needG + localNeed) * 0.6) {
      a.hunger++;
      a.morale = Math.max(0, a.morale - 10);
      const lost = Math.round(a.troops * 0.05);
      a.troops -= lost;
      if (mineSide(s, a.faction)) report(s, { cat: '急报', urgent: a.faction === s.player, node: a.location,
        text: `${a.name}断粮${localGot < localNeed * 0.6 && localNeed > needG ? `：${nodeName(a.location)}四乡已无粮可征` : cut ? `：${cut}` : sup && mine(a.supply) ? `：粮台${nodeName(a.supply)}仓粮不足` : '：粮台已失'}，军心浮动，逃散 ${lost} 人。`, src: { kind: 'upkeep', ref: a.id } });
      continue;
    }
    a.hunger = 0;
    const cap = 60 + Math.round((s.chars[a.commander]?.ab.wang ?? 40) / 5) - arrearsPenalty(a);
    if (a.morale < cap) a.morale = Math.min(cap, a.morale + 6);
    else if (a.morale > cap) a.morale = Math.max(cap, a.morale - 4);
  }
  // 2b. 市籴：仓粮不足两月用度而府库有余银的城，按市价一成溢价买粮；2c. 市粜：银不够两月饷而仓粮有余，卖出余粮（判断见 autoMarket）
  for (const c of cities) {
    const m = autoMarket(s, c, c.grain, c.silver);
    if (!m) continue;
    if (m.grain > 0) {
      bump(s, c.id, 'silver', m.silver, `市籴粮 ${m.grain} 石（每石 ${m.unit.toFixed(2)} 两）`, { kind: 'upkeep', ref: 'market' });
      bump(s, c.id, 'grain', m.grain, '市籴', { kind: 'upkeep', ref: 'market' });
    } else {
      bump(s, c.id, 'grain', m.grain, `市粜余粮 ${-m.grain} 石（每石 ${m.unit.toFixed(2)} 两）`, { kind: 'upkeep', ref: 'market' });
      bump(s, c.id, 'silver', m.silver, '市粜', { kind: 'upkeep', ref: 'market' });
    }
    if (c.tradeTurn !== s.turn) { c.tradeTurn = s.turn; c.tradeN = 0; } c.tradeN = (c.tradeN ?? 0) + Math.abs(m.grain);
  }
  // 2d. 仓储损耗：陈粮霉变
  for (const c of cities) { const k = spoilage(s, c); if (k > 0) bump(s, c.id, 'grain', -k, '陈粮霉变鼠耗', { kind: 'upkeep', ref: 'spoil' }); }
  // 3. 起运上缴
  for (const c of cities) {
    const f = s.factions[c.controller];
    if (!f) continue;
    const cap = s.cities[f.capital];
    const income = s.ledger.filter(e => e.turn === s.turn && e.node === c.id && e.field === 'silver' && e.src.kind === 'income').reduce((n, e) => n + e.delta, 0);
    if (c.id !== f.capital && cap && cap.controller === f.id && income > 0 && !supplyBlock(s, f.id, c.id, f.capital)) {
      const amt = Math.min(c.silver, remitAmount(c, income));
      if (amt > 0) {
        bump(s, c.id, 'silver', -amt, `起运${nodeName(f.capital)}`, { kind: 'remit' });
        bump(s, f.capital, 'silver', amt, `${nodeName(c.id)}起运`, { kind: 'remit' });
      }
    }
    // 各省明官府解饷南京
    if (f.overlord && f.id === 'mingprov' && income > 0) {
      const lord = s.factions[f.overlord];
      const lcap = lord && s.cities[lord.capital];
      if (lcap && lcap.controller === lord.id && !supplyBlock(s, f.id, c.id, lord.capital)) {
        const amt = Math.min(c.silver, Math.round(income * 0.08));
        if (amt > 0) {
          bump(s, c.id, 'silver', -amt, `解饷${nodeName(lord.capital)}`, { kind: 'remit' });
          bump(s, lord.capital, 'silver', amt, `${nodeName(c.id)}解饷`, { kind: 'remit' });
        }
      }
    }
  }
  // 4. 民心、人口、缺粮、城防自修
  for (const c of cities) {
    if (!s.sieges[c.id] && c.wall < 60) bump(s, c.id, 'wall', 1, '民夫修城', { kind: 'income' });
    if (s.sieges[c.id]) bump(s, c.id, 'minxin', -3, '城被围困', { kind: 'siege', ref: c.id });
    else if (c.minxin < 55 && c.policy !== 'levy') bump(s, c.id, 'minxin', 0.5, '休养', { kind: 'income' });
    const fed = garrisonFed.get(c.id);
    const shortRatio = fed && fed.need > 0 ? Math.max(0, fed.need - fed.got) / fed.need : 0;
    if (shortRatio > 0.001 && c.garrison > 0) {
      const lost = Math.round(c.garrison * 0.1 * Math.min(1, shortRatio * 1.5));
      bump(s, c.id, 'garrison', -lost, '断粮，士卒逃散', { kind: 'upkeep', ref: 'garrison' });
      bump(s, c.id, 'minxin', -6, '城中断粮', { kind: 'upkeep', ref: 'garrison' });
      // 断粮损兵必有急报（审查：72 个断粮城月里 60 个无急报）
      if (mineSide(s, c.controller) && lost > 0) report(s, { cat: '急报', urgent: c.controller === s.player, node: c.id, text: `${nodeName(c.id)}守军口粮只发得 ${Math.round((1 - shortRatio) * 100)}%，士卒逃散 ${lost} 人。${s.sieges[c.id] ? '城被围，粮运不进，' : '府库也买不起粮，'}宜调粮、减兵或解围。`, src: { kind: 'upkeep', ref: 'garrison' } });
    }
    // 驻军欠饷：按缺饷比例逃散（至多半成）、吏治下降（2026-11-28 复核：实发零两与足饷结果相同）
    const unpaid = garrisonPay.get(c.id) ?? 0;
    if (unpaid > 0.01 && c.garrison > 0) {
      const lost = Math.round(c.garrison * 0.05 * unpaid);
      if (lost > 0) bump(s, c.id, 'garrison', -lost, `欠饷 ${Math.round(unpaid * 100)}%，士卒逃散`, { kind: 'upkeep', ref: 'garrison' });
      bump(s, c.id, 'order', -Math.round(2 * unpaid * 10) / 10, '驻军欠饷，营伍骚动', { kind: 'upkeep', ref: 'garrison' });
      if (unpaid >= 0.5 && c.controller === s.player) report(s, { cat: '急报', urgent: true, node: c.id, text: `${nodeName(c.id)}府库空虚，驻军欠饷 ${Math.round(unpaid * 100)}%，士卒逃散 ${lost} 人。可调银、粜粮、劝饷，或裁兵。`, src: { kind: 'upkeep', ref: 'garrison' } });
    }
    popGrowth(s, c);
    checkShortage(s, c);
  }
}

function applyPolicy(s: GameState, c: City) {
  const src = { kind: 'policy' as const, ref: c.policy };
  const p = c.pop;
  switch (c.policy) {
    case 'agri': if (c.silver > p * 20) { bump(s, c.id, 'silver', -Math.round(p * 20), '劝农开销', src); const b = c.agri; bump(s, c.id, 'agri', Math.min(100 - c.agri, devStep(c.agri)), '劝农', src); noteMilestone(s, c, 'agri', b); } break;
    case 'commerce': if (c.silver > p * 15) { bump(s, c.id, 'silver', -Math.round(p * 15), '通商开销', src); const b = c.commerce; bump(s, c.id, 'commerce', Math.min(100 - c.commerce, devStep(c.commerce)), '通商', src); noteMilestone(s, c, 'commerce', b); } break;
    case 'fortify': if (c.silver > p * 40 + 2000) { bump(s, c.id, 'silver', -Math.round(p * 40 + 2000), '修城开销', src); bump(s, c.id, 'wall', 3, '整军修城', src); } break;
    case 'relief': if (c.grain > reliefGrain(p)) { bump(s, c.id, 'grain', -reliefGrain(p), '开仓赈济', src); bump(s, c.id, 'minxin', 3, '赈济', src); } break;
    case 'edu': if (c.silver > p * 25) { bump(s, c.id, 'silver', -Math.round(p * 25), '兴学开销', src); const b = c.edu; bump(s, c.id, 'edu', Math.min(100 - c.edu, devStep(c.edu)), '兴学', src); noteMilestone(s, c, 'edu', b); } break;
    case 'levy': bump(s, c.id, 'minxin', -3, '加派', src); bump(s, c.id, 'order', -1, '加派', src); break;
    default: break;
  }
}

/** 纵兵抄掠敌城四乡：军中粮饷全取于敌，另得掳获之银解回粮台；敌城户口、民心大损；士卒得利士气稍振；
 * 落下纵掠之名，一年之内本方劝降各城都更难（见 persuadeChance）。 */
function plunder(s: GameState, a: import('./types').Army) {
  const c = s.cities[a.location];
  const src = { kind: 'upkeep' as const, ref: a.id };
  const loot = Math.round(Math.min(Math.max(0, c.silver) * 0.25, a.troops * 0.4));
  if (loot > 0) bump(s, c.id, 'silver', -loot, `${a.name}抄掠四乡`, src);
  const sup = s.cities[a.supply];
  // 掳获沿粮道解回粮台：路远者在途，路不通（被围、隔断）则散于军中、解不回去（2026-11-28 第三轮审查：掳银直入被围之城）
  let lootNote = '';
  if (loot > 0 && sup && topOf(s, sup.controller) === topOf(s, a.faction)) {
    const leg = supplyRoute(s, a.faction, c.id, sup.id);
    if (leg.reason) lootNote = '，无路解回，散于军中';
    else if (leg.days > 30) { (s.convoys ??= []).push({ id: `loot_${a.id}_${s.turn}`, faction: a.faction, from: c.id, to: sup.id, grain: 0, silver: loot, sent: s.turn, arrive: s.turn + Math.ceil(leg.days / 30) - 1, days: leg.days, path: leg.path }); lootNote = `，解往${nodeName(sup.id)}在途`; }
    else bump(s, sup.id, 'silver', loot, `${a.name}掳获解回`, src);
  }
  bump(s, c.id, 'pop', -Math.round(c.pop * 0.015 * 100) / 100, `${a.name}抄掠，百姓逃散`, src);
  bump(s, c.id, 'minxin', -8, `${a.name}抄掠四乡`, src);
  a.morale = Math.min(90, a.morale + 4);
  s.flags['plunder_' + topOf(s, a.faction)] = s.turn;
  if (mineSide(s, a.faction) || c.controller === s.player)
    report(s, { cat: '军报', urgent: c.controller === s.player, node: c.id, text: `${a.name}纵兵抄掠${nodeName(c.id)}四乡：军中粮饷全取于敌${loot ? `，掳银 ${loot} 两${lootNote}` : ''}；${nodeName(c.id)}户口逃散、民心大坏。${mineSide(s, a.faction) ? '纵掠之名传开，一年之内各城更不肯降。' : ''}`, src });
}

/** 自动粜籴：按此刻的仓粮、府库判断本月会不会自动买粮或卖粮（月结与预估共用；与手动粜籴共用本月市面额度）。
 * 买：仓粮不足两月用度而府库有余（留两月饷），按市价加一成买到两月用度为止。
 * 卖：府库不足两月饷而仓粮有余——玩家之城须田粮常年自给、留六月口粮；电脑留五月；玩家的下属不自动卖。 */
export function autoMarket(s: GameState, c: City, grain: number, silver: number): { grain: number; silver: number; unit: number } | null {
  if (s.sieges[c.id]) return null;
  const up = upkeepOf(s, c);
  const used = c.tradeTurn === s.turn ? c.tradeN ?? 0 : 0;
  const room = Math.max(0, marketCap(s, c) - used);
  if (up.grain > 0 && grain < up.grain * 2) {
    const unit = grainPrice(s, c) * 1.1;
    const buy = Math.min(Math.round(up.grain * 2 - grain), Math.floor(Math.max(0, silver - up.silver * 2) / unit), Math.round(c.pop * 600 + (c.trade ?? 0) * 4000), room);
    if (buy >= 500 && unit * buy <= silver) return { grain: buy, silver: -Math.round(buy * unit), unit };
    return null;
  }
  const mine = c.controller === s.player;
  if (!mine && topOf(s, c.controller) === topOf(s, s.player)) return null;
  const yearly = monthlyIncome(s, c).grain / harvestFactor(s.turn);
  if (mine && yearly < up.grain) return null;
  const keep = up.grain * (mine ? 6 : 5);
  if (silver >= up.silver * 2 || grain <= keep) return null;
  const sell = Math.min(Math.round((grain - keep) / 100) * 100, room);
  if (sell < 500) return null;
  const unit = grainPrice(s, c) * 0.85;
  return { grain: -sell, silver: Math.round(sell * unit), unit };
}

/** 本城本月净变化 */
export function netChange(s: GameState, node: string, field: LedgerEntry['field'], turn = s.turn): number {
  return s.ledger.filter(e => e.turn === turn && e.node === node && e.field === field).reduce((n, e) => n + e.delta, 0);
}

/** 粮食告急：仓粮不足两个月用度，且本月净减少 → 发报告，并找出最大的人为原因 */
function checkShortage(s: GameState, c: City) {
  const up = upkeepOf(s, c);
  if (up.grain <= 0) return;
  const net = netChange(s, c.id, 'grain');
  if (c.grain >= up.grain * 2 || net >= 0) return;
  const cause = shortageCause(s, c.id);
  const months = up.grain > 0 ? Math.max(0, c.grain / up.grain) : 99;
  const visible = c.controller === s.player || (topOf(s, c.controller) === s.player && months < 1);
  if (!visible) return;
  report(s, {
    cat: '急报', urgent: months < 1, node: c.id,
    text: `${nodeName(c.id)}缺粮：仓粮 ${Math.round(c.grain)} 石，${months < 1 ? '不足一月之用' : `仅够 ${Math.floor(months)} 个月之用`}。${cause.text}`,
    src: cause.src,
  });
}

/** 追溯缺粮的人为原因：近六个月内影响本城粮食的命令（募兵、调出、军队改由本城支粮），否则取本月最大支出项 */
export function shortageCause(s: GameState, node: string): { text: string; src: LedgerEntry['src'] } {
  const recent = s.ledger.filter(e => e.node === node && e.turn >= s.turn - 6 && e.src.kind === 'order' && (e.field === 'grain' || e.field === 'garrison'));
  // 募兵：驻军增加 → 口粮增加
  const recruit = recent.filter(e => e.field === 'garrison' && e.delta > 0).sort((a, b) => b.delta - a.delta)[0];
  const outflow = recent.filter(e => e.field === 'grain' && e.delta < 0).sort((a, b) => a.delta - b.delta)[0];
  const monthly = s.ledger.filter(e => e.node === node && e.turn === s.turn && e.field === 'grain' && e.delta < 0).sort((a, b) => a.delta - b.delta)[0];
  if (outflow && (!recruit || -outflow.delta > recruit.delta * GRAIN_PER_SOLDIER * 3)) {
    return { text: `主要原因：${shortDate(outflow.turn)}${outflow.text}（${-outflow.delta} 石）。`, src: outflow.src };
  }
  if (recruit) {
    return { text: `主要原因：${shortDate(recruit.turn)}${recruit.text}，每月多耗口粮 ${Math.round(recruit.delta * GRAIN_PER_SOLDIER)} 石。`, src: recruit.src };
  }
  if (monthly) return { text: `本月最大支出：${monthly.text}（${-monthly.delta} 石）。`, src: monthly.src };
  return { text: '', src: { kind: 'upkeep' } };
}

/** 城市“为什么”：本月某项的全部来源 */
export function explain(s: GameState, node: string, field: LedgerEntry['field'], turn: number): LedgerEntry[] {
  return s.ledger.filter(e => e.node === node && e.field === field && e.turn === turn);
}

export function governorText(s: GameState, c: City): string { return charName(s, c.governor); }

/** 粮道：手动调拨、粮台支给、起运解饷共用。被围之城运不进也运不出，敌城阻隔。返回不通的原因，通则 null。 */
export function supplyBlock(s: GameState, f: string, from: string, to: string): string | null {
  return supplyRoute(s, f, from, to).reason ?? null;
}

/** 粮台到军中的转运：到达比例（扣途耗）与天数。驻在粮台则无耗；粮道断了 keep 为 0 */
export function supplyLegOf(s: GameState, a: { faction: string; location: string; supply: string }): { keep: number; days: number } {
  if (a.location === a.supply) return { keep: 1, days: 0 };
  const leg = supplyRoute(s, a.faction, a.supply, a.location);
  return leg.reason ? { keep: 0, days: 0 } : { keep: leg.keep, days: leg.days };
}

/** 粮台可否改设于某城：己方或同阵营之城、未被敌围、粮道可通到军队所在。玩家与电脑同一条件 */
export function supplyChoiceError(s: GameState, a: { faction: string; location: string }, node: string): string | null {
  const c = s.cities[node];
  if (!c) return '不是城池';
  if (c.controller !== a.faction && topOf(s, c.controller) !== topOf(s, a.faction)) return '只能以己方或同阵营友方之城为粮台';
  // 友方之城只在军队驻扎其地时就地支应，不能把军饷远远甩给别家（无城可依的下属军镇除外）
  if (c.controller !== a.faction && node !== a.location && hasCity(s, a.faction)) return `${nodeName(node)}属${s.factions[c.controller]?.name ?? '友方'}：友方之城只在军队驻扎其地时就地支应，改粮台须选本方之城`;
  const sg = s.sieges[node];
  if (sg && !friendly(s, a.faction, sg.attacker)) return `${nodeName(node)}被围，支不出粮`;
  return node === a.location ? null : supplyBlock(s, a.faction, node, a.location);
}

const hasCity = (s: GameState, f: string) => Object.values(s.cities).some(c => c.controller === f);

/** 军队离开了供饷的友方之城：粮台改回本方最近、可通、有粮的城（玩家与电脑同一规矩），玩家的军队写进军情 */
export function fixForeignSupply(s: GameState) {
  for (const a of Object.values(s.armies).sort((x, y) => x.id.localeCompare(y.id))) {
    const sup = s.cities[a.supply];
    if (!sup || sup.controller === a.faction || a.location === a.supply || !hasCity(s, a.faction)) continue;
    const own = Object.values(s.cities).filter(c => c.controller === a.faction && !supplyChoiceError(s, a, c.id));
    const best = own.map(c => ({ c, p: shortestPath(a.location, c.id, true) })).filter(x => x.p)
      .sort((x, y) => (pathDays(a.location, x.p!) - x.c.grain / 20000) - (pathDays(a.location, y.p!) - y.c.grain / 20000) || x.c.id.localeCompare(y.c.id))[0];
    if (!best) continue;
    const from = a.supply;
    a.supply = best.c.id;
    if (a.faction === s.player) report(s, { cat: '内政', faction: s.player, node: best.c.id, text: `${a.name}离开${nodeName(from)}，${s.factions[sup.controller]?.name ?? '友方'}不再就地供饷，粮台改由${nodeName(best.c.id)}支应（每月约 ${Math.round(a.troops * GRAIN_PER_SOLDIER)} 石、饷银 ${Math.round(a.troops * SILVER_PER_FIELD_SOLDIER)} 两）。`, src: { kind: 'upkeep', ref: a.id } });
  }
}

/** 本可用来发这支军队饷的银：本方各城中可设为它粮台的城（未被围、粮道通到军中）的存银之和。
 *  被围、路断之城的银救不了急，不算“有银不发”；有这样的城而不改粮台、不调银，才算挪饷 */
export function payableSilver(s: GameState, a: { faction: string; location: string }): number {
  let n = 0;
  for (const c of Object.values(s.cities)) if (c.controller === a.faction && !supplyChoiceError(s, a, c.id)) n += c.silver;
  return n;
}

/** 势力仓廪：所辖各城府库、仓粮之和（左上角显示用） */
export function storeOf(s: GameState, f: string): { silver: number; grain: number; cities: number } {
  let silver = 0, grain = 0, cities = 0;
  for (const c of Object.values(s.cities)) if (c.controller === f) { silver += c.silver; grain += c.grain; cities++; }
  return { silver, grain, cities };
}

/** 在途钱粮到期送达。目的地已非本阵营或被围：折回起运之城（起运之城也失了，则散失） */
export function arriveConvoys(s: GameState) {
  if (!s.convoys?.length) return;
  const keep: NonNullable<GameState['convoys']> = [];
  for (const v of s.convoys) {
    if (v.arrive > s.turn) { keep.push(v); continue; }
    const to = s.cities[v.to], from = s.cities[v.from];
    const src = { kind: 'order' as const, ref: v.id, turn: v.sent };
    const what = [v.troops ? `兵 ${v.troops} 人` : '', v.grain ? `粮 ${v.grain} 石` : '', v.silver ? `银 ${v.silver} 两` : '', v.pop ? `百姓约 ${v.pop} 万口` : ''].filter(Boolean).join('、');
    const ok = to && friendly(s, v.faction, to.controller) && !(s.sieges[v.to] && !friendly(s, v.faction, s.sieges[v.to].attacker));
    const mine = topOf(s, v.faction) === s.player;
    if (ok) {
      if (v.grain) bump(s, v.to, 'grain', v.grain, `自${nodeName(v.from)}运到粮（在途 ${v.days} 日）`, src);
      if (v.silver) bump(s, v.to, 'silver', v.silver, `自${nodeName(v.from)}运到银`, src);
      if (v.troops) bump(s, v.to, 'garrison', v.troops, `${nodeName(v.from)}撤来之兵入城`, src);
      if (v.pop) { bump(s, v.to, 'pop', v.pop, `${nodeName(v.from)}百姓迁来落籍`, src); bump(s, v.to, 'minxin', -3, '安置迁民', src); }
      if (mine) report(s, { cat: '内政', node: v.to, text: `自${nodeName(v.from)}起运的${what}，在途 ${v.days} 日，运到${nodeName(v.to)}。`, src });
    } else if (from && from.controller === v.faction) {
      if (v.grain) bump(s, v.from, 'grain', v.grain, `运往${nodeName(v.to)}之粮折回`, src);
      if (v.silver) bump(s, v.from, 'silver', v.silver, `运往${nodeName(v.to)}之银折回`, src);
      if (v.troops) bump(s, v.from, 'garrison', v.troops, `往${nodeName(v.to)}之兵折回`, src);
      if (v.pop) bump(s, v.from, 'pop', v.pop, `往${nodeName(v.to)}之民折回`, src);
      if (mine) report(s, { cat: '急报', node: v.from, text: `运往${nodeName(v.to)}的${what}，因${nodeName(v.to)}${to && friendly(s, v.faction, to.controller) ? '被围' : '已失'}，折回${nodeName(v.from)}。`, src });
    } else {
      // 前后两城俱失：就近投本方另一城（撤离之兵民不至于凭空散尽），无城可投才散失
      const alt = Object.values(s.cities).filter(x => x.controller === v.faction && !s.sieges[x.id]).map(x => ({ x, p: shortestPath(v.to, x.id, false) })).filter(o => o.p).sort((a, b) => a.p!.length - b.p!.length)[0]?.x;
      if (alt) {
        if (v.grain) bump(s, alt.id, 'grain', Math.round(v.grain * 0.7), `${nodeName(v.to)}之粮转投（散失三成）`, src);
        if (v.silver) bump(s, alt.id, 'silver', Math.round(v.silver * 0.7), `${nodeName(v.to)}之银转投（散失三成）`, src);
        if (v.troops) bump(s, alt.id, 'garrison', Math.round(v.troops * 0.7), `${nodeName(v.to)}之兵转投（逃散三成）`, src);
        if (v.pop) bump(s, alt.id, 'pop', Math.round(v.pop * 0.7 * 100) / 100, `流民转投`, src);
        if (mine) report(s, { cat: '急报', node: alt.id, text: `${what}在途，前后两城俱失，辗转投往${nodeName(alt.id)}，途中散失三成。`, src });
      } else if (mine) report(s, { cat: '急报', node: v.to, text: `运往${nodeName(v.to)}的${what}，前后两城俱失，在途散失。`, src });
    }
  }
  s.convoys = keep;
}
