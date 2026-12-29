// AI 作曲与赏析：校验、修补、转谱、草稿解析、提示词资料、备份。不联网，不调用 Claude。
import test from 'node:test';
import assert from 'node:assert/strict';
import { INSTRUMENTS, rangeOf, lintBar, closeSlurs, readBar } from '../src/score/bars.js';
import { findFaults, toJianpu, toPiece, barTimes } from '../src/score/work.js';
import { compileJianpu } from '../src/score/jianpu.js';
import { ORIGINALS } from '../src/score/originals.js';
import { PIECES } from '../src/pieces.js';
import { systemFor, schemaFor, readDraft, applyFixes } from '../web/ai/compose.js';
import { scoreDigest, normalizeGuide } from '../web/ai/guide.js';

const zheng = { instrument: 'guzheng', tonic: 'D4', full: 4 };
const work = (measures, extra = {}) => ({
  title: '试', genre: '', instrument: 'guzheng', tonic: 'D4', mode: '', beats: 4, beatType: 4, note: '', intro: '简介', tips: [],
  sections: [{ measure: 1, title: '起', text: '开头' }], measures: measures.map((m) => ({ tempo: 0, dyn: '', wedge: '', ...(typeof m === 'string' ? { notes: m } : m) })), ...extra,
});

test('合规的小节原样通过，且修补后的写法含义不变', () => {
  for (const line of ["[1 1,]_^ 5_ 6__. 1'___ 6_ 5, <1' 6 5 3>", "<5,..1''> - {2 3}5_~ 6_ 0", "( 1 /2 ) 3> -"]) {
    const r = lintBar(line, zheng);
    assert.equal(r.error, '', line);
    assert.equal(r.fixed.replace(/\s/g, ''), line.replace(/\s/g, ''));
  }
});

test('写错的小节：指出原因，修补后一定能编译且拍数正确', () => {
  const cases = ['', '5 5 5', '5 5 5 5 5', "1''' 5 6 1", '[1 2 5 x _ 3', '乱写 3 -', '<1..> 5', '{ 5 3', '5~x 5 5 5', '- - - -', "<1 2 3 4 5 6 7 1 2 3 4 5 6 7 1 2 3> 5 5 5", '(((5 5 5 5', '5_______ 1', '|5|5|5|5|6|'];
  for (const instrument of Object.keys(INSTRUMENTS)) {
    const tonic = INSTRUMENTS[instrument].tonics[0];
    for (const line of cases) {
      for (const full of [2, 3, 4]) {
        const ctx = { instrument, tonic, full };
        const { error, fixed } = lintBar(line, ctx);
        if (!error) assert.equal(fixed.replace(/\s/g, ''), line.replace(/[\s|]/g, ''), '没报错就不该改动内容');
        assert.equal(lintBar(fixed, ctx).error, '', `修补后仍有错：“${line}” → “${fixed}”`);
        const score = compileJianpu(`@tonic ${tonic}\n@meter ${full}/4\n0 ${'0 '.repeat(full - 1)}| ${fixed} |`);
        assert.deepEqual(score.warnings, [], `${line} → ${fixed}`);
        assert.equal(score.totalBeats, full * 2);
      }
    }
  }
});

test('各乐器的限制：音域、和音、刮奏、记号', () => {
  assert.match(lintBar('[1 5] - 3 5', { ...zheng, instrument: 'erhu' }).error, /不能奏和音/);
  assert.match(lintBar("<1..1'> - 3 5", { ...zheng, instrument: 'suona', tonic: 'A4' }).error, /不能刮奏/);
  assert.match(lintBar('5x - 3 5', zheng).error, /没有“x”/);
  assert.equal(lintBar('5x - 3o 5~', { ...zheng, instrument: 'pipa' }).error, '');
  assert.match(lintBar('5, - 3 5', { ...zheng, instrument: 'erhu' }).error, /音域/);
  assert.deepEqual(rangeOf('guzheng', 'D4'), ['1,,', "1''"]);
  assert.deepEqual(rangeOf('erhu', 'D4')[0], '1');
});

test('连线跨小节最多两小节，未配对的自动收好', () => {
  assert.deepEqual(closeSlurs(['( 1 2', '3 4', '5 ) 6', '( 1 ( 2']), ['( 1 2', '3 4 )', '5 6', '( 1 ) ( 2 )']);
});

test('作品转谱：速度、力度、渐变、段落名都落到位，非法值不会漏进谱面', () => {
  const raw = work([
    { notes: '5 5 5 5', tempo: 60, dyn: 'p', wedge: 'crescendo' }, { notes: '5 5 5 5', wedge: 'crescendo' }, { notes: '5 5 5 5', dyn: 'f' },
    { notes: '5 5 5 5', tempo: 52, wedge: 'diminuendo' }, { notes: '5 5 5 5', dyn: 'pp', wedge: 'diminuendo' },
  ], { sections: [{ measure: 1, title: '起', text: 'x' }, { measure: 3, title: '水 面 |(碎)', text: 'x' }] });
  const text = toJianpu(raw);
  assert.match(text, /!p !cresc=f:8 5/);
  assert.match(text, /!t=52/);
  assert.match(text, /!sec=水·面·碎 /);
  assert.doesNotMatch(text, /undefined|NaN/);
  const score = compileJianpu(text);
  assert.deepEqual(score.warnings, []);
  assert.deepEqual(score.events.filter((e) => e.type === 'section').map((e) => e.name), ['起', '水·面·碎']);
  assert.deepEqual(compileJianpu(toJianpu({ ...raw, tonic: 'Z9', instrument: '锣', beats: NaN, beatType: 7 })).warnings, []);
});

