/* 历法：内部用回合序号，界面显示所奉政权的年号与农历月，括号注公元年。
 * 回合 0 = 甲申年五月（1644）。闰月单独算一回合。 */
import type { Polity } from './types';

/** 1644—1662 年的闰月（农历年 → 闰几月）。
 *  2026-12-05 审查：原表七项错五。今按定朔定气重算（北京地方时与 UTC+8 两种口径结论一致），
 *  并与十条史载日期逐日核对：北京陷 1644-04-25 三月十九、扬州破 1645-05-20 四月廿五、
 *  张献忠死 1647-01-02 十一月廿七、姜瓖反正 1649-01-15 十二月初三、多尔衮卒 1650-12-31 十二月初九、
 *  桂林大捷 1652-08-07 七月初四、尼堪死 1652-12-23 十一月廿三、顺治崩 1661-02-05 正月初七、
 *  郑军出发 1661-04-21 三月廿三、郑成功卒 1662-06-23 五月初八。回归见 tests/review1205.test.ts。
 *  1662 年闰月序数（闰正／闰二）在朔望临界上尚有异说，此处取闰正月，待考。 */
export const LEAP_MONTHS: Record<number, number> = { 1645: 6, 1648: 5, 1651: 2, 1653: 7, 1656: 5, 1659: 3, 1662: 1 };
export const START = { year: 1644, month: 5 };
export const END = { year: 1662, month: 12 };

export interface LunarMonth { year: number; month: number; leap: boolean }

const MONTHS: LunarMonth[] = (() => {
  const out: LunarMonth[] = [];
  for (let y = START.year; y <= END.year; y++) {
    for (let m = 1; m <= 12; m++) {
      if (y === START.year && m < START.month) continue;
      out.push({ year: y, month: m, leap: false });
      if (LEAP_MONTHS[y] === m) out.push({ year: y, month: m, leap: true });
    }
  }
  return out;
})();

export const TOTAL_TURNS = MONTHS.length;

export function lunarOf(turn: number): LunarMonth {
  if (turn < 0 || turn >= MONTHS.length) throw new RangeError('turn out of range: ' + turn);
  return MONTHS[turn];
}

export function turnOf(year: number, month: number, leap = false): number {
  const i = MONTHS.findIndex(m => m.year === year && m.month === month && m.leap === leap);
  if (i < 0) throw new RangeError(`no such month ${year}-${month}${leap ? '闰' : ''}`);
  return i;
}

const STEMS = '甲乙丙丁戊己庚辛壬癸';
const BRANCHES = '子丑寅卯辰巳午未申酉戌亥';
export function ganzhi(year: number): string {
  const n = year - 4;
  return STEMS[((n % 10) + 10) % 10] + BRANCHES[((n % 12) + 12) % 12];
}

const DIGITS = '〇一二三四五六七八九';
export function cnNum(n: number): string {
  if (n <= 10) return n === 10 ? '十' : DIGITS[n];
  if (n < 20) return '十' + DIGITS[n - 10];
  const t = Math.floor(n / 10), u = n % 10;
  return DIGITS[t] + '十' + (u ? DIGITS[u] : '');
}

export function monthName(m: LunarMonth): string {
  const base = m.month === 1 ? '正' : cnNum(m.month);
  return (m.leap ? '闰' : '') + base + '月';
}

/** 某政权在某回合使用的年号纪年，如“崇祯十七年”；无可用年号时用干支。 */
export function eraYear(polity: Polity | undefined, turn: number): string {
  const lm = lunarOf(turn);
  if (polity) {
    const eras = polity.eras.filter(e => e.fromTurn <= turn && lm.year >= e.firstYear);
    const era = eras[eras.length - 1];
    if (era) {
      const n = lm.year - era.firstYear + 1;
      return era.name + (n === 1 ? '元' : cnNum(n)) + '年';
    }
  }
  return ganzhi(lm.year) + '年';
}

/** 完整日期：“崇祯十七年五月（1644）” */
export function dateLabel(polity: Polity | undefined, turn: number): string {
  const lm = lunarOf(turn);
  return `${eraYear(polity, turn)}${monthName(lm)}（${lm.year}）`;
}

/** 不带年号的短日期：“甲申五月” */
export function shortDate(turn: number): string {
  const lm = lunarOf(turn);
  return ganzhi(lm.year) + monthName(lm);
}
