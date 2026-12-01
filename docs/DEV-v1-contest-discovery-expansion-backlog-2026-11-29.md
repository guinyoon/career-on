# Contest discovery expansion backlog and regression corpus

Date recorded: 2026-11-29 KST
Owner: GUINYOON / 천상천하유아독존
Status: DEFERRED — preserve this requirement and corpus; do not implement the contest-discovery expansion in the current engineering slice.

## 1. Product requirement

The future contest department must not depend only on contest aggregators such as AllForYoung, Linkareer, Wevity, Contest Korea, Allcon, Thinkgood or Dacon.

It must discover opportunities from both:
- aggregator/listing portals, used as discovery hints;
- each organizer's own original web properties, searched directly and repeatedly.

Direct-source discovery must cover, where relevant:
- central/local government, public agencies, public corporations and government-funded institutes;
- universities, colleges, school offices, research institutes and academic societies;
- companies, foundations, accelerators, startup hubs, industry associations and nonprofit organizations;
- official event, challenge, hackathon, open-innovation and developer-community sites;
- official notice boards, press releases, RSS/Atom feeds, newsletters and public social channels;
- attachments and source documents such as PDF/HWP/Office forms, FAQs, amendments and schedules.

Search terms must go beyond the literal word "공모전". Include equivalent opportunity language such as 아이디어 공모, 경진대회, 해커톤, 챌린지, 프롬프톤, AI·ICT, 공공데이터, 청소년, 고등학생, 대학생, 창업, 오픈이노베이션, 기술실증, 프로토타입, 연구발표, 정책제안, 숏폼 and 지역문제 해결.

The discovery engine should identify a candidate from any source, resolve it to the canonical organizer and original notice, and continue monitoring that original source for amendments and schedule changes. An aggregator entry alone must never be treated as final evidence.

## 2. Required workflow

1. Discover broadly from aggregators and independent official-site searches.
2. Resolve organizer identity and canonical official notice URL.
3. Capture the notice, amendments, FAQ, original forms, judging criteria, schedule and attachment inventory.
4. Extract each requirement into a field-level evidence ledger: exact value, source URL, page/section/locator, publication/update time, retrieval time, source type, and status.
5. Keep published, cross_checked, inferred, unknown, conflicting, unavailable and expired distinct. Unknown or conflicting mandatory requirements stay HOLD; never invent a value.
6. Deduplicate across aggregators and official sources without deleting source lineage. Preserve aliases and duplicate-candidate relationships.
7. Screen participant eligibility: age/grade, individual/team limits, region, affiliation, prior-award limits, fees, attendance, travel, required signatures and guardian consent where applicable.
8. Check AI-use rules, originality, copyright/IP transfer or license, privacy, public disclosure, use of external APIs/data, and any prohibited assistance.
9. Reverse-plan application, prototype, presentation, finals, interview, demonstration and attendance milestones. Store timezone and exact time; date-only values stay date-only.
10. Prepare research, proposal, prototype and submission artifacts only after the opportunity is confirmed and the user has selected it. External contact, account creation, signatures, uploads and final submission remain separate explicit approvals.
11. Revisit official sources on a schedule and when an amendment/change signal is detected. Retain old snapshots and show the delta; never silently overwrite a prior verified requirement.
12. Measure discovery coverage, source freshness, duplicate resolution, false positives, missed-opportunity samples, extraction errors and reviewer corrections.

## 3. Source and evidence policy

- Official organizer sources outrank aggregators for rules. Aggregators remain useful for discovery, not as final authority.
- Prefer a stable canonical notice page and original attachment. A homepage or generic organization page is not a substitute for the notice.
- Record failed access explicitly. Search snippets, mirrors, cached copies and third-party reposts are supporting evidence only and must be labelled as such.
- Respect robots directives, site terms, rate limits and access controls. No login bypass, CAPTCHA bypass, paywall bypass or unapproved scraping.
- Use conditional GET, ETag/Last-Modified, bounded response sizes, backoff and per-domain budgets where supported.
- Preserve the exact source version and hash for every decision. A changed attachment invalidates affected extracted fields until re-reviewed.
- No field becomes verified merely because two aggregators repeat the same text. Independence is based on distinct source provenance.
- Every factual claim in a research dossier must be traceable to a source and locator. Separate facts, interpretations, hypotheses and recommendations.
- Search results are not an exhaustive proof of absence. Report the domains, queries, source types, time window and coverage limitations actually checked.

## 4. Regression corpus — user-shared and previously investigated opportunities

