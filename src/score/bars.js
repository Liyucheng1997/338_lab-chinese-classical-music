// 逐小节的简谱：解析、校验、就地修补。AI 作曲的每一行谱都先过这里，再交给 jianpu.js 编译。
// 语法是 jianpu.js 的子集，比它严格：拍数不对、音域超出、乐器奏不出的写法都会被指出来。

import { noteToMidi, parseTonic } from './jianpu.js';

/** 四件乐器能写什么：可用的调、音域（MIDI）、可用记号、和音最多几个音、能否逐弦刮奏 */
export const INSTRUMENTS = {
  guzheng: { name: '古筝', tonics: ['D4'], lo: 38, hi: 86, flags: '~^*>;', chord: 5, sweep: true },
  erhu: { name: '二胡', tonics: ['D4', 'F4', 'G4', 'A4'], lo: 62, hi: 88, flags: '~*>;', chord: 0, sweep: false },
  suona: { name: '唢呐', tonics: ['G4', 'A4', 'D5'], lo: 66, hi: 95, flags: '~*>;', chord: 0, sweep: false },
  pipa: { name: '琵琶', tonics: ['G3', 'A3', 'D4'], lo: 45, hi: 84, flags: '~^*>;xo', chord: 4, sweep: true },
};

const PITCH = /^([#b]?)([1-7])('{0,3}|,{0,3})$/;
const EPS = 1e-6;

const degree = (p) => {
  const m = PITCH.exec(p);
  return m && { acc: m[1], deg: +m[2], oct: m[3][0] === ',' ? -m[3].length : m[3].length };
};
const spell = (d) => d.acc + d.deg + (d.oct < 0 ? ','.repeat(-d.oct) : "'".repeat(d.oct));
const midiOf = (d, tonic) => noteToMidi(tonic, d.deg, d.oct, d.acc === '#' ? 1 : d.acc === 'b' ? -1 : 0);

/** 某件乐器在某个调上最低、最高能写到哪个音（自然音级，简谱写法） */
export function rangeOf(instrument, tonicName) {
  const { lo, hi } = INSTRUMENTS[instrument];
  const tonic = parseTonic(tonicName);
  const all = [];
  for (let oct = -3; oct <= 3; oct++) for (let deg = 1; deg <= 7; deg++) all.push({ acc: '', deg, oct });
  const inside = all.filter((d) => midiOf(d, tonic) >= lo && midiOf(d, tonic) <= hi);
  return [spell(inside[0]), spell(inside.at(-1))];
}

const tidy = (s) => String(s ?? '').replace(/[’‘′]/g, "'").replace(/，/g, ',').replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/\|/g, ' ');

/** 按空白切词；[ ] < > { } 内部的空格保留，圆括号单独成词，倚音与主音之间的空格去掉 */
function words(line) {
  const src = tidy(line).replace(/\}\s+/g, '}');
  const out = [];
  for (let i = 0; i < src.length;) {
    if (/\s/.test(src[i])) { i++; continue; }
    if (src[i] === '(' || src[i] === ')') { out.push(src[i++]); continue; }
    let word = '';
    while (i < src.length && !/[\s()]/.test(src[i])) {
      const close = { '[': ']', '<': '>', '{': '}' }[src[i]];
      const end = close ? src.indexOf(close, i) : i;
      const stop = end < 0 ? src.length - 1 : end; // 没有配对的括号：余下的整段算一个看不懂的词
      word += src.slice(i, stop + 1);
      i = stop + 1;
    }
    out.push(word);
  }
  return out;
}

const length = (unders, dots) => 0.5 ** unders * (dots === 2 ? 1.75 : dots === 1 ? 1.5 : 1);

/**
 * 解析一个词。返回 { kind, beats, pitches, flags, unders, dots, graces, slide, out, errors }；完全认不出时 kind 为空。
 * out 是改正后的写法（移回音域、去掉不支持的记号），没有错误时与原意相同。
 */
