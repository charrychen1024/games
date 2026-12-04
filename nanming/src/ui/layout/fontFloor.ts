/* 字号下限（规格 D1-7、E1-4、E3-3）：平板、手机上不出现小于 12px 的字。
 * 不逐条改原样式（电脑网页画面不能变），而是在启动时扫一遍样式表：凡写了小于 12px 字号的规则，补一条只在 tablet、phone 档位生效的覆盖规则。 */

/** 规则写的像素字号（纯函数）；不是 px 的返回 null */
export function pxOf(v: string): number | null {
  const m = /^\s*([\d.]+)px\s*$/.exec(v);
  return m ? +m[1] : null;
}

/** 给一个选择器列表的每一项都加上档位前缀（纯函数）。:root、html 开头的选择器把条件并到 html 上 */
export function scopeSelector(sel: string, scope = 'html[data-layout="tablet"]'): string {
  return sel.split(',').map(s => s.trim()).filter(Boolean).map(s => {
    if (/^(:root|html)\b/.test(s)) return s.replace(/^(:root|html)/, scope);
    return `${scope} ${s}`;
  }).join(', ');
}

const SCOPES = ['html[data-layout="tablet"]', 'html[data-layout="phone"]'];

/** 扫描样式表，补出覆盖规则；返回补了几条。只跑一次 */
let done = false;
export function floorFonts(min = 12, doc: Document = document): number {
  if (done) return 0;
  done = true;
  const out: string[] = [];
  const walk = (rules: CSSRuleList) => {
    for (const r of Array.from(rules)) {
      if ('cssRules' in r && !(r instanceof CSSStyleRule)) { try { walk((r as CSSGroupingRule).cssRules); } catch { /* 跨域样式表读不到 */ } continue; }
      if (!(r instanceof CSSStyleRule)) continue;
      const v = r.style.fontSize, px = pxOf(v);
      // 像素小于下限的直接抬到下限；em、%、rem 等相对字号算不出实际大小，取 max(下限, 原值)
      if (px !== null ? px < min : /^[\d.]+(em|rem|%)$/.test(v.trim()) && parseFloat(v) < (v.includes('%') ? 100 : 1)) out.push(`${SCOPES.map(sc => scopeSelector(r.selectorText, sc)).join(', ')} { font-size: ${px !== null ? `${min}px` : `max(${min}px, ${v})`}; }`);
    }
  };
  for (const sh of Array.from(doc.styleSheets)) { try { walk(sh.cssRules); } catch { /* 跨域 */ } }
  if (!out.length) return 0;
  const st = doc.createElement('style');
  st.id = 'font-floor';
  st.textContent = out.join('\n');
  doc.head.append(st);
  return out.length;
}