These are preserved as test seeds, not as currently open or eligible opportunities. Titles/identity that were not reconstructed with confidence are deliberately left unresolved. All deadlines, eligibility rules, amounts and availability must be re-fetched from the official organizer when the module is later implemented or a user asks to act.

| Seed | Previously shared source | Reconstructed title / identity | Organizer or canonical source | Corpus note |
|---|---|---|---|---|
| IN-002 | https://www.allforyoung.com/posts/90407 | 사랑의열매 배분사업 아이디어 공모전 | 사랑의열매; official notice must be resolved again | Prior research and provisional concept retained |
| IN-003 | https://linkareer.com/activity/361051 | 2026년 대국민 재정교육 아이디어 공모전 candidate / duplicate relationship to IN-005 unresolved | 기획예산처 official announcement previously referenced: https://www.mpb.go.kr/web/main/bbs/b_0001/3125 | Prior source also https://buly.kr/2qbUIR9; application form access was previously unavailable |
| IN-004 | https://www.allforyoung.com/posts/90395 | 2026 힐링충남 관광 정책 아이디어 공모전 | 충청남도 official notice must be re-resolved | Prior source review reported 2026 notice number 2005; re-check before use |
| IN-005 | https://www.allforyoung.com/posts/89641 | 2026년 대국민 재정교육 아이디어 공모전 | https://www.mpb.go.kr/web/main/bbs/b_0001/3125 | Previously researched as "나라살림 탐정단"; preserve research dossier and evidence limitations |
| IN-006 | https://www.allforyoung.com/posts/90386 | 2026 국가시범도시 AI 아이디어·기술 공모전 | https://smartcity-ai.kr/notice and https://smartcity-ai.kr/guideline | Official-source evidence record exists; exact service selection was previously unknown/blocked |
| IN-007 | https://linkareer.com/activity/362183 | 한국체육산업개발 공공데이터 활용 경진대회 | 한국체육산업개발 official domain/source must be discovered again | Calendar seed confirms this aggregator mapping; official notice remains unverified |
| IN-008 | https://www.allforyoung.com/posts/89761 | 제2회 Nitto Open Innovation Challenge (2026) | Nitto official challenge source must be resolved again | Prior research had FIT:TRIAL, Re:Book and FlexAudit as candidate tracks; official scoring/AI/IP details were not fully confirmed |
| IN-009 | https://www.allforyoung.com/posts/90152 | 2026 서울관광 프롬프톤 | https://prompt2026.sto.or.kr/ | Prior research flagged an under-19 eligibility restriction; re-check original rules and retain the ineligibility reasoning as a test case |
| IN-010 | https://www.allforyoung.com/posts/90601 | 한국어촌어항공단(FiPA) 3S 아이디어 공모전 | https://fipa.or.kr/fipa/index.do | Prior evidence audit noted that the official HWP was not secured; preserve this as an attachment-access failure test |

Additional user-shared Linkareer seeds whose mapping to the initial intake set is not yet established:
- https://linkareer.com/activity/367085
- https://linkareer.com/activity/367086

The previously unmapped https://linkareer.com/activity/362183 is now associated with IN-007 (한국체육산업개발 공공데이터 활용 경진대회) based on the staging calendar seed; its official organizer notice remains unverified.

Additional opportunities discussed or investigated in later conversations; preserve as separate regression fixtures and resolve exact canonical sources when re-running:
- 2026 서울 야간경제 활성화 해커톤 (Dopamine Seoul 24) — Seoul/SBA; previous candidate source and date claims require official revalidation.
- 부산 블록체인 해커톤 2026 — DB증권·솔라나재단; previous candidate source and rules require official revalidation.
- 2026 국가시범도시 AI 아이디어·기술 공모전 — same opportunity as IN-006; deduplicate while retaining both discovery paths.
- Build with Qwen AutoRAG Hackathon 2026 — https://qwenhackathon.devpost.com/
- 대구 Local AI Ground — exact official URL to reconstruct.
- 한국체육산업개발 공공데이터 공모전 — exact official URL to reconstruct; cross-reference IN-007.
- 2026 포항 MICE 스타트업 해커톤 — exact official URL to reconstruct.
- 고려대학교 × HASHED AI NATIVE Hackathon — exact official URL to reconstruct.
- Cosmo Hacks 2026 — exact official URL to reconstruct; age eligibility was a key screening field.
- 2026 전남광주 청소년 기후행동 AI 활용 숏폼 공모전 — KISA-related opportunity; official notice and exact source URL to reconstruct.
- 2027 동계 청소년 IT학술대회 — official organizer page, fee and submission requirements to reconstruct.
- 2026 사회보장 데이터·AI 혁신 아이디어 경진대회 — user project "이음새"; preserve the prior submission/research history, but never assume it is still accepting entries.
- Previously discussed KEPCO/한전·한전KDN competition — exact title and official URL to reconstruct from the earlier research thread before using it.

