// 온통청년 청년정책 (한국고용정보원) — saved response parser (P1-I).
//
// Input: one saved JSON page of the 온통청년 youth-policy list API, shaped as
//   { resultCode, resultMessage, result: { pagging: { totCount, pageNum, pageSize }, youthPolicyList: [ {...} ] } }
// with policy fields plcyNo, plcyNm, sprvsnInstCdNm, lclsfNm, mclsfNm, refUrlAddr1, aplyUrlAddr.
// The field identifiers follow the provider's 2025 API as remembered by the author; the public spec pages
// read for this task did not show them, so they are [미확인] until checked against a real response
// (src/intake/sources/README.md). A response in another shape fails closed as `unexpected_shape`.
//
// Output: candidate-contract records. Pure: text in, records out. An optional category filter keeps only
// policies whose 대분류/중분류 name contains one of the given words (e.g. '교육'), so the scholarship /
// student-support slice can be taken without guessing exact category names.
import { candidateRecord, dropDuplicateListings } from './candidate.mjs';
import { cleanText, field, MAX_TITLE_CHARS, parseResult, responseInputError, safeHttpUrl, sha256Hex } from './untrusted.mjs';

export const YOUTHCENTER_POLICY_SLUG = 'youthcenter-policy';
export const YOUTHCENTER_POLICY_DATASET_URL = 'https://www.data.go.kr/data/15143273/openapi.do';

const POLICY_NO = /^[A-Za-z0-9_-]{1,64}$/u;
const nonNegativeInt = value => {
  const n = typeof value === 'string' && /^\d{1,9}$/u.test(value) ? Number(value) : value;
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
};

/**
 * @param text saved response body
 * @param options.categoryWords optional list of words; when given, a policy is kept only if its
 *   lclsfNm or mclsfNm contains one of them. Filtered-out policies are not rejections.
 */
export function parseYouthcenterPolicyResponse(text, { categoryWords = null } = {}) {
  if (categoryWords !== null && (!Array.isArray(categoryWords) || categoryWords.some(w => typeof w !== 'string' || !w.trim()))) {
    throw new TypeError('categoryWords must be null or an array of non-empty strings');
  }
  const inputError = responseInputError(text);
  if (inputError) return parseResult({ failure: inputError });
  let body;
  try { body = JSON.parse(text); } catch { return parseResult({ failure: 'invalid_json' }); }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return parseResult({ failure: 'unexpected_shape' });
  const code = field(body, 'resultCode');
  if (code !== undefined && String(code) !== '200') return parseResult({ failure: 'provider_error' });
  const result = field(body, 'result');
  const list = field(result, 'youthPolicyList');
  if (!Array.isArray(list)) return parseResult({ failure: 'unexpected_shape' });
  const paging = field(result, 'pagging');
  const page = {
    page: nonNegativeInt(field(paging, 'pageNum')),
    perPage: nonNegativeInt(field(paging, 'pageSize')),
    totalCount: nonNegativeInt(field(paging, 'totCount')),
  };
  const morePages = page.page === null || page.perPage === null || page.totalCount === null || page.page * page.perPage < page.totalCount;
  const words = categoryWords?.map(w => w.trim()) ?? null;

  const rejected = [];
  const candidates = [];
  list.forEach((policy, index) => {
    if (policy === null || typeof policy !== 'object' || Array.isArray(policy)) { rejected.push({ index, reason: 'row_not_object' }); return; }
    if (words) {
      const category = `${cleanText(field(policy, 'lclsfNm'), 80)} ${cleanText(field(policy, 'mclsfNm'), 80)}`;
      if (!words.some(w => category.includes(w))) return;
    }
    const policyNo = typeof field(policy, 'plcyNo') === 'string' ? field(policy, 'plcyNo').trim() : '';
    if (!POLICY_NO.test(policyNo)) { rejected.push({ index, reason: 'invalid_policy_id' }); return; }
    const name = cleanText(field(policy, 'plcyNm'), MAX_TITLE_CHARS);
    if (!name) { rejected.push({ index, reason: 'missing_title' }); return; }
    const reference = safeHttpUrl(field(policy, 'refUrlAddr1'));
    const apply = safeHttpUrl(field(policy, 'aplyUrlAddr'));
    candidates.push(candidateRecord({
      slug: YOUTHCENTER_POLICY_SLUG,
      listingKey: policyNo,
      title: name,
      // The policy's own reference page first; without one, the dataset page where it was listed.
      sourceUrl: reference ?? apply ?? YOUTHCENTER_POLICY_DATASET_URL,
      organizerUrlHint: reference && apply && apply !== reference ? apply : null,
      evidenceKey: sha256Hex(JSON.stringify(policy)).slice(0, 24),
    }));
  });
  return parseResult({ candidates: dropDuplicateListings(candidates, rejected), rejected, morePages, page });
}
