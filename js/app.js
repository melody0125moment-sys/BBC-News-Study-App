import { createArticle, deleteArticle, fetchArticles, GAS_WEB_APP_URL } from './api.js';
import { getAllBookmarks, getBookmarkIndex, removeBookmark, syncBookmarksFromServer } from './bookmarks.js';
import { clearArticleExplain } from './explain.js';
import { escapeHtml, formatDateDisplay, renderReader } from './render.js';

let articles = [];
const openJaMap = new Map();
let currentKey = null;
let pendingSelectArticleId = null;
let currentView = 'list';
let selectedYear = 'all';
let selectedMonth = 'all';
let showUnsetOnly = false;
let searchQuery = '';
let importingFromBookmarklet = false;
let isSubmitting = false;
let pendingDeleteItem = null;

function setStatus() {
  const el = document.getElementById('statusBar');
  if (el) el.textContent = '';
}

function sortArticlesNewestFirst(list) {
  return [...list].sort((a, b) => {
    const timeA = Date.parse(a.created_at || '') || 0;
    const timeB = Date.parse(b.created_at || '') || 0;
    if (timeA !== timeB) return timeB - timeA;
    return Number(b.id || 0) - Number(a.id || 0);
  });
}

function getFilteredArticles() {
  if (!searchQuery) return articles;
  return articles.filter(a => {
    const hay = [a.title, a.title_ja, a.en_sentences, a.ja_sentences, a.published_at, a.studied_at]
      .map(v => String(v || '').toLowerCase())
      .join(' ');
    return hay.includes(searchQuery);
  });
}

function getCalendarEntries(filtered, isStudy) {
  const entries = [];
  for (const a of filtered) {
    const rawDates = isStudy
      ? String(a.studied_at || '').split(',').map(s => formatDateDisplay(s)).filter(Boolean)
      : [formatDateDisplay(a.published_at)].filter(Boolean);
    for (const d of (rawDates.length ? rawDates : ['未設定'])) {
      entries.push({ dateKey: d, article: a });
    }
  }
  return entries;
}

function formatArticleMeta(a) {
  const pub = formatDateDisplay(a.published_at);
  const studied = a.studied_at
    ? String(a.studied_at).split(',').map(s => formatDateDisplay(s)).filter(Boolean).join(', ')
    : '';
  return [pub ? `公開: ${pub}` : '', studied ? `学習: ${studied}` : ''].filter(Boolean).join(' / ');
}

function renderSidebarBookmarkIcon(articleId) {
  const idx = getBookmarkIndex(articleId);
  if (idx === null) return '';
  return `<i class="fa-solid fa-bookmark sidebar-bookmark-icon" title="${idx + 1}文目にブックマーク" aria-hidden="true"></i>`;
}

function scrollToBookmarkedBlock(sentenceIndex) {
  requestAnimationFrame(() => {
    const target = document.querySelector(`.block[data-block-index="${sentenceIndex}"]`);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });
}

function bindItemClicks(container) {
  container.querySelectorAll('[data-key]').forEach(node => {
    node.addEventListener('click', () => {
      currentKey = node.dataset.key;
      renderSidebar();
      renderCurrentReader();
    });
  });
}