function readWord(word, spec, tonic) {
  if (word === '(' || word === ')') return { kind: word === '(' ? 'open' : 'close', beats: 0, out: word, errors: [] };
  const ext = /^-(_{0,4})(\.?)$/.exec(word);
  if (ext) return { kind: 'ext', beats: length(ext[1].length, ext[2].length), out: word, errors: [] };

  const errors = [];
  const bad = (why) => ({ kind: '', beats: 0, out: '', errors: [why] });
  const m = /^(?:\{([^}]*)\}\s*)?(\/?)(?:\[([^\]]*)\]|<([^>]*)>|([#b]?[0-7][',]*))([_.~^*>;xo]*)$/.exec(word);
  if (!m) return bad(`看不懂“${word}”`);
  const [, graceText, slide, chordText, runText, single, tail] = m;
  const unders = (tail.match(/_/g) || []).length;
  const dots = (tail.match(/\./g) || []).length;
  if (unders > 4 || dots > 2) return bad(`“${word}”的时值写法不对`);
  let flags = [...new Set(tail.replace(/[_.]/g, ''))].join('');
  const wrong = [...flags].filter((f) => !spec.flags.includes(f));
  if (wrong.length) {
    errors.push(`${spec.name}没有“${wrong.join('')}”这个记号（${word}）`);
    flags = [...flags].filter((f) => spec.flags.includes(f)).join('');
  }
  const beats = length(unders, dots);
  const time = '_'.repeat(unders) + '.'.repeat(dots);

  // 音高：超出音域的整八度移回来
  const pitch = (text) => {
    const d = degree(text);
    if (!d) { errors.push(`“${word}”里的“${text}”不是音`); return null; }
    if (midiOf(d, tonic) < spec.lo || midiOf(d, tonic) > spec.hi) {
      errors.push(`“${text}”超出${spec.name}的音域`);
      while (midiOf(d, tonic) < spec.lo) d.oct++;
      while (midiOf(d, tonic) > spec.hi) d.oct--;
    }
    return { ...d, midi: midiOf(d, tonic), text: spell(d) };
  };
  const pitchList = (text) => text.trim().split(/\s+/).filter(Boolean).map(pitch).filter(Boolean);

  if (single?.[0] === '0') {
    if (single !== '0') return bad(`看不懂“${word}”`);
    return { kind: 'rest', beats, unders, dots, pitches: [], flags: '', graces: [], out: '0' + time, errors };
  }
  const graces = graceText === undefined ? [] : pitchList(graceText);
  if (graces.length > 4) { errors.push(`“${word}”的倚音超过四个`); graces.length = 4; }
  const head = (graces.length ? `{${graces.map((g) => g.text).join(' ')}}` : '');
  const base = { beats, unders, dots, flags, graces, errors };

  if (single !== undefined) {
    const p = pitch(single);
    if (!p) return bad(`看不懂“${word}”`);
    return { ...base, kind: 'note', slide: !!slide, pitches: [p], out: head + slide + p.text + time + flags };
  }
  if (slide) errors.push(`滑音“/”只能写在单音前（${word}）`);
  if (chordText !== undefined) {
    let ps = pitchList(chordText);
    if (!ps.length) return bad(`“${word}”里没有音`);
    if (ps.length > 1 && ps.length > spec.chord) {
      errors.push(spec.chord ? `${spec.name}同时最多奏 ${spec.chord} 个音（${word}）` : `${spec.name}不能奏和音（${word}）`);
      ps = ps.sort((a, b) => a.midi - b.midi).slice(-Math.max(1, spec.chord));
    }
    if (ps.length === 1) return { ...base, kind: 'note', slide: false, pitches: ps, out: head + ps[0].text + time + flags };
    return { ...base, kind: 'chord', pitches: ps, out: `${head}[${ps.map((p) => p.text).join(' ')}]${time}${flags}` };
  }
  if (runText.includes('..')) {
    const ends = runText.split('..').map((s) => s.trim());
    const ps = ends.map(pitch);
    if (ends.length !== 2 || ps.some((p) => !p)) return bad(`“${word}”的刮奏写法不对`);
    if (!spec.sweep) return bad(`${spec.name}不能刮奏（${word}）`);
    return { ...base, kind: 'sweep', pitches: ps, out: `${head}<${ps[0].text}..${ps[1].text}>${time}${flags}` };
  }
  const ps = pitchList(runText);
  if (!ps.length) return bad(`“${word}”里没有音`);
  if (ps.length > 16) { errors.push(`“${word}”里的音超过 16 个`); ps.length = 16; }
  return { ...base, kind: 'run', pitches: ps, out: `${head}<${ps.map((p) => p.text).join(' ')}>${time}${flags}` };
}

/** 解析一小节，只取看得懂的部分（画谱、统计用） */
export function readBar(line, { instrument, tonic }) {
  const t = parseTonic(tonic);
  return words(line).map((w) => readWord(w, INSTRUMENTS[instrument], t)).filter((i) => i.kind);
}

/** 把时长拆成“-”或休止 */
function fill(beats, asRest) {
  const out = [];
  let left = beats;
  for (let u = 0; u <= 4 && left > EPS; u++) {
    const len = 0.5 ** u;
    while (left >= len - EPS) { out.push((asRest ? '0' : '-') + '_'.repeat(u)); left -= len; }
  }
  return out;
}

const num = (x) => String(+x.toFixed(3));

/**
 * 校验一小节。ctx = { instrument, tonic: 'D4', full: 每小节几拍（四分音符） }
 * 返回 { error: 给模型看的说明或空串, fixed: 一定能演奏的写法 }
 */
export function lintBar(line, { instrument, tonic, full }) {
  const spec = INSTRUMENTS[instrument];
  const t = parseTonic(tonic);
  const items = words(line).map((w) => readWord(w, spec, t));
  const errors = [...new Set(items.flatMap((i) => i.errors))];
  const total = items.reduce((s, i) => s + i.beats, 0);
  if (Math.abs(total - full) > EPS && !(errors.length && items.some((i) => !i.kind))) errors.push(`时值合计 ${num(total)} 拍，应为 ${num(full)} 拍`);
  else if (Math.abs(total - full) > EPS) errors.push('改完后请重新数一遍拍数');

  const kept = [];
  let sum = 0;
  for (const i of items) {
    if (!i.kind) continue;
    if (i.beats && sum + i.beats > full + EPS) break;
    kept.push(i);
    sum += i.beats;
  }
  const out = kept.map((i) => i.out);
  if (full - sum > EPS) {
    const last = kept.filter((i) => i.beats).at(-1);
    out.push(...fill(full - sum, !last || !['note', 'chord', 'ext'].includes(last.kind)));
  }
  return { error: errors.slice(0, 4).join('；'), fixed: out.join(' ') };
}

/** 连线成对：多余的收尾删掉，忘了收的在两小节内补上。bars 是各小节的谱 */
export function closeSlurs(bars, maxBars = 2) {
  let openAt = -1;
  return bars.map((bar, i) => {
    const out = [];
    for (const w of words(bar)) {
      if (w === '(') {
        if (openAt >= 0) out.push(')');
        openAt = i;
      } else if (w === ')') {
        if (openAt < 0) continue;
        openAt = -1;
      }
      out.push(w);
    }
    if (openAt >= 0 && (i - openAt + 1 >= maxBars || i === bars.length - 1)) {
      out.push(')');
      openAt = -1;
    }
    return out.join(' ');
  });
}
