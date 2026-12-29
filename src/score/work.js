// AI 写出的作品（JSON）→ 能合成、能演奏的曲目；以及小节号 ↔ 秒的换算。网页、测试与工具共用。

import { compileJianpu } from './jianpu.js';
import { Timeline } from '../perform/timeline.js';
import { INSTRUMENTS, lintBar, closeSlurs } from './bars.js';

export const DYNAMICS = ['pp', 'p', 'mp', 'mf', 'f', 'ff'];
const clampInt = (v, lo, hi, fallback) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fallback);

/** 作品里与校验有关的几项，非法值换成稳妥的默认值 */
export function contextOf(raw) {
  const instrument = INSTRUMENTS[raw.instrument] ? raw.instrument : 'guzheng';
  const { tonics } = INSTRUMENTS[instrument];
  const tonic = tonics.includes(raw.tonic) ? raw.tonic : tonics[0];
  const beatType = raw.beatType === 8 ? 8 : 4;
  const beats = clampInt(raw.beats, 1, 12, 4);
  return { instrument, tonic, beats, beatType, full: (beats * 4) / beatType };
}

/** 找出写错的小节：[{ number, error }] */
export function findFaults(raw) {
  const ctx = contextOf(raw);
  return raw.measures.flatMap((m, i) => {
    const { error } = lintBar(m.notes, ctx);
    return error ? [{ number: i + 1, error }] : [];
  });
}

const sectionName = (s) => String(s).replace(/[|()（）[\]<>{}]/g, '').trim().replace(/\s+/g, '·').slice(0, 16);

/** 作品 → 文字简谱。仍有问题的小节就地修补，保证一定能演奏 */
export function toJianpu(raw) {
  const ctx = contextOf(raw);
  const bars = closeSlurs(raw.measures.map((m) => lintBar(m.notes, ctx).fixed));
  const names = new Map((raw.sections || []).filter((s) => s.title).map((s) => [s.measure, sectionName(s.title)]));
  const opening = clampInt(raw.measures[0]?.tempo || 0, 30, 220, 72);
  const lines = [`@title ${String(raw.title).replace(/\s+/g, ' ')}`, `@instrument ${ctx.instrument}`, `@tonic ${ctx.tonic}`, `@tempo ${opening}`, `@meter ${ctx.beats}/${ctx.beatType}`, ''];
  let tempo = opening;
  let level = DYNAMICS.indexOf('mf');
  let wedge = '';
  raw.measures.forEach((m, i) => {
    const marks = [];
    if (names.get(i + 1)) marks.push(`!sec=${names.get(i + 1)}`);
    const next = m.tempo > 0 ? clampInt(m.tempo, 30, 220, tempo) : tempo;
    if (next !== tempo) marks.push(`!t=${(tempo = next)}`);
    const dyn = DYNAMICS.indexOf(m.dyn);
    if (dyn >= 0) { marks.push('!' + DYNAMICS[(level = dyn)]); wedge = ''; }
    const kind = ['crescendo', 'diminuendo'].includes(m.wedge) ? m.wedge : '';
    if (kind && kind !== wedge) {
      // 连着几小节的渐强 / 渐弱并成一条，目标是其后写明的力度；没写就变化一档
      let j = i + 1;
      while (raw.measures[j]?.wedge === kind && !DYNAMICS.includes(raw.measures[j].dyn)) j++;
      const step = kind === 'crescendo' ? 1 : -1;
      const target = DYNAMICS.indexOf(raw.measures[j]?.dyn);
      const to = target >= 0 && (target - level) * step > 0 ? target : Math.min(5, Math.max(0, level + step));
      marks.push(`!cresc=${DYNAMICS[to]}:${(j - i) * ctx.full}`);
      level = to;
    }
    wedge = kind;
    lines.push([...marks, bars[i], '|'].join(' '));
  });
  return lines.join('\n');
}

/** 作品 → 曲目（与 pieces.js 里的条目同形） */
export function toPiece(raw, { id, composer = 'Claude' }) {
  const ctx = contextOf(raw);
  const slow = (raw.measures[0]?.tempo || 72) < 76;
  return {
    id, title: String(raw.title), instrument: ctx.instrument, instrumentName: INSTRUMENTS[ctx.instrument].name,
    composer, blurb: raw.intro || '', tonic: ctx.tonic, text: toJianpu(raw),
    timeline: { fermataStretch: 0.8, ...(ctx.instrument === 'erhu' && slow ? { rubato: { amp: 0.05, period: ctx.full } } : {}) },
    perform: {}, reverb: {},
  };
}

/** 每小节开始的秒数，以及全曲奏完的时刻 */
export function barTimes(piece) {
  const score = compileJianpu(piece.text, { tonic: piece.tonic });
  const tl = new Timeline(score, piece.timeline || {});
  return { times: score.barBeats.map((b) => tl.time(b)), end: tl.time(score.totalBeats), score };
}
