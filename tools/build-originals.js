// 把 Claude 写的示范曲（与网页作曲功能同一份提示词的产物）汇成 src/score/originals.js。
// node tools/build-originals.js <目录>   目录里每件乐器两个文件：guzheng.json（作品原文）与 guzheng-wish.txt（当时写的话）
import fs from 'node:fs';
import path from 'node:path';
import { INSTRUMENTS } from '../src/score/bars.js';
import { findFaults } from '../src/score/work.js';

const dir = process.argv[2];
if (!dir) throw new Error('用法：node tools/build-originals.js <目录>');
const items = Object.keys(INSTRUMENTS).map((k) => {
  const raw = JSON.parse(fs.readFileSync(path.join(dir, `${k}.json`), 'utf8'));
  const faults = findFaults(raw);
  if (faults.length) throw new Error(`${raw.title}：${faults.map((f) => `第 ${f.number} 小节 ${f.error}`).join('；')}`);
  return { id: `claude-${k}`, wish: fs.readFileSync(path.join(dir, `${k}-wish.txt`), 'utf8').trim(), raw };
});
const pretty = (o) => JSON.stringify(o, (key, v) => (key === 'measures' ? v.map((m) => JSON.stringify(m)) : v), 1)
  .replace(/^(\s*)"(\{\\"notes.*\})"(,?)$/gm, (_, sp, body, comma) => sp + JSON.parse(`"${body}"`) + comma);
const file = new URL('../src/score/originals.js', import.meta.url);
fs.writeFileSync(file, `// Claude 的示范曲：用网页「请 Claude 作一曲」的同一份提示词写成，未经改动。由 tools/build-originals.js 生成。\nexport const ORIGINALS = ${pretty(items)};\n`);
console.log(items.map((i) => `${i.raw.title}（${i.raw.measures.length} 小节）`).join('、'));
