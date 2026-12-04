# Codex C — Portfolio Studio 담당 (D27)

> **이력 문서 (D28, 2026-12-04).** 현재 기준은 [CODEX.md](CODEX.md)와 [../PLAN.md](../PLAN.md)다. 아래 §8 기록은 지난 상태를 참고할 때 쓴다.


이 문서는 이전 대화를 기억하지 못해도 바로 일을 시작할 수 있게 썼다. Codex A·B와는 서로 기다리지 않고 독립적으로 일한다. 2026-12-04 PM(Claude) 작성.

## 0. 너는 누구인가

- 통합 프로그램은 제브리스(개인 비서), 구인윤(백엔드), 이설(공고 수집·Discord, 구인윤 `apps/discord`)로 이루어져 있다. 공고를 찾고 준비해서 결과물을 만드는 흐름까지 완성돼 있다.
- 너는 그 흐름의 끝을 맡는다. 바로 **Portfolio Studio**다. 실제 경험과 증빙으로 기업이나 공고마다 이력서, 포트폴리오, 자기소개서, PDF, 공개 URL을 만드는 개인 전용 웹이다.
- 전체 기획은 구인윤 저장소의 `docs/program/PORTFOLIO-STUDIO.md`에 있다. 지금은 창업자 1인용으로 만든다.

## 1. 시작할 때 읽을 것 (이 순서로)

1. 이 문서 전체
2. `GUINYOON/career-on-codex/docs/program/PORTFOLIO-STUDIO.md` (통합 기획, 결정 D27, 연결점, 순서)
3. `GUINYOON/career-on-codex/docs/program/lanes/README.md` §4 (공통 금지와 승인)
4. Studio 루트 `C:\Users\user\Documents\portfolio-studio`의 문서를 아래 순서로 읽는다.
   1. `README.md` 전체
   2. `HANDOFF-PROMPT.md`
   3. `PORTFOLIO-STUDIO-PRD-v4.md`
   4. `PORTFOLIO-STUDIO-ACCEPTANCE-v4.json`
   5. `OSS-ADOPTION-v5.md`
   6. `WRITING-STANDARD.md`
   7. `studio-app/README.md`
5. 다른 레인 기록: `career-on-codex/docs/program/lanes/A.md` §8과 `B.md` §8. 연결점(PS-I*)의 진행 상황을 본다.
6. 필요할 때: 구인윤 `docs/program/API.md`의 `/v1` 관례(오류 봉투, schemaVersion, 범위 토큰, 멱등)와 §2.2.8 활동 기록·포트폴리오

## 2. 네 범위

- **저장소:** `C:\Users\user\Documents\portfolio-studio`. 실행 코드는 `studio-app/`이다. 로컬 비공개 Git만 쓴다. 원격 저장소 생성과 push는 금지다 (D27-2).
- **소유:** Studio 저장소 전체.
- **구인윤과 제브리스 코드는 고치지 않는다.** 연결에 필요한 것은 네 기록 §8 "상대에게"에 적는다. A와 B는 세션을 시작할 때 이 기록을 읽는다.
- **브랜치:** `main`을 기준으로 하고, 작업마다 `feat/PS-<ID>-<이름>` 브랜치를 쓴다. 검증한 뒤 `main`에 squash 병합한다. 원격이 없으므로 lanes/README §2의 push 단계는 "로컬 main 병합"으로 바꿔 적용한다.
- **원본 보존:** 경험 원본(`experience-master-v2.json`, `case-drafts-v1.json`, `experience-dossiers/`, `github-*`, `source-*`)과 `upstream-research/`는 수정하거나 삭제하지 않는다. `setup-studio-app.cjs`는 다시 실행하지 않는다.

## 3. 할 일 순서

진행 중인 브랜치는 2개까지만 둔다. Studio README §8의 M0~M5와 55개 조건이 세부 기준이다.

