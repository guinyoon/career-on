// 한국사회보장정보원_중앙부처복지서비스 (복지로) — saved response parser (P1-I).
//
// Input: one saved XML page of the list operation (endpoint .../B554287/NationalWelfareInformationsV001),
//   <wantedList><totalCount/><pageNo/><numOfRows/><resultCode/><resultMessage/>
//     <servList><servId/><servNm/><jurMnofNm/><servDtlLink/><lifeArray/><intrsThemaArray/>...</servList>...
//   </wantedList>
// `wantedList` is confirmed on the dataset page; the item field names are [미확인] until checked against
// the provider's 활용가이드 or a real response (src/intake/sources/README.md). Another shape fails closed.
//
// Rule-based extraction of flat child elements only. Any DOCTYPE/ENTITY declaration is refused, so no
// entity expansion can happen. Optional `themeWords` keeps services whose 생애주기(lifeArray) or
// 관심주제(intrsThemaArray) contains one of the words (e.g. '교육', '청년').
import { candidateRecord, dropDuplicateListings } from './candidate.mjs';
import { cleanText, MAX_TITLE_CHARS, parseResult, responseInputError, safeHttpUrl, sha256Hex } from './untrusted.mjs';

export const BOKJIRO_CENTRAL_SLUG = 'bokjiro-central';
export const BOKJIRO_CENTRAL_DATASET_URL = 'https://www.data.go.kr/data/15090532/openapi.do';

const SERVICE_ID = /^[A-Za-z0-9_-]{1,40}$/u;
const MAX_ITEMS_SCANNED = 1000;

/** Text of the first flat <name>...</name> child, or undefined. */
function child(xml, name) {
  const match = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}\\s*>`, 'u').exec(xml);
  return match ? match[1].trim().replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/u, '$1') : undefined;
}

const nonNegativeInt = value => (typeof value === 'string' && /^\s*\d{1,9}\s*$/u.test(value) ? Number(value.trim()) : null);

export function parseBokjiroCentralResponse(text, { themeWords = null } = {}) {
  if (themeWords !== null && (!Array.isArray(themeWords) || themeWords.some(w => typeof w !== 'string' || !w.trim()))) {
    throw new TypeError('themeWords must be null or an array of non-empty strings');
  }
  const inputError = responseInputError(text);
  if (inputError) return parseResult({ failure: inputError });
  if (/<!DOCTYPE|<!ENTITY/iu.test(text)) return parseResult({ failure: 'unsafe_xml' });
  const root = child(text, 'wantedList');
  if (root === undefined) return parseResult({ failure: 'unexpected_shape' });
  const code = child(root, 'resultCode');
  if (code !== undefined && !/^\s*0+\s*$/u.test(code)) return parseResult({ failure: 'provider_error' });
  const page = {
    page: nonNegativeInt(child(root, 'pageNo')),
    perPage: nonNegativeInt(child(root, 'numOfRows')),
    totalCount: nonNegativeInt(child(root, 'totalCount')),
  };
  const morePages = page.page === null || page.perPage === null || page.totalCount === null || page.page * page.perPage < page.totalCount;
  const words = themeWords?.map(w => w.trim()) ?? null;

  const rejected = [];
  const candidates = [];
  const items = [...root.matchAll(/<servList(?:\s[^>]*)?>([\s\S]*?)<\/servList\s*>/gu)].map(m => m[1]);
  if (items.length > MAX_ITEMS_SCANNED) {
    rejected.push({ index: MAX_ITEMS_SCANNED, reason: 'scan_cap_exceeded' });
    items.length = MAX_ITEMS_SCANNED;
  }
  items.forEach((item, index) => {
    if (words) {
      const themes = `${cleanText(child(item, 'lifeArray'), 200)} ${cleanText(child(item, 'intrsThemaArray'), 200)}`;
      if (!words.some(w => themes.includes(w))) return;
    }
    const serviceId = cleanText(child(item, 'servId'), 64);
    if (!SERVICE_ID.test(serviceId)) { rejected.push({ index, reason: 'invalid_service_id' }); return; }
    const name = cleanText(child(item, 'servNm'), MAX_TITLE_CHARS);
    if (!name) { rejected.push({ index, reason: 'missing_title' }); return; }
    candidates.push(candidateRecord({
      slug: BOKJIRO_CENTRAL_SLUG,
      listingKey: serviceId,
      title: name,
      sourceUrl: safeHttpUrl(child(item, 'servDtlLink')) ?? BOKJIRO_CENTRAL_DATASET_URL,
      organizerUrlHint: null,
      evidenceKey: sha256Hex(item).slice(0, 24),
    }));
  });
  return parseResult({ candidates: dropDuplicateListings(candidates, rejected), rejected, morePages, page });
}
