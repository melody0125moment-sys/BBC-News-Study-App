import {
  clearArticleExplain,
  formatExplainForCopy,
  getCachedExplain,
  getExplainKey,
  isExplainLoading,
  isExplainOpen,
  setCachedExplain,
  setExplainLoading,
  setExplainOpen
} from './explain.js';
import { getBookmarkIndex, toggleBookmark, toggleBookmarkImmediate } from './bookmarks.js';
import { explainSentence, updateStudyDate } from './api.js';

const NOISE_LINE_PATTERNS = [
  /^sign up for our .+ newsletter\b/i,
  /^sign up here\.?$/i,
  /^outside the uk\??$/i,
  /^follow bbc\b/i,
  /^get the bbc app\b/i
];

export function isNoiseSentence(line) {
  const s = String(line || '').trim();
  if (!s) return true;
  return NOISE_LINE_PATTERNS.some(re => re.test(s));
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

export function escapeAttr(s) {
  return /^https?:\/\//i.test(s) ? escapeHtml(s) : '#';
}

export function formatDateDisplay(val) {
  if (!val) return '';
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return s;
}

export function getTodayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function copyTextWithFallback(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {}
  }

  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '-9999px';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);

  const selection = document.getSelection();
  const prevRange = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

  ta.select();
  ta.setSelectionRange(0, ta.value.length);

  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch (_) {
    ok = false;
  }

  document.body.removeChild(ta);
  if (prevRange && selection) {
    selection.removeAllRanges();
    selection.addRange(prevRange);
  }
  return ok;
}

function flashCopiedIcon(btn) {
  const icon = btn.querySelector('i');
  if (!icon) return;
  const prevClass = icon.className;
  icon.className = 'fa-solid fa-check';
  btn.classList.add('is-copied');
  clearTimeout(btn._copyTimer);
  btn._copyTimer = setTimeout(() => {
    icon.className = prevClass;
    btn.classList.remove('is-copied');
  }, 1500);
}

function renderExplainBox(cacheKey) {
  const exp = getCachedExplain(cacheKey);
  if (!exp) return '';

  const vocabItems = Array.isArray(exp.vocab) ? exp.vocab : [];
  const grammarItems = Array.isArray(exp.grammar)
    ? exp.grammar
    : (exp.grammar ? [String(exp.grammar)] : []);

  const vocabHtml = vocabItems.length
    ? `<ul class="explain-list">${vocabItems.map(v => `<li>${escapeHtml(v)}</li>`).join('')}</ul>`
    : `<div class="explain-empty">語彙メモ: なし</div>`;

  const grammarHtml = grammarItems.length
    ? `<ul class="explain-list">${grammarItems.map(g => `<li>${escapeHtml(g)}</li>`).join('')}</ul>`
    : `<div class="explain-empty">文法メモ: なし</div>`;

  return `
    <div class="explain-box">
      <div class="explain-toolbar">
        <button type="button" class="secondary copy-explain-btn" data-cache-key="${escapeHtml(cacheKey)}" title="質問用にコピー" aria-label="質問用にコピー">
          <i class="fa-regular fa-copy" aria-hidden="true"></i>
        </button>
      </div>
      <div class="explain-label">語彙</div>
      ${vocabHtml}
      <div class="explain-label">文法</div>
      ${grammarHtml}
    </div>
  `;
}