function renderSidebar() {
  const listEl = document.getElementById('articleList');
  const calEl = document.getElementById('calendarList');
  const filtered = getFilteredArticles();

  if (currentView === 'bookmarks') {
    listEl.classList.remove('hidden');
    calEl.classList.add('hidden');
    const articleMap = new Map();
    for (const a of filtered) {
      if (!articleMap.has(String(a.id))) articleMap.set(String(a.id), a);
    }
    const bookmarkedEntries = getAllBookmarks()
      .map(entry => ({ ...entry, article: articleMap.get(entry.articleId) }))
      .filter(entry => entry.article);

    listEl.innerHTML = bookmarkedEntries.map(({ article: a, sentenceIndex }) => {
      const subMeta = formatArticleMeta(a);
      const displayTitle = a.title_ja || a.title || '(no title)';
      const metaText = [`${sentenceIndex + 1}文目`, subMeta].filter(Boolean).join(' / ');
      return `
        <div class="item ${a._key === currentKey ? 'active' : ''}" data-id="${a.id}" data-key="${a._key}" data-bm-index="${sentenceIndex}">
          <div class="item-title">${renderSidebarBookmarkIcon(a.id)}${escapeHtml(displayTitle)}</div>
          <small>${escapeHtml(metaText)}</small>
        </div>
      `;
    }).join('') || '<div class="empty-msg">ブックマークはありません</div>';

    listEl.querySelectorAll('[data-key]').forEach(node => {
      node.addEventListener('click', () => {
        currentKey = node.dataset.key;
        const sentenceIndex = Number(node.dataset.bmIndex);
        // ブックマーク一覧から移動した先では、日本語訳を閉じた状態にする
        if (Number.isInteger(sentenceIndex) && sentenceIndex >= 0) {
          openJaMap.get(String(node.dataset.id))?.delete(sentenceIndex);
        }
        renderSidebar();
        renderCurrentReader();
        if (Number.isInteger(sentenceIndex) && sentenceIndex >= 0) {
          scrollToBookmarkedBlock(sentenceIndex);
        }
      });
    });
    return;
  }

  if (currentView === 'list') {
    listEl.classList.remove('hidden');
    calEl.classList.add('hidden');
    listEl.innerHTML = filtered.map(a => {
      const subMeta = formatArticleMeta(a);
      const displayTitle = a.title_ja || a.title || '(no title)';
      return `
        <div class="item ${a._key === currentKey ? 'active' : ''}" data-id="${a.id}" data-key="${a._key}">
          <div class="item-title">${renderSidebarBookmarkIcon(a.id)}${escapeHtml(displayTitle)}</div>
          <small>${escapeHtml(subMeta || a.status || '')}</small>
        </div>
      `;
    }).join('') || '<div class="empty-msg">該当する記事がありません</div>';
    bindItemClicks(listEl);
    return;
  }

  listEl.classList.add('hidden');
  calEl.classList.remove('hidden');

  const allEntries = getCalendarEntries(filtered, currentView === 'study-cal');
  const yearSet = new Set();
  const monthSet = new Set();
  let unsetCount = 0;

  for (const e of allEntries) {
    if (e.dateKey === '未設定') unsetCount++;
    else if (/^\d{4}-\d{2}-\d{2}$/.test(e.dateKey)) {
      yearSet.add(e.dateKey.slice(0, 4));
      if (selectedYear === 'all' || selectedYear === e.dateKey.slice(0, 4)) monthSet.add(e.dateKey.slice(5, 7));
    }
  }

  const years = [...yearSet].sort((a, b) => a.localeCompare(b));
  const months = [...monthSet].sort((a, b) => a.localeCompare(b));
  if (selectedYear !== 'all' && !years.includes(selectedYear)) selectedYear = 'all';
  if (selectedMonth !== 'all' && !months.includes(selectedMonth)) selectedMonth = 'all';

  const filteredEntries = showUnsetOnly
    ? allEntries.filter(e => e.dateKey === '未設定')
    : allEntries.filter(e => {
        if (e.dateKey === '未設定') return false;
        const y = e.dateKey.slice(0, 4);
        const m = e.dateKey.slice(5, 7);
        return (selectedYear === 'all' || y === selectedYear) && (selectedMonth === 'all' || m === selectedMonth);
      });

  const grouped = new Map();
  for (const e of filteredEntries) {
    if (!grouped.has(e.dateKey)) grouped.set(e.dateKey, []);
    grouped.get(e.dateKey).push(e.article);
  }
  const sortedDates = [...grouped.keys()].sort((a, b) => a.localeCompare(b));

  const yearOptions = ['<option value="all">すべて</option>', ...years.map(y => `<option value="${y}">${y}</option>`)].join('');
  const monthOptions = ['<option value="all">すべて</option>', ...months.map(m => `<option value="${m}">${Number(m)}</option>`)].join('');

  const pickerHeaderHtml = `
    <div class="cal-month cal-picker-bar">
      <label class="cal-select-unit"><select id="calYearSelect" aria-label="年を選択">${yearOptions}</select><span>年</span></label>
      <label class="cal-select-unit"><select id="calMonthSelect" aria-label="月を選択">${monthOptions}</select><span>月</span></label>
      <button type="button" class="cal-unset-btn ${showUnsetOnly ? 'active' : ''}" id="calUnsetBtn">未設定${unsetCount ? ` (${unsetCount})` : ''}</button>
    </div>
  `;

  let currentSubHeader = '';
  const rowsHtml = sortedDates.map(dateKey => {
    const isValidDate = /^\d{4}-\d{2}-\d{2}$/.test(dateKey);
    const ym = isValidDate ? dateKey.slice(0, 7) : '';
    const dayLabel = isValidDate ? String(Number(dateKey.slice(8, 10))) : dateKey;
    const showSubHeader = !showUnsetOnly && (selectedYear === 'all' || selectedMonth === 'all') && ym && ym !== currentSubHeader;
    if (ym) currentSubHeader = ym;
    const itemsHtml = grouped.get(dateKey).map(a => {
      const displayTitle = a.title_ja || a.title || '(no title)';
      const subMeta = formatArticleMeta(a);
      return `
        <div class="cal-article ${a._key === currentKey ? 'active' : ''}" data-id="${a.id}" data-key="${a._key}">
          <div class="item-title">${renderSidebarBookmarkIcon(a.id)}${escapeHtml(displayTitle)}</div>
          ${subMeta ? `<small>${escapeHtml(subMeta)}</small>` : ''}
        </div>
      `;
    }).join('');
    return `
      ${showSubHeader ? `<div class="cal-submonth">${dateKey.slice(0, 4)}年${Number(dateKey.slice(5, 7))}月</div>` : ''}
      <div class="cal-row"><div class="cal-day">${escapeHtml(dayLabel)}</div><div class="cal-items">${itemsHtml}</div></div>
    `;
  }).join('');

  calEl.innerHTML = pickerHeaderHtml + (rowsHtml || '<div class="empty-msg">該当する記事がありません</div>');

  const yearSel = document.getElementById('calYearSelect');
  const monthSel = document.getElementById('calMonthSelect');
  const unsetBtn = document.getElementById('calUnsetBtn');
  yearSel.value = selectedYear;
  monthSel.value = selectedMonth;
  yearSel.addEventListener('change', (e) => { selectedYear = e.target.value; showUnsetOnly = false; renderSidebar(); });
  monthSel.addEventListener('change', (e) => { selectedMonth = e.target.value; showUnsetOnly = false; renderSidebar(); });
  unsetBtn.addEventListener('click', () => { showUnsetOnly = !showUnsetOnly; renderSidebar(); });
  bindItemClicks(calEl);
}

