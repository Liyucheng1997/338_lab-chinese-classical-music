// 把文字简谱排成看得懂的谱面：数字、时值横线、高低八度点，指法用一个小红字标在音上。

import { readBar } from '../src/score/bars.js';

const MARKS = {
  '~': { guzheng: '摇', erhu: '揉', suona: '花', pipa: '轮' },
  '^': { guzheng: '按', pipa: '推' },
  '*': '顿', '>': '重', ';': '延', x: '绞', o: '泛',
};
const markOf = (f, instrument) => (typeof MARKS[f] === 'string' ? MARKS[f] : MARKS[f]?.[instrument] ?? '');

const span = (cls, ...kids) => {
  const s = document.createElement('span');
  s.className = cls;
  s.append(...kids);
  return s;
};
const dots = (n) => span('jp-dots', ...Array.from({ length: Math.max(0, n) }, () => document.createElement('i')));
/** 一个数字：高音点、数字（横线画在它下面）、低音点 */
const stack = (label, up = 0, low = 0) => span('jp-digit', dots(up), span('jp-num', label), dots(low));
const digit = (p) => stack(`${p.acc === '#' ? '♯' : p.acc === 'b' ? '♭' : ''}${p.deg}`, p.oct, -p.oct);

/** 一小节 → DOM */
export function barView(line, ctx) {
  const bar = span('jp-bar');
  for (const n of readBar(line, ctx)) {
    if (n.kind === 'open' || n.kind === 'close') { bar.append(span('jp-slur', stack(n.kind === 'open' ? '(' : ')'))); continue; }
    if (n.kind === 'ext') { bar.append(span('jp-note', stack('–'))); continue; }
    const mark = span('jp-mark', [...n.flags].map((f) => markOf(f, ctx.instrument)).join('') + (n.slide ? '滑' : ''));
    const body = span(`jp-body jp-${n.kind}`);
    body.style.setProperty('--u', n.unders);
    if (n.kind === 'rest') body.append(stack('0'));
    else if (n.kind === 'sweep') body.append(digit(n.pitches[0]), stack('↝'), digit(n.pitches[1]));
    else if (n.kind === 'chord') body.append(...[...n.pitches].sort((a, b) => b.midi - a.midi).map(digit));
    else body.append(...n.pitches.map(digit));
    if (n.graces.length) bar.append(span('jp-grace', ...n.graces.map(digit)));
    bar.append(span('jp-note', mark, body, n.dots ? stack('·'.repeat(n.dots)) : ''));
  }
  return bar;
}
