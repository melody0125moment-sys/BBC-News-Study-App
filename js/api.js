export const GAS_WEB_APP_URL = 'https://script.google.com/macros/s/AKfycbwuuD30m1OahaPd16OFVLeRpc_RhXBe2uqcAoNVP-VBdalFd7kPNyXDUOta6I6YEALnrQ/exec';

async function postGas(payload) {
  const res = await fetch(GAS_WEB_APP_URL, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function fetchArticles() {
  const res = await fetch(`${GAS_WEB_APP_URL}?action=list`);
  return res.json();
}

export function createArticle(payload) {
  return postGas({ action: 'create', ...payload });
}

export function explainSentence({ articleId, sentenceIndex, sentence, contextJa }) {
  return postGas({
    action: 'explain_sentence',
    article_id: articleId,
    sentence_index: sentenceIndex,
    sentence,
    context_ja: contextJa
  });
}

export function updateStudyDate(id, studiedAt) {
  return postGas({
    action: 'update_study_date',
    id,
    studied_at: studiedAt
  });
}

export function deleteArticle(id) {
  return postGas({
    action: 'delete',
    id
  });
}