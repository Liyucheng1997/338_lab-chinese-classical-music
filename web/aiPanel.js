// AI 作曲与赏析的界面：信笺（写想法、看谱一行行长出来）、节目单、随演奏翻页的赏析卡、密钥与备份。
// 播放与曲库由 app.js 管，这里只通过 host 调用。

import { composePiece } from './ai/compose.js';
import { generateGuide, normalizeGuide } from './ai/guide.js';
import { getKey, setKey, clearKey, isKeyRemembered, MODEL_LABEL } from './ai/claude.js';
import { listWorks, saveWork, removeWork, loadGuide, saveGuide, exportRecords, importRecords, download } from './records.js';
import { barView } from './jianpuView.js';
import { contextOf } from '../src/score/work.js';

const $ = (id) => document.getElementById(id);
const day = (ms) => new Date(ms).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' });
const seconds = (since) => Math.round((Date.now() - since) / 1000);

/**
 * host = { current(), time(st), duration(st), select(st), seek(t), isPlaying(), play(), addWork(work) → st, dropWork(st), layout() }
 */
export function createAiPanel(host) {
  // ───────── 提示条 ─────────
  let toastTimer = 0;
  function toast(message, { action = '', onAction, ms = 6000 } = {}) {
    clearTimeout(toastTimer);
    $('toast-text').textContent = message;
    $('toast-action').hidden = !action;
    $('toast-action').textContent = action;
    $('toast-action').onclick = () => { $('toast').classList.remove('show'); onAction?.(); };
    $('toast').classList.add('show');
    if (ms) toastTimer = setTimeout(() => $('toast').classList.remove('show'), ms);
  }
  $('toast-close').addEventListener('click', () => $('toast').classList.remove('show'));
  document.querySelectorAll('dialog').forEach((d) => {
    d.querySelector('.paper-close').addEventListener('click', () => d.close());
    d.addEventListener('close', () => { if (!document.querySelector('dialog[open]')) document.activeElement?.blur(); }); // 空格键还给播放
    d.addEventListener('pointerdown', (e) => { if (e.target === d) d.dataset.outside = '1'; else delete d.dataset.outside; });
    d.addEventListener('click', (e) => { if (e.target === d && d.dataset.outside) d.close(); }); // 点纸外面关上
  });

  // ───────── 密钥与备份 ─────────
  let keyWaiter = null;
  function openKeycard(why = '') {
    $('key-error').textContent = why;
    $('key-input').value = '';
    $('key-input').placeholder = getKey() ? '已保存，填写新的会替换' : 'sk-ant-…';
    $('key-remember').checked = isKeyRemembered() || !getKey();
    $('key-clear').hidden = !getKey();
    $('keycard').showModal();
  }
  const needKey = () => (getKey() ? Promise.resolve(true) : new Promise((resolve) => { keyWaiter = resolve; openKeycard(); }));
  $('key-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const key = $('key-input').value.trim();
    if (!/^sk-ant-\S{10,}$/.test(key)) { $('key-error').textContent = '密钥应以 sk-ant- 开头，请完整粘贴。'; return; }
    try {
      setKey(key, $('key-remember').checked);
    } catch { /* 下面检查是否存住 */ }
    if (!getKey()) { $('key-error').textContent = '浏览器禁用了本地存储，密钥存不下来。'; return; }
    const done = keyWaiter;
    keyWaiter = null;
    $('keycard').close();
    done?.(true);
    showHints();
  });
  $('keycard').addEventListener('close', () => { keyWaiter?.(false); keyWaiter = null; });
  $('key-clear').addEventListener('click', () => {
    clearKey();
    showHints();
    $('key-error').textContent = '密钥已从这台电脑清除。';
    $('key-clear').hidden = true;
    $('key-input').placeholder = 'sk-ant-…';
  });
  $('open-key').addEventListener('click', () => openKeycard());
  const showHints = () => { $('letter-hint').textContent = getKey() ? '' : '需要你自己的 Claude API 密钥，按用量计费'; };
  showHints();

  $('backup').addEventListener('click', () => download(`丝竹三韵备份-${new Date().toISOString().slice(0, 10)}.json`, exportRecords(), 'application/json'));
  $('restore').addEventListener('click', () => $('restore-file').click());
  $('restore-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const added = importRecords(await file.text());
      [...added].sort((a, b) => a.createdAt - b.createdAt).forEach((w) => host.addWork(w));
      toast(added.length ? `恢复了 ${added.length} 首曲子` : '备份里的曲子这里都有了');
    } catch (err) {
      toast('没能恢复：' + err.message, { ms: 9000 });
    }
  });

  // ───────── 信笺：作曲 ─────────
  let job = null; // 正在写的曲子 { controller, draft, since, base, shown }
  let base = null; // 要改写的旧作
  const wish = $('wish');
  const savedWish = () => { try { return sessionStorage.getItem('sizhu.wish') || ''; } catch { return ''; } }; // 刷新页面不丢正在写的话
  const syncWish = () => {
    $('letter-go').disabled = !wish.value.trim();
    $('letter-error').textContent = '';
    if (!base) try { sessionStorage.setItem('sizhu.wish', wish.value); } catch { /* 刷新后要重写，不影响使用 */ }
  };
  wish.addEventListener('input', syncWish);
  wish.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('letter-form').requestSubmit(); });

  function openLetter(work = null) {
    if (!job) {
      base = work;
      wish.value = work ? '' : savedWish();
      $('letter-title').textContent = work ? `改写《${work.raw.title}》` : '请 Claude 作一曲';
      $('letter-lead').textContent = work ? '说说想怎么改。没提到的地方会尽量保留，旧的那首也还在。' : '写一件事、一个画面、一句诗。写得越具体，曲子越像你的。';
      wish.placeholder = work ? '例如：开头再慢一点，高潮之后不要那么快收住。' : '例如：雨停以后，外婆把院子里的积水一瓢一瓢舀进水缸。';
      $('letter-inst').hidden = !!work;
      syncWish();
    }
    drawLetter();
    $('letter').showModal();
    if (!job) wish.focus();
  }
  $('compose-open').addEventListener('click', () => openLetter());

  function status() {
    const d = job.draft;
    if (!d?.measures.length) return `Claude 在构思，${seconds(job.since)} 秒`;
    if (d.fixing) return '回头改几个写错的小节';
    return d.writingNotes ? `${d.measures.length} 小节写完了，正在写节目单` : `写到第 ${d.measures.length} 小节`;
  }
  function drawLetter() {
    $('letter-form').hidden = !!job;
    $('letter-draft').hidden = !job;
    $('compose-open').classList.toggle('busy', !!job);
    $('compose-open').textContent = !job ? '请 Claude 作一曲' : job.draft?.measures.length ? `作曲中，${job.draft.measures.length} 小节` : '作曲中，构思……';
    if (!job) return;
    const { draft } = job;
    $('draft-title').textContent = draft?.title || (job.base ? '正在想怎么改' : '正在读你写的话');
    $('draft-status').textContent = status();
    if (!draft) return;
    const ctx = contextOf(draft);
    const sheet = $('draft-sheet');
    if (draft.measures.length > job.shown) {
      for (const m of draft.measures.slice(job.shown)) sheet.append(barView(m.notes, ctx));
      job.shown = draft.measures.length;
      sheet.scrollTop = sheet.scrollHeight;
    }
  }
  setInterval(() => job && drawLetter(), 500);

  async function compose() {
    const text = wish.value.trim();
    if (job || !text || !(await needKey())) return;
    const mine = (job = { controller: new AbortController(), draft: null, since: Date.now(), base, shown: 0 });
    const from = base;
    $('draft-sheet').replaceChildren();
    drawLetter();
    try {
      const { raw, cost } = await composePiece({
        wish: text, instrument: from ? from.raw.instrument : $('letter-form').elements.inst.value,
        base: from && { raw: from.raw, wish: from.wish }, signal: mine.controller.signal,
        onDraft(draft) { mine.draft = draft; drawLetter(); },
      });
      const work = { id: Date.now().toString(36), createdAt: Date.now(), wish: from ? `${from.wish}\n\n改写：${text}` : text, raw, cost, from: from?.id || null };
      let trouble = '';
      try {
        saveWork(work);
      } catch {
        trouble = '浏览器存不下这首了，请先在节目单里导出，刷新后它会消失';
      }
      job = null;
      wish.value = '';
      syncWish();
      drawLetter();
      const st = host.addWork(work);
      const present = () => {
        if (host.current() !== st) host.select(st); // 开始合成，合成好就自动演奏
        openProgramme(st);
        if (trouble) toast(trouble, { ms: 0 });
      };
      if ($('letter').open) { $('letter').close(); present(); } else toast(`《${raw.title}》写好了`, { action: '去听', onAction: present, ms: 0 });
    } catch (e) {
      job = null;
      drawLetter();
      if (e.needKey) openKeycard(e.message);
      else if (!e.cancelled) {
        $('letter-error').textContent = e.message;
        if (!$('letter').open) toast('曲子没写成：' + e.message, { ms: 0 });
      }
    }
  }
  $('letter-form').addEventListener('submit', (e) => { e.preventDefault(); compose(); });
  $('draft-cancel').addEventListener('click', () => job?.controller.abort());
  $('draft-away').addEventListener('click', () => $('letter').close());
  window.addEventListener('beforeunload', (e) => { if (job) e.preventDefault(); }); // 正在写时误关页面会白花钱

  // ───────── 节目单 ─────────
  let shown = null;
  function openProgramme(st) {
    const guide = guideOf(st);
    if (!guide) return;
    shown = st;
    const { work, piece, raw } = st;
    $('pg-kind').textContent = [work && `${day(work.createdAt)}的曲子`, piece.instrumentName, guide.genre, raw?.mode].filter(Boolean).join('，');
    $('pg-title').textContent = piece.title;
    $('pg-note').textContent = raw?.note || '';
    $('pg-intro').textContent = guide.intro;
    $('pg-tips').replaceChildren(...guide.tips.flatMap((t) => {
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = t.head;
      dd.textContent = t.body;
      return [dt, dd];
    }));
    $('pg-wish').hidden = !st.wish;
    $('pg-wish').open = false;
    $('pg-wish-text').textContent = st.wish || '';
    $('pg-score').hidden = !raw;
    $('pg-score').open = false;
    $('pg-sheet').replaceChildren();
    $('pg-revise').hidden = $('pg-delete').hidden = !work;
    $('pg-export').hidden = !raw;
    $('pg-redo').hidden = !guide.ai;
    $('pg-delete').textContent = '删除';
    $('pg-credit').textContent = work ? `由 ${MODEL_LABEL} 作曲，花费约 $${(work.cost || 0).toFixed(2)}。已存进「我的曲子」。`
      : guide.ai ? `赏析由 ${MODEL_LABEL} 根据谱面写成，可能有误，花费约 $${(guide.cost || 0).toFixed(2)}。` : '由 Claude 作曲并撰写赏析。你也可以写下自己的一件事，请它为你写一首。';
    $('programme').showModal();
    $('programme').scrollTop = 0;
  }
  $('pg-score').addEventListener('toggle', () => {
    if (!$('pg-score').open || $('pg-sheet').childElementCount || !shown?.raw) return;
    const ctx = contextOf(shown.raw);
    $('pg-sheet').append(...shown.raw.measures.map((m) => barView(m.notes, ctx)));
  });
  $('pg-listen').addEventListener('click', () => {
    $('programme').close();
    if (host.current() !== shown) host.select(shown);
    else if (!host.isPlaying()) host.play();
  });
  $('pg-revise').addEventListener('click', () => {
    if (job) { toast('上一首还在写，等它写完再改'); return; }
    $('programme').close();
    openLetter(shown.work);
  });
  $('pg-export').addEventListener('click', () => download(`${shown.piece.title}-${shown.piece.instrumentName}简谱.txt`, shown.piece.text, 'text/plain;charset=utf-8'));
  $('pg-redo').addEventListener('click', () => { $('programme').close(); askGuide(shown); });
  $('pg-delete').addEventListener('click', (e) => {
    if (e.target.textContent === '删除') { e.target.textContent = '再点一次，永久删除'; return; }
    removeWork(shown.work.id);
    $('programme').close();
    host.dropWork(shown);
    refresh();
  });
  $('now-title').addEventListener('click', () => host.current() && openProgramme(host.current()));

  // ───────── 赏析卡 ─────────
  let section = -1;
  let card = null; // 卡上现在是哪首
  let swap = 0;
  function guideOf(st) {
    if (st.guide === undefined) {
      try {
        st.guide = st.raw ? normalizeGuide(st.raw, st.piece) : loadGuide(st.piece);
      } catch {
        st.guide = null; // 作品自带的赏析不合用：仍可另请 Claude 写
      }
    }
    return st.guide;
  }

  function refresh() {
    card = host.current();
    section = -1;
    clearTimeout(swap);
    const box = $('guide');
    box.dataset.state = !card ? 'none' : guideOf(card) ? 'ready' : card.guideJob ? 'wait' : 'ask';
    $('guide-body').classList.remove('turning');
    if (box.dataset.state === 'ready') {
      const { sections } = card.guide;
      $('guide-steps').replaceChildren(...sections.map((s, i) => {
        const b = document.createElement('button');
        b.title = s.title;
        b.setAttribute('aria-label', `从「${s.title}」开始听`);
        b.style.flexGrow = Math.max(1, (sections[i + 1]?.t ?? Math.max(card.duration || 0, s.t + 12)) - s.t);
        b.append(document.createElement('i'));
        b.addEventListener('click', () => { host.seek(s.t); b.blur(); });
        return b;
      }));
    }
    host.layout();
  }

  /** 每帧调用：翻到正在响的那一段 */
  function tick() {
    const st = host.current();
    if (st !== card) refresh();
    if (!st || $('guide').dataset.state !== 'ready') return;
    const { sections } = st.guide;
    const t = host.time(st);
    let i = 0;
    while (i + 1 < sections.length && sections[i + 1].t <= t + 0.05) i++;
    const cells = $('guide-steps').children;
    const end = sections[i + 1]?.t ?? Math.max(st.duration || 0, sections[i].t + 1);
    cells[i].firstChild.style.width = `${Math.min(100, Math.max(0, ((t - sections[i].t) / (end - sections[i].t)) * 100))}%`;
    if (i === section) return;
    const first = section < 0;
    section = i;
    [...cells].forEach((c, k) => { if (k !== i) c.firstChild.style.width = k < i ? '100%' : '0'; });
    const write = () => {
      $('guide-title').textContent = sections[i].title;
      $('guide-text').textContent = sections[i].text;
      $('guide-body').classList.remove('turning');
    };
    clearTimeout(swap);
    if (first) write();
    else { $('guide-body').classList.add('turning'); swap = setTimeout(write, 260); }
  }

  setInterval(() => {
    const g = card?.guideJob;
    if (g) $('guide-wait').textContent = g.sections ? `写到第 ${g.sections} 段` : `Claude 正在读谱，${seconds(g.since)} 秒`;
  }, 500);

  async function askGuide(st) {
    if (!st || st.guideJob || !(await needKey())) return;
    st.guideJob = { controller: new AbortController(), sections: 0, since: Date.now() };
    const old = st.guide;
    st.guide = null;
    $('guide-wait').textContent = 'Claude 正在读谱';
    if (st === card) refresh();
    try {
      st.guide = await generateGuide({ piece: st.piece, signal: st.guideJob.controller.signal, onProgress: (n) => { st.guideJob.sections = n; } });
      saveGuide(st.piece, st.guide);
      if (st !== host.current()) toast(`《${st.piece.title}》的赏析写好了`);
    } catch (e) {
      st.guide = old;
      if (e.needKey) openKeycard(e.message);
      else if (!e.cancelled) toast(e.message, { ms: 9000 });
    }
    st.guideJob = null;
    if (st === card) refresh();
  }
  $('guide-ask').addEventListener('click', () => askGuide(card));
  $('guide-cancel').addEventListener('click', () => card?.guideJob?.controller.abort());
  $('guide-more').addEventListener('click', () => openProgramme(card));

  return { tick, refresh, openProgramme, works: listWorks };
}