function openDeleteModal(item) {
  pendingDeleteItem = item;
  document.getElementById('deleteModalTarget').textContent = `「${item.title_ja || item.title || '(no title)'}」を削除します。`;
  document.getElementById('confirmDeleteBtn').disabled = false;
  document.getElementById('deleteModal').classList.remove('hidden');
}

function closeDeleteModal() {
  pendingDeleteItem = null;
  document.getElementById('deleteModal').classList.add('hidden');
}

function renderCurrentReader() {
  const item = articles.find(a => a._key === currentKey);
  renderReader({
    item,
    openJaMap,
    onSelectUpdated: () => renderSidebar(),
    onBookmarkChange: () => {
      renderSidebar();
      renderCurrentReader();
    },
    onOpenDelete: openDeleteModal,
    onStatus: setStatus
  });
}

async function loadList() {
  if (!GAS_WEB_APP_URL || GAS_WEB_APP_URL.startsWith('YOUR_')) return;
  const [data] = await Promise.all([
    fetchArticles(),
    syncBookmarksFromServer()
  ]);
  // 過去に重複した記事IDがあっても、クリックした記事そのものを開けるよう
  // 一覧内だけの一意キーを付ける（ID自体の修復はGAS側で行う）
  const occurrenceById = new Map();
  const withKeys = (data.items || []).map(a => {
    const idKey = String(a.id);
    const occurrence = occurrenceById.get(idKey) || 0;
    occurrenceById.set(idKey, occurrence + 1);
    return { ...a, _key: `${idKey}#${occurrence}` };
  });
  articles = sortArticlesNewestFirst(withKeys);
  if (pendingSelectArticleId !== null) {
    const selected = articles.find(a => String(a.id) === String(pendingSelectArticleId));
    if (selected) currentKey = selected._key;
    pendingSelectArticleId = null;
  }
  if (articles.length && !articles.some(a => a._key === currentKey)) {
    currentKey = articles[0]._key;
  }
  renderSidebar();
  renderCurrentReader();
}

