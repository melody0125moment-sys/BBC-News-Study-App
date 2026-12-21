const BOOKMARK_STORAGE_KEY = 'bbc_study_bookmarks_v1';

function loadBookmarks() {
  try {
    const raw = localStorage.getItem(BOOKMARK_STORAGE_KEY);
    const obj = raw ? JSON.parse(raw) : {};
    return new Map(Object.entries(obj || {}));
  } catch (_) {
    return new Map();
  }
}

function saveBookmarks(map) {
  try {
    localStorage.setItem(BOOKMARK_STORAGE_KEY, JSON.stringify(Object.fromEntries(map.entries())));
  } catch (_) {}
}

const bookmarksMap = loadBookmarks();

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

export function toggleBookmark(articleId, sentenceIndex) {
  const key = String(articleId);
  if (bookmarksMap.get(key) === sentenceIndex) {
    bookmarksMap.delete(key);
  } else {
    bookmarksMap.set(key, sentenceIndex);
  }
  saveBookmarks(bookmarksMap);
}

export function removeBookmark(articleId) {
  bookmarksMap.delete(String(articleId));
  saveBookmarks(bookmarksMap);
}