## 5. Required regression scenarios

The future implementation must include automated fixtures/tests for:
- one official source discovered with no aggregator listing;
- one aggregator listing resolved to the official notice;
- multiple aggregators resolving to the same event;
- one event with several official organizer pages and attachments;
- official notice amendment changing deadline or eligibility;
- aggregator/official-source conflict;
- official source unavailable while indexed snippets exist;
- attachment missing or inaccessible (e.g. FiPA HWP case);
- date-only deadline versus exact time and timezone;
- under-19 or otherwise ineligible participant (e.g. Seoul Tourism Prompt-thon historical rule);
- team-size, regional, fee, attendance, guardian-consent and prior-award constraints;
- AI policy and IP/copyright requirements unknown;
- expired event retained as historical corpus but excluded from active recommendations;
- source changed bytes, stale snapshot, ETag/Last-Modified and duplicate retry;
- two sources that repeat the same copied text must not be counted as independent verification;
- unknown mandatory field blocks application readiness;
- no official-source coverage claim when search coverage is incomplete;
- no external organizer contact or submission without explicit approval.

## 6. Deferred implementation plan

Do not implement this feature in the current slice. When the contest department is explicitly strengthened:
1. Audit the existing Iseol/Career On collectors, allowlists, parsers, source snapshots and current contest workflow before changing code.
2. Map all existing source adapters and their actual limitations; do not replace working collection with a second overlapping crawler.
3. Build an organizer/source registry and source-coverage ledger.
4. Add direct official-site discovery and controlled page/attachment capture.
5. Add event identity resolution, alias/deduplication and source-lineage preservation.
6. Add structured field extraction with evidence/locator/status and change-detection.
7. Add eligibility/compliance screening and deadline/finals calendar generation.
8. Run the complete regression corpus above, including the user's earlier 9-item intake and later opportunity seeds.
9. Compare precision/recall against a manually reviewed sample and publish coverage limitations.
10. Only then connect to the live Career On workflow, keeping all submissions and external actions approval-gated.

## 7. Acceptance criteria

The future contest expansion is not complete until:
- it finds relevant official-source-only opportunities that are absent from aggregator feeds in a measured test sample;
- it can trace every accepted contest and every mandatory rule to the organizer's original source or explicitly marks the field unresolved;
- duplicate listings collapse to one event without losing source lineage;
- amendments produce a visible version delta and invalidate stale derived fields;
- eligibility and AI/IP/compliance unknowns remain HOLD;
- expired opportunities are retained for history but excluded from active recommendations;
- prior user-shared contests and research dossiers are replayed as regression cases;
- the user can see which sources and source classes were searched, when, and what could not be accessed;
- no external submission, account mutation, organizer contact or spending occurs without separate explicit approval.

This backlog is a preserved product requirement and regression seed set only. It does not mean the crawler, direct-site search, or any current contest eligibility verification is already implemented.

## 8. Iseol collection audit — 2026-12-01 KST

The local Iseol checkout at `9b2bdab` contains `src/services/contests.ts`, which collects IT contest listings from seven aggregators. `listActiveItContests` merges records using a normalized title and selects some fields by string length. The Discord feed and audience feed have separate polling entry points. Current source availability and any live deployment were outside this audit.

GUINYOON already captures public HTML and digests from 14 registered official-source entries. Its organizer query planner produces queries for review. The queries are not an executed search. Attachment links remain candidates. The existing opportunity radar produces research leads from trend reports. Neither of these paths needs a model for fetching or storing source metadata.

The proposed first integration uses Iseol's listing adapters, if permitted and still working, as an optional input for discovery. Evaluate them with saved public HTML and a read-only export before considering scheduled collection. The export should carry the original listing URL, source name, observed time, title, and organizer URL hint for each listing before title-based merging. Treat the organizer URL as an unverified hint until resolved. Keep aggregator aliases and conflicting dates through resolution. Use GUINYOON's official capture and evidence review for the canonical notice, amendments and mandatory fields.

Replay three cases before implementation approval: two aggregators and one organizer page for the same contest yield one candidate with three source records; a direct-only official notice remains discoverable without Iseol; an amended official deadline supersedes listing values and invalidates the affected review fields. Evaluate `flash-next` only on relevant source text with unresolved eligibility or policy wording. Keep HTML capture, identity matching, date comparison and source freshness checks deterministic.
