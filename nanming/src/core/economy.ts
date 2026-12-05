/* 内政与钱粮。每座城自己收支，所有变动记入因果账。
 * 收入：赋税（人口 × 商业 × 吏治）、田粮（人口 × 农业 × 民心，秋收加成）、海贸。
 * 支出：驻军粮饷、以本城为粮台的军队粮饷、方针开销、起运上缴。 */
import { supplyRoute } from './route';
import type { City, Convoy, GameState, LedgerEntry, Policy } from './types';
import { bump, report, nodeName, topOf, troopsText, charName, hostile, friendly, mineSide } from './state';
import { neighbors, NODE, shortestPath, pathDays, routeBetween } from '../data/geography';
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

/* 钱粮预估在独立副本上执行当月运输与经济结算，沿用实际的采购顺序、支出上限及调拨路径。 */
export interface ForecastItem { label: string; v: number; kind: 'income' | 'garrison' | 'army' | 'policy' | 'remit' | 'siege' | 'convoy' }
interface ForecastBalance { items: ForecastItem[]; net: number; total: number; unmet: number }
interface MarketChange { grain: number; silver: number }
export interface CityForecast {
  grain: ForecastBalance; silver: ForecastBalance;
  /** net 为常规收支；total 含急籴与月底交易。 */
  auto?: MarketChange;
  emergency?: MarketChange;
  market?: MarketChange;
}

// 展望中疆界、驻军位置与交涉关系固定，逐月变化的通行条件只有借道与闭关期限。
const forecastRoutes = new WeakMap<GameState, Map<string, ReturnType<typeof supplyRoute>>>();
function economicRoute(s: GameState, faction: string, from: string, to: string) {
  const cache = forecastRoutes.get(s);
  if (!cache) return supplyRoute(s, faction, from, to);
  const key = [faction, from, to].join('|');
  let leg = cache.get(key);
  if (!leg) { leg = supplyRoute(s, faction, from, to); cache.set(key, leg); }
  return leg;
}

function economyCopy(s: GameState, override?: City): GameState {
  const cities = override ? { ...s.cities, [override.id]: override } : s.cities;
  const sim = { ...s, cities: structuredClone(cities), armies: structuredClone(s.armies), flags: { ...s.flags },
    convoys: structuredClone(s.convoys ?? []), reports: [], ledger: [] };
  forecastRoutes.set(sim, new Map());
  return sim;
}

function forecastEntries(entries: LedgerEntry[], unmet?: MarketChange): CityForecast {
  const result: CityForecast = { grain: { items: [], net: 0, total: 0, unmet: unmet?.grain ?? 0 }, silver: { items: [], net: 0, total: 0, unmet: unmet?.silver ?? 0 } };
  let incomingRemit = 0;
  for (const e of entries) {
    if (e.field !== 'grain' && e.field !== 'silver') continue;
    const f = result[e.field];
    f.total += e.delta;
    if (e.src.ref === 'market') {
      const phase = e.text.includes('急籴') ? 'emergency' : 'market';
      (result[phase] ??= { grain: 0, silver: 0 })[e.field] += e.delta;
      (result.auto ??= { grain: 0, silver: 0 })[e.field] += e.delta;
      continue;
    }
    let kind: ForecastItem['kind'];
    switch (e.src.kind) {
      case 'order': kind = 'convoy'; break;
      case 'income': case 'remit': case 'policy': case 'siege': kind = e.src.kind; break;
      default: kind = e.src.ref === 'garrison' ? 'garrison' : e.src.ref === 'spoil' ? 'policy' : 'army';
    }
    f.net += e.delta;
    if (kind === 'remit' && e.field === 'silver' && e.delta > 0) incomingRemit += e.delta;
    else f.items.push({ label: e.text, v: e.delta, kind });
  }
  if (incomingRemit) result.silver.items.push({ label: '各城起运、解饷', v: incomingRemit, kind: 'remit' });
  return result;
}

/** 地图一次取各城的同一份预估，避免每绘一城重复结算全图。 */
export function cityForecasts(s: GameState, override?: City): Map<string, CityForecast> {
  const sim = economyCopy(s, override);
  arriveConvoys(sim);
  const shortfalls = runEconomy(sim);
  const rows = new Map<string, LedgerEntry[]>();
  for (const e of sim.ledger) {
    const entries = rows.get(e.node);
    if (entries) entries.push(e); else rows.set(e.node, [e]);
  }
  return new Map(Object.keys(sim.cities).map(id => [id, forecastEntries(rows.get(id) ?? [], shortfalls.get(id))]));
}

