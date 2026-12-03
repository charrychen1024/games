/* 南明 · 字体子集的字表：扫描 src/ 与 index.html 中会显示出来的文字（跳过代码注释），
 * 供 tools/build-fonts.mjs 生成子集，也供 tests/fonts.test.ts 核对。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');

/** 书法字只收“短串”里的字：一处字面量里不超过这么多个汉字（印章、名号、标题、战报大字） */
export const BRUSH_MAX_HAN = 4;
/** 无论扫描到与否都收入正文字体：可打印 ASCII 与常用中文标点 */
const ALWAYS = Array.from({ length: 0x7f - 0x20 }, (_, i) => String.fromCharCode(0x20 + i)).join('') + '，。、；：？！“”‘’（）《》【】「」…—·～';

const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const isHan = c => /\p{Script=Han}/u.test(c);
/** 会显示的字：ASCII 之外、且不是控制符、代理对残片、表情（表情走系统字体） */
const shown = c => { const u = c.codePointAt(0); return u >= 0x20 && !(u >= 0x7f && u < 0xa0) && u !== 0xfffd && !/\p{Extended_Pictographic}/u.test(c) && !/[\u{fe00}-\u{fe0f}‍]/u.test(c); };

/** TypeScript 源码去掉注释后的全部记号；另收集字面量文本（字符串、模板串的字面段） */
function scanTs(src) {
  const sc = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, src);
  let code = ''; const lits = []; const depth = []; let k;
  while ((k = sc.scan()) !== ts.SyntaxKind.EndOfFileToken) {
    // 模板串 `${…}` 之后的字面段需要重扫，否则会被当成代码（其中的 // 会误判为注释）
    if (k === ts.SyntaxKind.OpenBraceToken && depth.length) depth[depth.length - 1]++;
    else if (k === ts.SyntaxKind.CloseBraceToken && depth.length) {
      if (depth[depth.length - 1] === 0) { k = sc.reScanTemplateToken(false); if (k === ts.SyntaxKind.TemplateTail) depth.pop(); }
      else depth[depth.length - 1]--;
    } else if (k === ts.SyntaxKind.SlashToken || k === ts.SyntaxKind.SlashEqualsToken) {
      // 可能是正则：试着重扫，不是正则时 TypeScript 会原样退回
      const t = sc.reScanSlashToken(); if (t === ts.SyntaxKind.RegularExpressionLiteral) k = t;
    }
    if (k === ts.SyntaxKind.TemplateHead) depth.push(0);
    if (k === ts.SyntaxKind.SingleLineCommentTrivia || k === ts.SyntaxKind.MultiLineCommentTrivia) continue;
    code += sc.getTokenText();
    if (k === ts.SyntaxKind.StringLiteral || (k >= ts.SyntaxKind.NoSubstitutionTemplateLiteral && k <= ts.SyntaxKind.TemplateTail)) lits.push(sc.getTokenValue());
  }
  return { code, lits };
}

/** 扫描项目，返回正文字表 text、书法字表 brush（均为排好序的字符串），
 * 以及书法字的优先次序 brushRank：所在字面量越短越先（印章单字、两字名号、三字标题），同长按出现次数多少。
 * 体积超限时 build-fonts 从 brushRank 末尾往前舍，舍掉的字回退正文字体。brushCore：一两字短串里的字，不舍。 */
export function collectChars(root) {
  const files = walk(path.join(root, 'src')).filter(f => /\.(ts|css|json)$/.test(f)).concat(path.join(root, 'index.html'));
  const text = new Set(ALWAYS);
  /** 字 → [最短字面量长度, 出现次数] */
  const rank = new Map([...'0123456789'].map(c => [c, [0, 0]]));
  const note = (c, len) => { const r = rank.get(c) ?? [Infinity, 0]; r[0] = Math.min(r[0], len); r[1]++; rank.set(c, r); };
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    let code = src, lits = [];
    if (f.endsWith('.ts')) ({ code, lits } = scanTs(src));
    else if (f.endsWith('.css')) { code = src.replace(/\/\*[\s\S]*?\*\//g, ''); lits = code.match(/content:\s*(['"])(.*?)\1/g) ?? []; }
    else if (f.endsWith('.html')) { code = src.replace(/<!--[\s\S]*?-->/g, ''); [...(/<title>(.*?)<\/title>/.exec(code)?.[1] ?? '')].filter(isHan).forEach(c => note(c, 0)); /* 游戏名整串收入 */ }
    for (const c of code) if (c.codePointAt(0) > 0x7e && shown(c)) text.add(c);
    for (const l of lits) { const han = [...l].filter(isHan); if (han.length && han.length <= BRUSH_MAX_HAN) han.forEach(c => note(c, han.length)); }
  }
  const cp = (a, b) => a.codePointAt(0) - b.codePointAt(0);
  const brushRank = [...rank].sort((a, b) => a[1][0] - b[1][0] || b[1][1] - a[1][1] || cp(a[0], b[0])).map(e => e[0]);
  return { text: [...text].sort(cp).join(''), brush: [...brushRank].sort(cp).join(''), brushRank, brushCore: brushRank.filter(c => rank.get(c)[0] <= 2) };
}

/** 读 sfnt（TTF/OTF）的 cmap，返回收录的码位集合；只认格式 4 与 12，够用 */
export function cmapOf(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const n = dv.getUint16(4); let cmap = -1;
  for (let i = 0; i < n; i++) if (String.fromCharCode(...buf.subarray(12 + i * 16, 16 + i * 16)) === 'cmap') cmap = dv.getUint32(12 + i * 16 + 8);
  if (cmap < 0) throw new Error('字体没有 cmap 表');
  const out = new Set();
  const subs = dv.getUint16(cmap + 2);
  for (let i = 0; i < subs; i++) {
    const off = cmap + dv.getUint32(cmap + 4 + i * 8 + 4), fmt = dv.getUint16(off);
    if (fmt === 4) {
      const seg = dv.getUint16(off + 6) / 2, ends = off + 14, starts = ends + seg * 2 + 2, deltas = starts + seg * 2, ranges = deltas + seg * 2;
      for (let s = 0; s < seg; s++) {
        const e = dv.getUint16(ends + s * 2), st = dv.getUint16(starts + s * 2), d = dv.getInt16(deltas + s * 2), ro = dv.getUint16(ranges + s * 2);
        for (let c = st; c <= e && c !== 0xffff; c++) {
          const g = ro === 0 ? (c + d) & 0xffff : dv.getUint16(ranges + s * 2 + ro + (c - st) * 2);
          if (g) out.add(c);
        }
      }
    } else if (fmt === 12) {
      const groups = dv.getUint32(off + 12);
      for (let g = 0; g < groups; g++) { const b = off + 16 + g * 12, st = dv.getUint32(b), e = dv.getUint32(b + 4); for (let c = st; c <= e; c++) out.add(c); }
    }
  }
  return out;
}
