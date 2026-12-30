import { GAS_WEB_APP_URL } from './api.js';

const BOOKMARK_STORAGE_KEY = 'bbc_study_bookmarks_v1';

function hasValidApiUrl() {
  return Boolean(GAS_WEB_APP_URL && !String(GAS_WEB_APP_URL).startsWith('YOUR_'));
}

function loadBookmarks() {
  try {
    const raw = localStorage.getItem(BOOKMARK_STORAGE_KEY);
    const obj = raw ? JSON.parse(raw) : {};
    const map = new Map();
    for (const [k, v] of Object.entries(obj || {})) {
      const idx = Number(v);
      if (Number.isInteger(idx) && idx >= 0) {
        map.set(String(k), idx);
      }
    }
    return map;
  } catch (_) {
    return new Map();
  }
}

function saveBookmarks(map) {
  try {
    localStorage.setItem(
      BOOKMARK_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(map.entries()))
    );
  } catch (_) {}
}

function applyServerBookmarks(serverBookmarks) {
  bookmarksMap.clear();
  if (Array.isArray(serverBookmarks)) {
    for (const row of serverBookmarks) {
      const articleId = String(row?.article_id ?? '').trim();
      const idx = Number(row?.sentence_index);
      if (articleId && Number.isInteger(idx) && idx >= 0) {
        // 既存仕様（記事IDごとに最新/先頭の行番号を保持）に合わせて格納
        bookmarksMap.set(articleId, idx);
      }
    }
  }
  saveBookmarks(bookmarksMap);
}

async function postBookmarkAction(payload) {
  if (!hasValidApiUrl()) return null;
  const res = await fetch(GAS_WEB_APP_URL, {
    method: 'POST',
    // GAS WebアプリのCORS制限を避けるため text/plain でJSON文字列を送信
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  });
  if (!res.ok) {
    throw new Error(`Bookmark POST failed: HTTP ${res.status}`);
  }
  const data = await res.json();
  if (!data || data.ok === false) {
    throw new Error(data?.error || 'Bookmark API error');
  }
  return data;
}

const bookmarksMap = loadBookmarks();

// 同期を直列化し、連打しても順番が入れ替わらないようにする
let syncChain = Promise.resolve();
let latestSyncSequence = 0;
function enqueueBookmarkSync(payload, onSynced) {
  const sequence = ++latestSyncSequence;
  syncChain = syncChain.then(async () => {
    try {
      const data = await postBookmarkAction(payload);
      // 後から別のブックマーク操作があった場合、この応答は古い状態なので
      // 画面へ反映しない。反映すると、1か所目が遅れて色づいて見える。
      if (sequence === latestSyncSequence && Array.isArray(data?.bookmarks)) {
        applyServerBookmarks(data.bookmarks);
        onSynced?.(data);
      }
      return data;
    } catch (err) {
      console.warn('bookmark sync failed:', err);
      return null;
    }
  });
  return syncChain;
}

export async function syncBookmarksFromServer() {
  if (!hasValidApiUrl()) return getAllBookmarks();
  // 送信中のブックマーク変更が終わってから取得し、古い状態で上書きしない
  await syncChain;
  try {
    const url = `${GAS_WEB_APP_URL}${GAS_WEB_APP_URL.includes('?') ? '&' : '?'}action=bookmarks`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`Bookmark GET failed: HTTP ${res.status}`);
    }
    const data = await res.json();
    if (data && data.ok !== false && Array.isArray(data.bookmarks)) {
      applyServerBookmarks(data.bookmarks);
    }
  } catch (err) {
    console.warn('syncBookmarksFromServer fallback to localStorage:', err);
  }
  return getAllBookmarks();
}

export function getBookmarkIndex(articleId) {
  const v = bookmarksMap.get(String(articleId));
  return Number.isInteger(v) && v >= 0 ? v : null;
}

export function getAllBookmarks() {
  const list = [];
  for (const [articleId, v] of bookmarksMap.entries()) {
    if (Number.isInteger(v) && v >= 0) {
      list.push({ articleId: String(articleId), sentenceIndex: v });
    }
  }
  return list;
}

/**
 * ローカル状態を即時トグルし、GASへの同期Promiseを返す。
 * 画面反映を待たせず、通信完了後に onSynced で再描画できる。
 */
export function toggleBookmarkImmediate(articleId, sentenceIndex, sentenceText = '', onSynced) {
  const key = String(articleId);
  const idx = Number(sentenceIndex);
  const prevIdx = bookmarksMap.get(key);
  const nextBookmarked = prevIdx !== idx;

  if (prevIdx === idx) {
    bookmarksMap.delete(key);
  } else {
    bookmarksMap.set(key, idx);
  }
  saveBookmarks(bookmarksMap);

  // 「反転」ではなく希望する最終状態を送る。通信が遅れても結果がぶれない
  const syncPromise = enqueueBookmarkSync({
    action: 'set_bookmark',
    article_id: key,
    sentence_index: idx,
    sentence: String(sentenceText || ''),
    bookmarked: nextBookmarked
  }, onSynced);

  return { bookmarked: nextBookmarked, syncPromise };
}

export async function toggleBookmark(articleId, sentenceIndex, sentenceText = '') {
  const { syncPromise } = toggleBookmarkImmediate(articleId, sentenceIndex, sentenceText);
  return syncPromise;
}

export async function removeBookmark(articleId) {
  const key = String(articleId);
  const currentIdx = bookmarksMap.get(key);
  bookmarksMap.delete(key);
  saveBookmarks(bookmarksMap);

  if (currentIdx === undefined) return null;

  return enqueueBookmarkSync({
    action: 'set_bookmark',
    article_id: key,
    sentence_index: currentIdx,
    bookmarked: false
  });
}