export function cityForecast(s: GameState, c: City): CityForecast {
  return cityForecasts(s, c).get(c.id)!;
}

export interface Outlook { months: number; minGrain: number; minSilver: number; shortGrain: number | null; shortSilver: number | null; feed: number; sustain: number; netGrain: number; netSilver: number }
/** 保持疆界、部队部署与方针，按季节逐月结算。缺口记录实际未发足的首月，含已发车的运输。 */
export function yearOutlook(s: GameState, c: City, months = 12): Outlook {
  months = Math.max(1, Math.min(months, TOTAL_TURNS - s.turn));
  const sim = economyCopy(s, c), city = sim.cities[c.id];
  const passageExpiries = new Set(Object.entries(s.flags).filter(([id]) => /^(passto_|pass_|deny_)/.test(id)).map(([, turn]) => Number(turn)));
  let minGrain = c.grain, minSilver = c.silver, shortGrain: number | null = null, shortSilver: number | null = null;
  let feed = Infinity;
  for (let k = 1; k <= months; k++, sim.turn++) {
    if (passageExpiries.has(sim.turn)) forecastRoutes.get(sim)!.clear();
    sim.ledger = []; sim.reports = [];
    arriveConvoys(sim);
    const unmet = runEconomy(sim).get(c.id);
    if (unmet?.grain && shortGrain === null) shortGrain = k;
    if (unmet?.silver && shortSilver === null) shortSilver = k;
    minGrain = Math.min(minGrain, city.grain); minSilver = Math.min(minSilver, city.silver);
    feed = Math.min(feed, city.grain / (GRAIN_PER_SOLDIER * k), city.silver / (SILVER_PER_SOLDIER * k));
  }
  const netGrain = Math.round((city.grain - c.grain) / months), netSilver = Math.round((city.silver - c.silver) / months);
  const byHundreds = (n: number) => Math.max(0, Math.floor(n / 100) * 100);
  const short = shortGrain !== null || shortSilver !== null;
  return { months, minGrain, minSilver, shortGrain, shortSilver, feed: short ? 0 : byHundreds(feed),
    sustain: short ? 0 : byHundreds(Math.min(netGrain / GRAIN_PER_SOLDIER, netSilver / SILVER_PER_SOLDIER)), netGrain, netSilver };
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
 * 所有实欠都入账。欠发超过全军本月应领饷银的一成，重欠月数加一。欠一两月只压低士气上限（每月 −3）；
 * 连欠满四月起就所驻本方城池索饷（民心 −3、吏治 −1）；索不到而本方本可发饷（有可设为粮台的城存银两至三个月饷之间渐次算作挪饷），每月逃散 1%，逐月加重，至多 4%，按欠过一成的部分连续折算。粮台有余银即补发旧欠，补清则军心回升。 */
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const arrearsPenalty = (a: { unpaid?: number }) => Math.min(24, (a.unpaid ?? 0) * 3);
export function payArrears(s: GameState, a: import('./types').Army, owed: number, from?: string) {
  const need = Math.round(a.troops * SILVER_PER_FIELD_SOLDIER);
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
      // 逃散按欠饷比例连续变化：一成以内（不记重欠的那部分）不逃，此上按超出之数折算；
      // 挪饷之责按本方可发之银在两至三月饷之间渐次加重（B1-1a-5：欠饷恰过一成、可发之银恰够三月处差一两银多逃八十人）
      const blame = clamp01((payableSilver(s, a) - need * 2) / Math.max(1, need));
      const share = clamp01((left - need * 0.1) / Math.max(1, need * 0.9));
      const lost = Math.round(a.troops * Math.min(0.04, 0.01 * (a.unpaid - 3)) * share * blame);
      if (lost > 0) {
        a.troops -= lost;
        a.morale = Math.max(0, a.morale - 2);
        if (ours) report(s, { cat: '急报', urgent: a.faction === s.player, node: a.location, text: `${a.name}连欠饷 ${a.unpaid} 月，本月应发 ${need} 两、尚欠 ${left} 两，历月合计积欠 ${a.arrears} 两，士卒怨望，逃散 ${lost} 人。`, src: { kind: 'upkeep', ref: a.id } });
      }
    } else a.arrears = Math.round((a.arrears ?? 0) + left);
    return;
  }
  if (owed > 0) a.arrears = (a.arrears ?? 0) + owed;
  if (!a.arrears || !from) return;
  const sup = s.cities[from];
  const back = Math.min(a.arrears, Math.floor(Math.max(0, sup.silver) * 0.5));
  if (back <= 0) return;
  bump(s, from, 'silver', -back, `补发${a.name}旧欠饷银`, { kind: 'upkeep', ref: a.id });
  a.arrears -= back;
  if (a.arrears <= 0) {
    const months = a.unpaid ?? 0;
    a.arrears = 0; a.unpaid = 0;
    const lift = months ? Math.min(10, 3 + months) : 0;
    a.morale = Math.min(100, a.morale + lift);
    if (ours && months) report(s, { cat: '内政', node: a.location, text: `${a.name}旧欠饷银补发清楚（${back} 两），军心回升（士气 +${lift}）。`, src: { kind: 'upkeep', ref: a.id } });
  }
}

