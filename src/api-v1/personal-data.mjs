// Personal data never crosses into the backend (docs/program/ARCHITECTURE.md
// §2: "개인정보는 제브리스에만 있다"). Jebris users appear only as an opaque
// `userRef`. This guard runs on every /v1 request body and query before any
// handler, as defence in depth on top of each contract's additionalProperties.
import {V1Error} from './errors.mjs';

export const USER_REF = /^usr_[A-Za-z0-9_-]{4,76}$/u; // contracts/v1/common.schema.json#/$defs/userRef

// Compared after lower-casing and removing '_' and '-', so `phone_number`,
// `phoneNumber` and `PHONE-NUMBER` are the same key.
const forbiddenKeys = new Set([
  'name', 'fullname', 'firstname', 'lastname', 'givenname', 'familyname', 'realname', 'displayname',
  'nickname', 'username',
  'email', 'emailaddress', 'mail',
  'phone', 'phonenumber', 'mobile', 'mobilenumber', 'tel', 'telephone',
  'memberid', 'memberno', 'membernumber', 'userid', 'loginid', 'accountid', 'studentid', 'studentnumber',
  'birth', 'birthdate', 'birthday', 'dateofbirth', 'dob', 'gender', 'age',
  'address', 'homeaddress', 'ssn', 'rrn', 'residentregistrationnumber', 'password',
  'school', 'schoolname',
  'utterance', 'rawutterance', 'transcript', 'voicetranscript', 'chatlog', 'chathistory', 'conversation',
  'schedule', 'schedules', 'personalschedule', 'personalschedules', 'timetable',
  'profile', 'personalprofile',
]);
const normalise = key => key.toLowerCase().replace(/[_-]/gu, '');

const email = /[^\s@]+@[^\s@]+\.[A-Za-z]{2,}/u;
// Korean mobile numbers written with separators anywhere in text, or a bare
// number as the whole value. Bare digit runs inside other text are not
// flagged, so hex digests and numeric ids do not trip the guard.
const phoneInText = /(?<![0-9])01[016789][-. ]\d{3,4}[-. ]\d{4}(?![0-9])|\+82[-. ]?1[016789][-. ]?\d{3,4}[-. ]?\d{4}(?![0-9])/u;
const phoneWhole = /^(?:01[016789]\d{7,8}|\+?821[016789]\d{7,8})$/u;

const maxDepth = 32;

/**
 * Reject a request body or query that carries personal fields or values.
 * `exemptPaths` lists dotted paths (arrays as `[]`) whose key is allowed by a
 * contract, e.g. `candidates[].attachments[].name` for file names.
 */
export function assertNoPersonalData(value, {exemptPaths = [], location = 'body'} = {}) {
  const exempt = new Set(exemptPaths);
  const reject = (path, reason) => {
    throw new V1Error('personal_data_forbidden', 'personal data is not accepted; identify users by userRef only', {
      details: {location, path, reason},
    });
  };
  const walk = (node, path, depth) => {
    if (depth > maxDepth) throw new V1Error('invalid_field', 'request nesting is too deep', {details: {location}});
    if (Array.isArray(node)) { node.forEach(child => walk(child, path + '[]', depth + 1)); return; }
    if (node !== null && typeof node === 'object') {
      for (const [key, child] of Object.entries(node)) {
        const childPath = path ? path + '.' + key : key;
        if (forbiddenKeys.has(normalise(key)) && !exempt.has(childPath)) reject(childPath, 'personal_field');
        if (key === 'userRef' && !(typeof child === 'string' && USER_REF.test(child))) reject(childPath, 'user_ref_not_opaque');
        walk(child, childPath, depth + 1);
      }
      return;
    }
    if (typeof node === 'string' && (email.test(node) || phoneInText.test(node) || phoneWhole.test(node.trim()))) {
      reject(path, 'personal_value');
    }
  };
  walk(value, '', 0);
}
