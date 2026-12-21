const explainCache = new Map();
const openExplainMap = new Map();
const loadingExplainKeys = new Set();

export function getExplainKey(articleId, index) {
  return `${String(articleId)}:${index}`;
}

export function isExplainLoading(key) {
  return loadingExplainKeys.has(key);
}

export function setExplainLoading(key, loading) {
  if (loading) loadingExplainKeys.add(key);
  else loadingExplainKeys.delete(key);
}

export function getCachedExplain(key) {
  return explainCache.get(key);
}

export function setCachedExplain(key, explanation) {
  explainCache.set(key, explanation);
}

export function isExplainOpen(key) {
  return openExplainMap.get(key) === true && explainCache.has(key);
}

export function setExplainOpen(key, open) {
  openExplainMap.set(key, Boolean(open));
}

export function clearArticleExplain(articleId) {
  const prefix = `${String(articleId)}:`;
  for (const key of [...explainCache.keys()]) {
    if (key.startsWith(prefix)) explainCache.delete(key);
  }
  for (const key of [...openExplainMap.keys()]) {
    if (key.startsWith(prefix)) openExplainMap.delete(key);
  }
}

export function formatExplainForCopy(sentence, jaText, exp) {
  const vocab = Array.isArray(exp.vocab) ? exp.vocab : [];
  const grammar = Array.isArray(exp.grammar)
    ? exp.grammar
    : (exp.grammar ? [String(exp.grammar)] : []);

  return [
    `EN: ${sentence || ''}`,
    jaText ? `JA: ${jaText}` : '',
    vocab.length ? `語彙:\n${vocab.map(v => `- ${v}`).join('\n')}` : '',
    grammar.length ? `文法:\n${grammar.map(g => `- ${g}`).join('\n')}` : '',
    '質問: '
  ].filter(Boolean).join('\n');
}