/** 一个月的内政与钱粮结算 */
export function runEconomy(s: GameState) {
  const cities = Object.values(s.cities).sort((a, b) => a.id.localeCompare(b.id));
  const shortfalls = new Map<string, { grain: number; silver: number }>();
  const noteShort = (node: string, grain: number, silver: number) => {
    if (grain <= 0 && silver <= 0) return;
    const prior = shortfalls.get(node) ?? { grain: 0, silver: 0 };
    shortfalls.set(node, { grain: prior.grain + Math.max(0, grain), silver: prior.silver + Math.max(0, silver) });
  };
  const garrisonFed = new Map<string, { need: number; got: number; cause: string }>(), garrisonPay = new Map<string, number>();
  const taxIncome = new Map<string, number>();
  // 1. 收入与方针
  for (const c of cities) {
    const inc = monthlyIncome(s, c);
    taxIncome.set(c.id, inc.silver + inc.trade);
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
    const miss = g1 + g2 - got1 - got2;
    if (miss > 0) {
      const room = marketCap(s, c) - (c.tradeTurn === s.turn ? c.tradeN ?? 0 : 0);
      const cause = s.sieges[c.id] ? '城被围，无法采买' : room <= 0 ? '本月市面已无余粮可买' : '发粮时府库余银不足';
      garrisonFed.set(c.id, { need: g1 + g2, got: got1 + got2, cause });
    }
    noteShort(c.id, miss, sNeed - sGot);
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
    if (sup && mine(a.supply) && !cut) noteShort(sup.id, needG - got, needS - paid);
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
    const income = taxIncome.get(c.id) ?? 0;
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
    if (fed && c.garrison > 0) {
      const lost = Math.round(c.garrison * 0.1 * Math.min(1, shortRatio * 1.5));
      bump(s, c.id, 'garrison', -lost, '断粮，士卒逃散', { kind: 'upkeep', ref: 'garrison' });
      bump(s, c.id, 'minxin', -Math.round(60 * shortRatio) / 10, '城中断粮', { kind: 'upkeep', ref: 'garrison' });
      // 断粮损兵必有急报（审查：72 个断粮城月里 60 个无急报）
      if (mineSide(s, c.controller) && lost > 0) report(s, { cat: '急报', urgent: c.controller === s.player, node: c.id, text: `${nodeName(c.id)}守军缺粮。口粮应发 ${fed.need} 石，实发 ${fed.got} 石，缺 ${fed.need - fed.got} 石。${fed.cause}，士卒逃散 ${lost} 人。`, src: { kind: 'upkeep', ref: 'garrison' } });
    }
    // 驻军欠饷：按缺饷比例逃散（至多半成）、吏治下降（2026-11-28 复核：实发零两与足饷结果相同）
    const unpaid = garrisonPay.get(c.id) ?? 0;
    // 欠多少逃多少：不设起逃门槛（B1-1a-5：缺饷一分处差一两银多逃百人）
    if (unpaid > 0 && c.garrison > 0) {
      const lost = Math.round(c.garrison * 0.05 * unpaid);
      if (lost > 0) bump(s, c.id, 'garrison', -lost, `欠饷 ${Math.round(unpaid * 100)}%，士卒逃散`, { kind: 'upkeep', ref: 'garrison' });
      bump(s, c.id, 'order', -Math.round(2 * unpaid * 10) / 10, '驻军欠饷，营伍骚动', { kind: 'upkeep', ref: 'garrison' });
      // 逃散了人就报（B1-1f：欠饷不足五成时损兵无急报），缺额过半才算紧急
      if (lost > 0 && c.controller === s.player) report(s, { cat: '急报', urgent: unpaid >= 0.5, node: c.id, text: `${nodeName(c.id)}府库空虚，驻军欠饷 ${Math.round(unpaid * 100)}%，士卒逃散 ${lost} 人。可调银、粜粮、劝饷，或裁兵。`, src: { kind: 'upkeep', ref: 'garrison' } });
    }
    popGrowth(s, c);
    checkShortage(s, c);
  }
  return shortfalls;
}