export function renderReader({
  item,
  openJaMap,
  onSelectUpdated,
  onBookmarkChange,
  onOpenDelete,
  onStatus
}) {
  const el = document.getElementById('reader');
  if (!item) { el.textContent = '記事を選択してください'; return; }

  const articleKey = String(item.id);
  if (!openJaMap.has(articleKey)) openJaMap.set(articleKey, new Set());
  const openIndices = openJaMap.get(articleKey);

  const rawEnParas = String(item.en_sentences || '').split('\n');
  const rawJaParas = String(item.ja_sentences || '').split('\n');
  const rawMaxLen = Math.max(rawEnParas.length, rawJaParas.length);

  const enParas = [];
  const jaParas = [];
  for (let i = 0; i < rawMaxLen; i++) {
    const enLine = (rawEnParas[i] || '').trim();
    const jaLine = (rawJaParas[i] || '').trim();
    if (!enLine && !jaLine) continue;
    if (isNoiseSentence(enLine)) continue;
    enParas.push(enLine);
    jaParas.push(jaLine);
  }

  const maxLen = Math.max(enParas.length, jaParas.length);
  const allOpen = maxLen > 0 && openIndices.size >= maxLen;
  const bookmarkedIdx = getBookmarkIndex(articleKey);

  let blocksHtml = '';
  for (let i = 0; i < maxLen; i++) {
    const isOpen = openIndices.has(i);
    const jaText = jaParas[i] || '';
    const cacheKey = getExplainKey(articleKey, i);
    const isLoading = isExplainLoading(cacheKey);
    const isExplainShown = isExplainOpen(cacheKey);
    const isBookmarked = bookmarkedIdx === i;

    let explainBtnLabel = '解説を見る';
    if (isLoading) explainBtnLabel = '解説を生成中...';
    else if (isExplainShown) explainBtnLabel = '解説を隠す';

    blocksHtml += `
      <div class="block ${isOpen ? 'is-open' : ''} ${isBookmarked ? 'is-bookmarked' : ''}" data-block-index="${i}">
        <div class="block-head" role="button" tabindex="0" aria-expanded="${isOpen}">
          <div class="en-row">
            <button type="button" class="bookmark-btn ${isBookmarked ? 'is-bookmarked' : ''}" data-block-index="${i}" title="${isBookmarked ? 'ブックマークを解除' : 'ブックマークを付ける'}" aria-label="ブックマーク">
              <i class="${isBookmarked ? 'fa-solid' : 'fa-regular'} fa-bookmark" aria-hidden="true"></i>
            </button>
            <span class="en">${escapeHtml(enParas[i] || '')}</span>
            <button type="button" class="copy-line-btn" data-block-index="${i}" title="質問用にコピー" aria-label="質問用にコピー">
              <i class="fa-regular fa-copy" aria-hidden="true"></i>
            </button>
          </div>
          <span class="toggle-indicator" aria-hidden="true">${isOpen ? '−' : '+'}</span>
        </div>
        ${isOpen ? `
          <div class="ja">${escapeHtml(jaText || '和訳なし')}</div>
          <div class="explain-area">
            <button type="button" class="secondary explain-btn" data-block-index="${i}" ${isLoading ? 'disabled' : ''}>
              ${explainBtnLabel}
            </button>
            ${isExplainShown ? renderExplainBox(cacheKey) : ''}
          </div>
        ` : ''}
      </div>
    `;
  }

  const pubStr = formatDateDisplay(item.published_at) || '未設定';
  // 既存データに複数日や日付文字列が混ざっていても先頭の日付を取り出して表示・判定する
  const rawStudiedFirst = String(item.studied_at || '').split(',')[0].trim();
  const studiedDisplay = formatDateDisplay(rawStudiedFirst);
  const hasStudiedDate = Boolean(studiedDisplay);
  const studiedStr = studiedDisplay || '未記録';
  // すでに学習日が入っていれば「変更する」、未記録なら「記録する」に切り替える
  const studyBtnLabel = hasStudiedDate ? '変更する' : '記録する';
  const inputDateValue = /^\d{4}-\d{2}-\d{2}$/.test(studiedDisplay) ? studiedDisplay : getTodayISO();

  el.innerHTML = `
    <div class="reader-toolbar">
      ${bookmarkedIdx !== null ? `<button class="secondary" id="jumpBookmarkBtn" type="button">ブックマークへ (${bookmarkedIdx + 1}文目)</button>` : ''}
      <button class="secondary" id="toggleAllJaBtn" type="button">
        ${allOpen ? '日本語訳: 全非表示' : '日本語訳: 全表示'}
      </button>
      <button class="danger-btn" id="openDeleteBtn" type="button">削除</button>
    </div>

    <h2 class="article-title">${escapeHtml(item.title || '')}</h2>
    ${item.title_ja ? `<div class="article-title-ja">${escapeHtml(item.title_ja)}</div>` : ''}

    <div class="links">
      <span>公開日: <strong>${escapeHtml(pubStr)}</strong></span>
      ${item.en_url ? `<a href="${escapeAttr(item.en_url)}" target="_blank" rel="noopener">EN記事を開く</a>` : ''}
    </div>

    <div class="study-tracker">
      <span class="study-label">学習した日: <strong>${escapeHtml(studiedStr)}</strong></span>
      <div class="study-controls">
        <input type="date" id="studyDateInput" value="${inputDateValue}" />
        <button type="button" class="secondary" id="recordStudyBtn">${studyBtnLabel}</button>
      </div>
    </div>

    <div class="meta">${escapeHtml(item.note || '')}</div>
    ${blocksHtml || '<div>本文データなし（statusを確認してください）</div>'}
  `;

  const rerender = () => renderReader({
    item,
    openJaMap,
    onSelectUpdated,
    onBookmarkChange,
    onOpenDelete,
    onStatus
  });

  el.querySelectorAll('.block-head').forEach(head => {
    const toggleBlock = () => {
      const idx = Number(head.closest('.block').dataset.blockIndex);
      if (openIndices.has(idx)) openIndices.delete(idx);
      else openIndices.add(idx);
      rerender();
    };

    head.addEventListener('click', (e) => {
      if (e.target.closest('.copy-line-btn') || e.target.closest('.bookmark-btn')) return;
      toggleBlock();
    });
    head.addEventListener('keydown', (e) => {
      if (e.target.closest('.copy-line-btn') || e.target.closest('.bookmark-btn')) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleBlock();
      }
    });
  });

  el.querySelectorAll('.bookmark-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.blockIndex);
      // 通信完了を待たずに即座に画面へ反映し、サーバー同期後に最新化
      toggleBookmarkImmediate(articleKey, idx, enParas[idx] || '', () => {
        onBookmarkChange?.();
        const currentReader = document.getElementById('reader');
        if (currentReader && currentReader.contains(btn)) {
          rerender();
        }
      });
      onBookmarkChange?.();
      rerender();
    });
  });

  const jumpBtn = document.getElementById('jumpBookmarkBtn');
  if (jumpBtn) {
    jumpBtn.addEventListener('click', () => {
      const targetIdx = getBookmarkIndex(articleKey);
      if (targetIdx === null) return;
      // ブックマークへ移動した先では、日本語訳を閉じた状態にする
      openIndices.delete(targetIdx);
      rerender();
      const targetBlock = el.querySelector(`.block[data-block-index="${targetIdx}"]`);
      if (targetBlock) targetBlock.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  el.querySelectorAll('.copy-line-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.blockIndex);
      const exp = getCachedExplain(getExplainKey(articleKey, idx));
      const text = exp
        ? formatExplainForCopy(enParas[idx] || '', jaParas[idx] || '', exp)
        : [`EN: ${enParas[idx] || ''}`, jaParas[idx] ? `JA: ${jaParas[idx]}` : '', '質問: '].filter(Boolean).join('\n');
      const ok = await copyTextWithFallback(text);
      if (ok) flashCopiedIcon(btn);
      onStatus?.(ok ? 'コピーしました' : 'コピーに失敗しました');
    });
  });

  el.querySelectorAll('.explain-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.blockIndex);
      const cacheKey = getExplainKey(articleKey, idx);
      if (isExplainLoading(cacheKey)) return;
      if (isExplainOpen(cacheKey)) {
        setExplainOpen(cacheKey, false);
        rerender();
        return;
      }
      if (getCachedExplain(cacheKey)) {
        setExplainOpen(cacheKey, true);
        rerender();
        return;
      }

      setExplainLoading(cacheKey, true);
      rerender();
      try {
        const data = await explainSentence({
          articleId: item.id,
          sentenceIndex: idx,
          sentence: enParas[idx] || '',
          contextJa: jaParas[idx] || ''
        });
        if (!data.ok) throw new Error(data.error || '解説失敗');
        setCachedExplain(cacheKey, data.explanation || { vocab: [], grammar: [] });
        setExplainOpen(cacheKey, true);
      } catch (err) {
        setCachedExplain(cacheKey, { vocab: [], grammar: ['エラー: ' + err.message] });
        setExplainOpen(cacheKey, true);
      } finally {
        setExplainLoading(cacheKey, false);
        rerender();
      }
    });
  });

  el.querySelectorAll('.copy-explain-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const cacheKey = btn.dataset.cacheKey;
      const idx = Number(cacheKey.split(':')[1]);
      const exp = getCachedExplain(cacheKey);
      if (!exp) return;
      const ok = await copyTextWithFallback(formatExplainForCopy(enParas[idx] || '', jaParas[idx] || '', exp));
      if (ok) flashCopiedIcon(btn);
    });
  });

  document.getElementById('toggleAllJaBtn').addEventListener('click', () => {
    openIndices.clear();
    if (!allOpen) for (let i = 0; i < maxLen; i++) openIndices.add(i);
    rerender();
  });

  document.getElementById('openDeleteBtn').addEventListener('click', () => onOpenDelete(item));

  document.getElementById('recordStudyBtn').addEventListener('click', async () => {
    const dateVal = document.getElementById('studyDateInput').value;
    if (!dateVal) return;
    const btn = document.getElementById('recordStudyBtn');
    btn.disabled = true;
    try {
      const data = await updateStudyDate(item.id, dateVal);
      if (!data.ok) throw new Error(data.error || '更新失敗');
      item.studied_at = data.studied_at;
      onSelectUpdated?.();
      // 更新後の学習日と「変更する」ボタン表示をすぐ反映する
      rerender();
    } catch (_) {
      btn.disabled = false;
    }
  });
}

export { clearArticleExplain };