test('每小节开始时刻与总小节数', () => {
  const piece = toPiece(work([{ notes: '5 5 5 5', tempo: 60 }, '5 5 5 5', { notes: '5 5 5 5', tempo: 120 }]), { id: 'x' });
  const { times, end } = barTimes(piece);
  assert.equal(times.length, 3);
  assert.ok(Math.abs(times[2] - 8) < 0.05 && Math.abs(end - 10) < 0.05, `${times} ${end}`);
});

for (const o of ORIGINALS) {
  test(`示范曲《${o.raw.title}》：谱面无错，赏析与段落对得上`, () => {
    assert.deepEqual(findFaults(o.raw), []);
    const piece = toPiece(o.raw, { id: o.id });
    assert.doesNotMatch(piece.text, /undefined|NaN/);
    assert.deepEqual(compileJianpu(piece.text, { tonic: piece.tonic }).warnings, []);
    const { end } = barTimes(piece);
    assert.ok(end > 80 && end < 170, `时长 ${end}`);
    const guide = normalizeGuide(o.raw, piece);
    assert.equal(guide.sections.length, o.raw.sections.length);
    assert.equal(guide.tips.length, 3);
    assert.ok(o.raw.measures.every((m) => readBar(m.notes, piece.instrument ? { instrument: piece.instrument, tonic: piece.tonic } : {}).length));
  });
}

test('提示词：指定乐器时只讲这一件，schema 只允许它', () => {
  assert.match(systemFor('pipa'), /绞弦/);
  assert.doesNotMatch(systemFor('pipa'), /唢呐（八孔/);
  assert.match(systemFor(''), /唢呐（八孔/);
  assert.deepEqual(schemaFor('erhu').properties.instrument.enum, ['erhu']);
  assert.deepEqual(schemaFor('erhu').properties.tonic.enum, INSTRUMENTS.erhu.tonics);
});

test('流式草稿：在任何位置截断都能解析', () => {
  const full = JSON.stringify(ORIGINALS[1].raw);
  let last = 0;
  for (let i = 0; i < full.length; i += 37) {
    const d = readDraft(full.slice(0, i));
    assert.ok(d.measures.length >= last);
    last = d.measures.length;
  }
  const done = readDraft(full);
  assert.equal(done.title, ORIGINALS[1].raw.title);
  assert.equal(done.instrument, 'erhu');
  assert.deepEqual(done.measures.map((m) => m.notes), ORIGINALS[1].raw.measures.map((m) => m.notes));
  assert.equal(done.writingNotes, true);
});

test('改错：只收下真正改对的小节', () => {
  const raw = work(['5 5', '5 5', '5 5 5 5', '5 5 5 5']);
  assert.equal(findFaults(raw).length, 2);
  applyFixes(raw, [{ number: 1, notes: '1 2 3 5' }, { number: 2, notes: '1 2' }, { number: 99, notes: '1 2 3 5' }]);
  assert.deepEqual(raw.measures.map((m) => m.notes), ['1 2 3 5', '5 5', '5 5 5 5', '5 5 5 5']);
});

test('赏析资料：四首名曲逐小节带时间；段落校正', () => {
  for (const p of PIECES) {
    const { times } = barTimes(p);
    const lines = scoreDigest(p).split('\n').filter((l) => /^\d+ @/.test(l));
    assert.equal(lines.length, times.length);
    assert.ok(lines.every((l) => l.replace(/^\d+ @\S+ /, '').trim()), `《${p.title}》有空小节`);
  }
  const g = normalizeGuide({
    genre: '', intro: '好', tips: [{ head: '听法：', body: '听' }],
    sections: [{ measure: 9, title: '乙', text: '乙' }, { measure: 2, title: '甲', text: '甲' }, { measure: 10, title: '太近', text: '丙' }, { measure: 9999, title: '越界', text: '丁' }],
  }, PIECES[1]);
  assert.deepEqual(g.sections.map((s) => [s.measure, s.title]), [[1, '甲'], [9, '乙'], [10, '太近']].slice(0, g.sections.length));
  assert.equal(g.sections[0].t, 0);
  assert.equal(g.tips[0].head, '听法');
  assert.throws(() => normalizeGuide({ intro: '', sections: [] }, PIECES[0]), /不完整/);
});

test('备份：导出后可以完整恢复，陌生文件被拒绝', async () => {
  const data = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    get length() { return data.size; }, key: (i) => [...data.keys()][i], getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k),
  } });
  const r = await import('../web/records.js');
  r.saveWork({ id: 'a', createdAt: 1, wish: '雨', raw: ORIGINALS[0].raw, cost: 0.1, from: null });
  r.saveGuide(PIECES[0], { intro: '好' });
  const file = r.exportRecords();
  data.clear();
  assert.equal(r.importRecords(file).length, 1);
  assert.equal(r.importRecords(file).length, 0);
  assert.equal(r.listWorks()[0].wish, '雨');
  assert.equal(r.loadGuide(PIECES[0]).intro, '好');
  assert.equal(r.loadGuide({ ...PIECES[0], text: '改过的谱' }), null);
  assert.throws(() => r.importRecords('{"app":"x"}'), /不是/);
});
