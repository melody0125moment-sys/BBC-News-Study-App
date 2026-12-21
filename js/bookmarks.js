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

/**
 * スプレッドシート（GAS）から全端末共有のブックマーク一覧を取得して同期する。
 * app.js の初期ロード時に await syncBookmarksFromServer() を呼ぶと最新状態が反映される。
 */
export async function syncBookmarksFromServer() {
  if (!hasValidApiUrl()) return getAllBookmarks();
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
 * ブックマークを追加/解除し、GASシートへ同期する。
 * 画面の即応性を保つため先にローカルを更新し、完了後にサーバー結果で再同期する。
 */
export async function toggleBookmark(articleId, sentenceIndex, sentenceText = '') {
  const key = String(articleId);
  const idx = Number(sentenceIndex);
  const prevIdx = bookmarksMap.get(key);

  if (prevIdx === idx) {
    bookmarksMap.delete(key);
  } else {
    bookmarksMap.set(key, idx);
  }
  saveBookmarks(bookmarksMap);

  try {
    const data = await postBookmarkAction({
      action: 'toggle_bookmark',
      article_id: key,
      sentence_index: idx,
      sentence: String(sentenceText || '')
    });
    if (Array.isArray(data?.bookmarks)) {
      applyServerBookmarks(data.bookmarks);
    }
    return data;
  } catch (err) {
    console.warn('toggleBookmark sync failed:', err);
    return null;
  }
}

export async function removeBookmark(articleId) {
  const key = String(articleId);
  const currentIdx = bookmarksMap.get(key);
  bookmarksMap.delete(key);
  saveBookmarks(bookmarksMap);

  if (currentIdx === undefined) return null;

  try {
    const data = await postBookmarkAction({
      action: 'toggle_bookmark',
      article_id: key,
      sentence_index: currentIdx
    });
    if (Array.isArray(data?.bookmarks)) {
      applyServerBookmarks(data.bookmarks);
    }
    return data;
  } catch (err) {
    console.warn('removeBookmark sync failed:', err);
    return null;
  }
}