async function tryImportFromClipboard() {
  const params = new URLSearchParams(location.search);
  if (params.get('import') !== '1' || importingFromBookmarklet) return;
  importingFromBookmarklet = true;
  try {
    const parsed = JSON.parse(await navigator.clipboard.readText());
    if (!parsed || !parsed.__bbc_study) {
      importingFromBookmarklet = false;
      return;
    }
    history.replaceState(null, '', location.pathname);
    const urlEl = document.getElementById('enUrlInput');
    if (urlEl) urlEl.value = parsed.en_url || '';
    const titleEl = document.getElementById('titleInput');
    if (titleEl) titleEl.value = parsed.title || '';
    const pubEl = document.getElementById('publishedAtInput');
    if (pubEl) pubEl.value = parsed.published_at || '';
    const textEl = document.getElementById('enTextInput');
    if (textEl) textEl.value = parsed.en_text || '';
    document.getElementById('ingestForm').requestSubmit();
  } catch (_) {
    importingFromBookmarklet = false;
    document.getElementById('fallbackBox').open = true;
  }
}

document.getElementById('ingestForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (isSubmitting) return;

  const enUrlInput = document.getElementById('enUrlInput');
  const submitBtn = document.getElementById('ingestSubmitBtn');
  const enUrl = (enUrlInput?.value || '').trim();
  if (!enUrl) return;

  isSubmitting = true;
  if (submitBtn) submitBtn.disabled = true;

  try {
    const data = await createArticle({
      title: (document.getElementById('titleInput')?.value || '').trim(),
      en_url: enUrl,
      published_at: (document.getElementById('publishedAtInput')?.value || '').trim(),
      en_text: (document.getElementById('enTextInput')?.value || '').trim()
    });
    if (!data || !data.ok) {
      console.warn('URL登録に失敗:', data && data.error);
      return;
    }
    pendingSelectArticleId = data.id;
    if (enUrlInput) enUrlInput.value = '';
    await loadList();
  } catch (err) {
    console.warn('URL登録エラー:', err);
  } finally {
    isSubmitting = false;
    if (submitBtn) submitBtn.disabled = false;
  }
});

document.getElementById('searchInput').addEventListener('input', (e) => {
  searchQuery = e.target.value.trim().toLowerCase();
  renderSidebar();
});

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', async () => {
    currentView = btn.dataset.view;
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
    selectedYear = 'all';
    selectedMonth = 'all';
    showUnsetOnly = false;
    if (currentView === 'bookmarks') {
      await syncBookmarksFromServer();
    }
    renderSidebar();
  });
});

const scrollTopBtn = document.getElementById('scrollTopBtn');
window.addEventListener('scroll', () => {
  scrollTopBtn.classList.toggle('hidden', window.scrollY < 240);
}, { passive: true });
scrollTopBtn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

document.getElementById('cancelDeleteBtn').addEventListener('click', closeDeleteModal);
document.getElementById('deleteModal').addEventListener('click', (e) => {
  if (e.target.id === 'deleteModal') closeDeleteModal();
});
document.getElementById('confirmDeleteBtn').addEventListener('click', async () => {
  if (!pendingDeleteItem) return;
  const target = pendingDeleteItem;
  const confirmBtn = document.getElementById('confirmDeleteBtn');
  confirmBtn.disabled = true;
  try {
    const data = await deleteArticle(target.id);
    if (!data.ok) throw new Error(data.error || '削除失敗');
    articles = articles.filter(a => a._key !== target._key);
    openJaMap.delete(String(target.id));
    await removeBookmark(target.id);
    clearArticleExplain(target.id);
    if (currentKey === target._key) currentKey = articles.length ? articles[0]._key : null;
    closeDeleteModal();
    renderSidebar();
    renderCurrentReader();
  } catch (_) {
    confirmBtn.disabled = false;
  }
});

window.addEventListener('focus', () => { tryImportFromClipboard(); });

setStatus();
loadList();
tryImportFromClipboard();