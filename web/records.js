// 我的记录：写好的曲子和赏析，都存在这个浏览器里，可以导出成文件备份。

const PREFIX = 'sizhu.';
const store = (() => {
  try {
    return globalThis.localStorage;
  } catch {
    return null; // 浏览器禁用了本地存储
  }
})();

const readJson = (key) => {
  try {
    return JSON.parse(store.getItem(key));
  } catch {
    return null;
  }
};
const itemsIn = (kind) => {
  const out = [];
  for (let i = 0; i < (store?.length ?? 0); i++) {
    const key = store.key(i);
    if (!key.startsWith(PREFIX + kind)) continue;
    const value = readJson(key);
    if (value) out.push([key.slice((PREFIX + kind).length), value]);
  }
  return out;
};
const isWork = (w) => typeof w?.id === 'string' && Array.isArray(w.raw?.measures) && w.raw.measures.length > 0;

/** 作品 { id, createdAt, wish, raw, cost, from }，新的在前 */
export const listWorks = () => itemsIn('work:').map(([, w]) => w).filter(isWork).sort((a, b) => b.createdAt - a.createdAt);

/** 保存一首；存不下时抛错，由界面提醒先导出 */
export function saveWork(work) {
  if (!store) throw new Error('浏览器禁用了本地存储');
  store.setItem(PREFIX + 'work:' + work.id, JSON.stringify(work));
  navigator.storage?.persist?.().catch(() => {}); // 请浏览器别在空间紧张时清掉
}
export const removeWork = (id) => store?.removeItem(PREFIX + 'work:' + id);

/** 赏析按曲谱内容认：谱子改了，旧赏析自然作废 */
export function guideKey(piece) {
  let h = 2166136261;
  for (let i = 0; i < piece.text.length; i++) h = Math.imul(h ^ piece.text.charCodeAt(i), 16777619);
  return `${piece.id}-${(h >>> 0).toString(36)}`;
}
export const loadGuide = (piece) => (store ? readJson(PREFIX + 'guide:' + guideKey(piece)) : null);
export function saveGuide(piece, guide) {
  try {
    store?.setItem(PREFIX + 'guide:' + guideKey(piece), JSON.stringify(guide));
  } catch { /* 存满了：这次照常显示 */ }
}

export const exportRecords = () => JSON.stringify({ app: 'sizhu', version: 1, works: listWorks(), guides: Object.fromEntries(itemsIn('guide:')) });
/** 读入备份文件，返回新增的作品 */
export function importRecords(content) {
  let data = null;
  try {
    data = JSON.parse(content);
  } catch { /* 下面统一报错 */ }
  if (data?.app !== 'sizhu' || !Array.isArray(data.works)) throw new Error('这不是从丝竹三韵导出的备份');
  const have = new Set(listWorks().map((w) => w.id));
  const added = data.works.filter((w) => isWork(w) && !have.has(w.id));
  added.forEach(saveWork);
  for (const [key, guide] of Object.entries(data.guides || {})) if (guide && !readJson(PREFIX + 'guide:' + key)) store.setItem(PREFIX + 'guide:' + key, JSON.stringify(guide));
  return added;
}

export function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name.replace(/[\\/:*?"<>|]/g, '_');
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