| 순서 | 작업 | 내용 | 의존 | risk |
|---|---|---|---|---|
| 1 | **PS-M0** 보존 | ① 루트에서 `git init`. 원격은 연결하지 않는다. ② `.gitignore`로 비공개 원본, `node_modules`, `dist`, 로컬 DB와 자산 폴더를 제외한다. ③ 첫 커밋으로 코드와 문서 현재 상태를 보존한다. ④ 원본 해시 목록을 만든다. ⑤ localStorage 초안 전체 내보내기와 복원을 구현한다. ⑥ 기존 스모크 7개를 다시 실행한다. 조건 IMP-01~05 | — | — |
| 2 | **PS-M1** 서버·DB | Node 서버와 SQLite(127.0.0.1 전용), 원본과 파생 분리, Project→ExperienceEvent→Claim↔Evidence와 RoleAttribution, claim 단위 검증과 승인, 대표 사례 1개 실제 확인, 도구 API 골격(PS-I6). 응답 형식은 PS-I1 계약을 따른다. 계약이 아직 없으면 `JEBRIS-TOOLS.v1.json` 초안을 따르고 §8에 적는다 | M0 | privacy |
| 3 | **PS-M1b** 구인윤 증빙 가져오기 | PS-I2 응답을 Evidence로 바꾼다. 출처 URL, activityId, `aiAssisted`, digest를 보존한다. 처음에는 fixture로 하고, B의 API가 develop에 들어오면 로컬 구인윤에 연결한다. actorRef↔본인 매핑은 Studio 비공개 설정에만 둔다 | M1 (PS-I2는 기다리지 않음) | privacy |
| 4 | **PS-M2** 편집기 | 블록(경험, 증빙, 이미지, 도표), 추가·순서 변경·삭제, 되돌리기와 다시 하기, 키보드 조작, 자동 저장과 충돌 처리, Figma 읽기 전용 양식. Figma 토큰이 없으면 내부 테스트 양식으로 대신한다 | M1 | — |
| 5 | **PS-M3** 공고·매칭 | 구인윤 공고와 공식 원문(PS-I3)을 먼저 쓰고, 채용 공고는 수동으로 입력한다. 자격 게이트 → 요구사항 원문 추출 → 경험 매칭과 부족한 경험 순서로 처리한다. 완료된 프로젝트 이벤트(PS-I4)는 DRAFT 경험 후보로 가져온다 | M1 | — |
| 6 | **PS-M4** 검수·출력 | 자동 검수(글자 수, 블라인드, 근거와 개인 기여), PDF, 공개 URL 승인 게이트. **게시와 제출은 매번 창업자 승인**을 받는다 | M2, M3 | external-effect, privacy |
| 7 | **PS-M5** 안정화 | 반응형(390/768/1024/1440), 접근성, 성능, 백업과 복구, 보안 점검 | M4 | security |

- 오픈소스 재사용 순서는 Studio `OSS-ADOPTION-v5.md`를 따른다. 패키지 의존성을 먼저 쓰고, 그다음 출처를 표기한 코드 추출을 하고, 포크는 마지막 수단이다. 라이선스 허용 범위는 MIT, Apache-2.0, BSD다. GPL과 AGPL은 쓰지 않는다.
- AI 사용 규칙(D8): 규칙으로 처리할 수 있는 일에는 AI를 쓰지 않는다. 유료 모델 호출은 승인 대상이다.
- **막혔을 때와 끝났을 때**의 규칙은 A.md §3.6 아래와 같다. 대기 사유를 §8에 적고 다음 항목으로 넘어간다. 모든 항목이 끝나면 "레인 완료"를 적는다.

## 4. 명령

- Studio: `studio-app`에서 `npm run build`, `npm test`, `node verify-drag.mjs`를 실행한다. 둘 다 같은 포트를 쓰므로 순서대로 실행하고 병렬로 돌리지 않는다. 서버와 DB를 추가하면 그 테스트 명령을 이 절과 Studio README에 함께 적는다.
- 55개 조건은 실제 증빙이 있을 때만 PASS로 바꾼다. 결과는 `PORTFOLIO-STUDIO-ACCEPTANCE-v4.json`과 Studio README에 함께 기록한다.
- 구인윤 연결 시험은 로컬 구인윤 서버와 합성 토큰으로만 한다. 운영 principal 발급은 승인 대상이다.

## 8. 진행 기록

**기록 위치:** `C:\Users\user\Documents\portfolio-studio\docs\LANE-C-LOG.md`. Studio 저장소 안에 두고 C만 고친다. 형식은 A.md §8과 같다.

- 항목 제목: `### 날짜 · 작업 ID · Studio main 커밋`
- 항목 내용: 한 일, 검증 수치, 남은 일, "상대에게:"

이 파일(구인윤 `lanes/C.md`)은 PM이나 창업자만 고친다. A와 B는 위 로그를 읽고 연결점을 진행한다.