function applyPolicy(s: GameState, c: City) {
  const src = { kind: 'policy' as const, ref: c.policy };
  const p = c.pop;
  switch (c.policy) {
    case 'agri': if (c.silver >= Math.round(p * 20)) { bump(s, c.id, 'silver', -Math.round(p * 20), '劝农开销', src); const b = c.agri; bump(s, c.id, 'agri', Math.min(100 - c.agri, devStep(c.agri)), '劝农', src); noteMilestone(s, c, 'agri', b); } break;
    case 'commerce': if (c.silver >= Math.round(p * 15)) { bump(s, c.id, 'silver', -Math.round(p * 15), '通商开销', src); const b = c.commerce; bump(s, c.id, 'commerce', Math.min(100 - c.commerce, devStep(c.commerce)), '通商', src); noteMilestone(s, c, 'commerce', b); } break;
    case 'fortify': if (c.silver >= Math.round(p * 40 + 2000)) { bump(s, c.id, 'silver', -Math.round(p * 40 + 2000), '修城开销', src); bump(s, c.id, 'wall', 3, '整军修城', src); } break;
    case 'relief': if (c.grain >= reliefGrain(p)) { bump(s, c.id, 'grain', -reliefGrain(p), '赈济放粮', src); bump(s, c.id, 'minxin', 3, '赈济', src); } break;
    case 'edu': if (c.silver >= Math.round(p * 25)) { bump(s, c.id, 'silver', -Math.round(p * 25), '兴学开销', src); const b = c.edu; bump(s, c.id, 'edu', Math.min(100 - c.edu, devStep(c.edu)), '兴学', src); noteMilestone(s, c, 'edu', b); } break;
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
    const leg = economicRoute(s, a.faction, c.id, sup.id);
    if (leg.reason) lootNote = '，无路解回，散于军中';
    else if (leg.days > 30) { dispatchConvoy(s, { id: `loot_${a.id}_${s.turn}`, faction: a.faction, from: c.id, to: sup.id, grain: 0, silver: loot, sent: s.turn, arrive: s.turn + Math.ceil(leg.days / 30) - 1, days: leg.days, path: leg.path }); lootNote = `，解往${nodeName(sup.id)}在途`; }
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
  // 与手动粜粮同一口径：同一市面、同一用量，价差不因「谁来卖」而异
  // （2026-12-05 审查：自动市粜恒按 0.85 平价，手动还要按市面用量折价，同量差 17.6%，玩家越主动经营越吃亏）
  const unit = tradeQuote(s, c, -sell).unit;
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
  if (c.grain >= up.grain * 2 || netChange(s, c.id, 'grain') >= 0) return;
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
  return economicRoute(s, f, from, to).reason ?? null;
}

/** 粮台到军中的转运：到达比例（扣途耗）与天数。驻在粮台则无耗；粮道断了 keep 为 0 */
export function supplyLegOf(s: GameState, a: { faction: string; location: string; supply: string }): { keep: number; days: number } {
  if (a.location === a.supply) return { keep: 1, days: 0 };
  const leg = economicRoute(s, a.faction, a.supply, a.location);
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

/** 记下出发点，以后遇到封锁只核对尚未走过的路。 */
export function dispatchConvoy(s: GameState, v: Convoy) {
  v.cursor = { node: v.from, progress: 0, turn: v.sent - 1 };
  (s.convoys ??= []).push(v);
}

/** 沿实有的道路走完指定天数，返回最后通过的节点及尚在行进的路段。 */
function moveConvoy(from: string, path: string[], days: number) {
  let node = from, index = 0;
  for (; index < path.length; index++) {
    const edge = routeBetween(node, path[index]);
    if (!edge || days < edge.days) break;
    days -= edge.days;
    node = path[index];
  }
  return { node, path: path.slice(index), progress: index < path.length ? days : 0 };
}

function convoyCargo(v: Convoy) {
  return [v.troops ? `兵 ${v.troops} 人` : '', v.grain ? `粮 ${v.grain} 石` : '', v.silver ? `银 ${v.silver} 两` : '', v.pop ? `百姓约 ${v.pop} 万口` : ''].filter(Boolean).join('、');
}

export function convoyPosition(s: GameState, v: Convoy) {
  return v.cursor ? { node: v.cursor.node, progress: v.cursor.progress, path: v.path }
    : moveConvoy(v.from, v.path, Math.max(0, s.turn - v.sent) * 30);
}

/** 从上月实际停留点复查原定余程，转投路程按实际日数修改到期月。目的城失守先求折回，途中断道就近转投七成。 */
export function arriveConvoys(s: GameState) {
  if (!s.convoys?.length) return;
  const keep: Convoy[] = [];
  for (const v of s.convoys) {
    if (v.cursor?.turn === s.turn) { keep.push(v); continue; }
    const prev = convoyPosition(s, v);
    const dest = s.cities[v.to], source = s.cities[v.from];
    const mine = mineSide(s, v.faction), src = { kind: 'order' as const, ref: v.id, turn: v.sent };
    const original = v.to;
    const lost = !dest || !friendly(s, v.faction, dest.controller);
    const besieged = s.sieges[v.to] && !friendly(s, v.faction, s.sieges[v.to].attacker);
    let leg = supplyRoute(s, v.faction, prev.node, v.to, prev.path, prev.progress > 0);
    if (lost || besieged || leg.reason) {
      const cause = lost ? `${nodeName(v.to)}已失` : besieged ? `${nodeName(v.to)}被围` : leg.reason;
      const back = (lost || besieged) && source?.controller === v.faction && !s.sieges[v.from] && v.from !== v.to
        ? supplyRoute(s, v.faction, prev.node, v.from) : null;
      if (back && !back.reason) {
        v.to = v.from;
        leg = back;
        if (mine) report(s, { cat: '急报', node: v.from, text: `运往${nodeName(original)}的${convoyCargo(v)}，因${cause}，折回${nodeName(v.from)}。`, src });
      } else {
        const alt = Object.values(s.cities).filter(c => c.controller === v.faction && !s.sieges[c.id] && c.id !== v.to)
          .map(c => ({ c, leg: supplyRoute(s, v.faction, prev.node, c.id) })).filter(x => !x.leg.reason)
          .sort((a, b) => a.leg.days - b.leg.days || a.c.id.localeCompare(b.c.id))[0];
        // 停在本方城中（未上路，或正好歇在一城）即就地入库，不算途中散失（B1-1d）
        const stay = !!alt && alt.c.id === prev.node && prev.progress === 0;
        if (mine) report(s, { cat: '急报', urgent: true, node: alt?.c.id ?? prev.node, text: `运往${nodeName(original)}的${convoyCargo(v)}${stay ? `尚在${nodeName(prev.node)}` : `行至${nodeName(prev.node)}一带`}，前路受阻（${cause}），${stay ? `就地入库` : alt ? `转投${nodeName(alt.c.id)}，途中散失三成` : '无处可投，在途散失'}。`, src });
        if (!alt) continue;
        v.to = alt.c.id;
        leg = alt.leg;
        if (!stay) {
          v.grain = Math.round(v.grain * 0.7); v.silver = Math.round(v.silver * 0.7);
          if (v.troops) v.troops = Math.round(v.troops * 0.7);
          if (v.pop) v.pop = Math.round(v.pop * 0.7 * 10000) / 10000;
        }
      }
    }
    const progress = leg.path[0] === prev.path[0] ? prev.progress : 0;
    const remaining = Math.max(0, leg.days - progress);
    // 旧档没有停留点；若已过原定到期月，计入其后尚未处理的月份。
    const months = Math.max(1, v.cursor ? s.turn - v.cursor.turn : s.turn - v.arrive + 1);
    const daysAvailable = months * 30;
    const next = moveConvoy(prev.node, leg.path, daysAvailable + progress);
    if (next.path.length) {
      v.arrive = s.turn + Math.ceil((remaining - daysAvailable) / 30);
      v.days = (s.turn - v.sent + 1) * 30 + remaining - daysAvailable;
      v.path = next.path;
      v.cursor = { node: next.node, progress: next.progress, turn: s.turn };
      keep.push(v);
      continue;
    }
    const label = v.to === v.from ? `折返${nodeName(v.from)}运到` : `自${nodeName(v.from)}运到`;
    if (v.grain) bump(s, v.to, 'grain', v.grain, label + '粮', src);
    if (v.silver) bump(s, v.to, 'silver', v.silver, label + '银', src);
    if (v.troops) bump(s, v.to, 'garrison', v.troops, `${nodeName(v.from)}撤来之兵入城`, src);
    if (v.pop) { bump(s, v.to, 'pop', v.pop, `${nodeName(v.from)}百姓迁来落籍`, src); bump(s, v.to, 'minxin', -3, '安置迁民', src); }
    if (mine) report(s, { cat: '内政', node: v.to, text: v.to === v.from ? `${convoyCargo(v)}已折回${nodeName(v.from)}并入库。` : `自${nodeName(v.from)}起运的${convoyCargo(v)}，运到${nodeName(v.to)}。`, src });
  }
  s.convoys = keep;
}
