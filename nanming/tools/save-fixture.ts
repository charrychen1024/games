/* 南明 · 生成当前版本的样本存档：npx tsx tools/save-fixture.ts
 * 写入 tests/fixtures/saves/v<SAVE_VERSION>.json（导出存档的格式），供迁移测试长期保留。
 * 已有同版本样本时不覆盖：样本是“当时的档”，不随规则改动重生成。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createState1644 } from '../src/data/scenario1644';
import { runMonthAuto } from '../src/core/turn';
import { serialize, compactState, SAVE_VERSION } from '../src/core/save';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures', 'saves');
const file = path.join(dir, `v${SAVE_VERSION}.json`);
if (fs.existsSync(file) && !process.argv.includes('--force')) { console.log('已有 ' + file + '，不覆盖（--force 强制）'); process.exit(0); }
let s = createState1644();
for (let i = 0; i < 1; i++) s = runMonthAuto(s, []);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(file, serialize(compactState(s), `样本 v${SAVE_VERSION}`));
console.log('写入 ' + file + '（' + (fs.statSync(file).size / 1024).toFixed(0) + 'KB）');
