// 한국장학재단_학자금지원정보(대학생) — saved response parser (P1-I).
//
// Input: one saved JSON page in the 공공데이터포털 file-data → open-API (odcloud) shape
//   { page, perPage, totalCount, currentCount, matchCount, data: [ { "운영기관명": ..., "상품명": ..., ... } ] }
// Output: candidate-contract records (contracts/v1/candidate.schema.json). Pure: text in, records out.
// Usage terms and unconfirmed points: src/intake/sources/README.md.
//
// The dataset has no per-listing page, so sourceUrl is the dataset page where the row was published and the
// row's 홈페이지 주소 (when it is a plain http(s) link) becomes organizerUrlHint. Rows carry no stable key
// (번호 is a row number that can shift between monthly updates), so listingId is derived from 운영기관명 +
// 상품명. Two rows with the same pair are reported as duplicates, not merged.
import { candidateRecord, digestId, dropDuplicateListings } from './candidate.mjs';
import { cleanText, field, MAX_TITLE_CHARS, parseResult, responseInputError, safeHttpUrl, sha256Hex } from './untrusted.mjs';

export const KOSAF_AID_SLUG = 'kosaf-aid';
export const KOSAF_AID_DATASET_URL = 'https://www.data.go.kr/data/15028252/fileData.do';

const nonNegativeInt = value => (Number.isSafeInteger(value) && value >= 0 ? value : null);

export function parseKosafAidResponse(text) {
  const inputError = responseInputError(text);
  if (inputError) return parseResult({ failure: inputError });
  let body;
  try { body = JSON.parse(text); } catch { return parseResult({ failure: 'invalid_json' }); }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return parseResult({ failure: 'unexpected_shape' });
  const rows = field(body, 'data');
  if (!Array.isArray(rows)) {
    // odcloud error bodies carry {code, msg} instead of data.
    return parseResult({ failure: field(body, 'code') !== undefined ? 'provider_error' : 'unexpected_shape' });
  }
  const pageNo = nonNegativeInt(field(body, 'page'));
  const perPage = nonNegativeInt(field(body, 'perPage'));
  const totalCount = nonNegativeInt(field(body, 'totalCount'));
  const page = { page: pageNo, perPage, totalCount };
  // Unknown paging is not proof of completeness: without all three numbers the page counts as partial.
  const morePages = pageNo === null || perPage === null || totalCount === null || pageNo * perPage < totalCount;

  const rejected = [];
  const candidates = [];
  rows.forEach((row, index) => {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) { rejected.push({ index, reason: 'row_not_object' }); return; }
    const organizer = cleanText(field(row, '운영기관명'), 80);
    const product = cleanText(field(row, '상품명'), 120);
    if (!product) { rejected.push({ index, reason: 'missing_title' }); return; }
    const title = cleanText(organizer ? `${organizer} ${product}` : product, MAX_TITLE_CHARS);
    candidates.push(candidateRecord({
      slug: KOSAF_AID_SLUG,
      listingKey: digestId(organizer, product),
      title,
      sourceUrl: KOSAF_AID_DATASET_URL,
      organizerUrlHint: safeHttpUrl(field(row, '홈페이지 주소')),
      evidenceKey: sha256Hex(JSON.stringify(row)).slice(0, 24),
    }));
  });
  return parseResult({ candidates: dropDuplicateListings(candidates, rejected), rejected, morePages, page });
}
