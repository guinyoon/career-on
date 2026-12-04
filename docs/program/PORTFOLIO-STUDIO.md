# Portfolio Studio 통합 기획 (D27, 2026-12-04)

작성: PM(Claude). 이 문서는 기획이다. 구현 상태는 각 레인의 §8 기록과 Studio 저장소의 검수 기록이 기준이다.

## 1. 한 줄 요약

**공고를 찾고 → 준비하고 → 만든 결과를 → 검증된 경력 문서로 바꾸는 데까지가 하나의 흐름이다.**

- 지금까지 만든 범위: 공고 → 준비 요청 → 기획안 → 승인 → 개발 업무 → 활동 기록. 제브리스, 구인윤, Discord가 담당한다.
- Portfolio Studio가 이 흐름의 끝을 맡는다. 실제로 한 일과 증빙을 모아 기업이나 공고마다 다른 이력서, 포트폴리오, 자기소개서, 공개 URL을 만든다.
- Studio가 가장 어려워하는 일은 "실제 본인 기여와 근거 확인"이다. 우리 활동 원장(F-1), 기여 기록(F-2), AI 사용 증빙(F-4)이 바로 그 근거를 이미 만들고 있다.

## 2. Portfolio Studio 이해 [확인: 2026-12-04 파일 열람]

- **위치:** `C:\Users\user\Documents\portfolio-studio`. 실행 코드는 `studio-app/`이며 React 19, Puck 0.24.2, Vite 7이다.
- **기준 문서:** Studio 루트의 `README.md`, `HANDOFF-PROMPT.md`, `PORTFOLIO-STUDIO-PRD-v4.md`, `PORTFOLIO-STUDIO-ACCEPTANCE-v4.json`(완료 조건 55개, 전부 NOT_RUN), `OSS-ADOPTION-v5.md`
- **현재 구현:**
  - 경험 후보 60개, 사례 초안 12개
  - Puck 편집기 (드래그와 클릭 추가)
  - localStorage 저장
  - 브라우저 인쇄
  - 스모크 테스트 7개 PASS
- **아직 없는 것:** 서버와 DB, Git 저장소, PDF, 공개 URL, 공고 분석, Figma 연동
- **오픈소스:** Puck(사용 중), Reactive Resume(MIT), Resume Matcher(Apache-2.0), JSON Resume(MIT). 원본 SHA와 라이선스가 고정돼 있다. OpenResume(AGPL)은 참고만 한다.
- **진실성 규칙:**
  - 본인 기여, 팀 성과, AI 활용을 구분한다.
  - 다른 사람의 성과는 제외 목록으로 막는다.
  - 검증되지 않은 수치는 쓰지 않는다.
- **비공개 원본 데이터:**
  - 경험 원본(`experience-master-v2.json`)
  - 프로젝트 조사(`experience-dossiers/`)
  - GitHub 협업 조사(`github-*`): 본인 PR 544개 등
  - 면접 원본(`source-*`)

## 3. 결정 [D27]

| # | 결정 | 이유 |
|---|---|---|
| D27-1 | Studio를 이 통합 프로그램의 **네 번째 프로그램**으로 편입한다. 관리 방식은 같다 (feature-list, 레인, 계약, 승인 규칙) | 기능은 연결하고 프로그램은 분리한다 (D2와 같은 원칙) |
| D27-2 | **저장소는 따로 둔다.** 로컬 비공개 Git으로 운영하고, 원격 저장소 생성과 push는 창업자 승인 전까지 금지한다. 구인윤(공개 저장소)에는 Studio 코드와 데이터를 넣지 않는다 | 개인 경험 원본과 PR 조사 자료가 들어 있다 |
| D27-3 | **처음에는 창업자 1인용**으로 만든다. 제브리스 회원(학생)에게 여는 것은 PS-M5 뒤에 다시 결정한다. 다만 데이터 모델에는 처음부터 `ownerRef`를 둔다 | 1인용 품질이 먼저다. 다중 사용자는 인증과 개인정보 범위가 크게 달라진다 |
| D27-4 | ~~Codex C 레인~~ → D28로 Codex 한 명이 Studio와 연결점을 모두 맡는다. 순서는 `lanes/CODEX.md` 묶음 3 | 레인 통합 |
| D27-5 | 공고·원문·자격 확인 기능은 Studio가 새로 만들지 않는다. **구인윤의 공고 원장, 공식 원문 스냅숏, 피드를 재사용한다.** 채용 공고처럼 구인윤에 없는 출처만 Studio가 수동 입력으로 받는다 | 같은 기능을 두 번 만들지 않는다 |
| D27-6 | 경계 계약은 구인윤 `contracts/v1`에 JSON Schema와 공유 fixture로 둔다 (D15) | 이미 쓰는 방식이다 |

## 4. 연결점 (합친 설계)

```
[이설·구인윤] 공고 수집·공식 원문 ──(PS-I3)──▶ [Studio] 공고 분석·매칭 (M3)
[구인윤] 활동 원장 F-1·기여 F-2·AI 증빙 F-4·승인 인계 P3-E ──(PS-I2)──▶ [Studio] Evidence·RoleAttribution·AI 범위
[구인윤] 공모전 프로젝트 완료 ──(PS-I4 이벤트)──▶ [Studio] 경험 후보 (DRAFT, 검증 전)
[제브리스] "이 공고용 포트폴리오 만들어줘" ──(PS-I5 확장)──▶ [Studio] 도구 API (JEBRIS-TOOLS 계약)
```

| ID | 연결 | 방향 | 담당 | 핵심 규칙 |
|---|---|---|---|---|
| PS-I1 | 경계 계약 v1 (`portfolio-evidence`, `experience-candidate`, Studio 도구 응답 형식) + fixture | — | **A** | Studio의 `JEBRIS-TOOLS.v1.json` 초안을 구인윤 `/v1` 관례에 맞춘다: 오류 봉투, `schemaVersion`, 범위 토큰, 멱등 |
| PS-I2 | 증빙 내보내기 `GET /v1/portfolio/evidence?projectId=&actorRef=` | 구인윤 → Studio | **B** | 읽기 전용, scope `portfolio:read`, principal `studio` (운영 발급은 승인 대상). 항목마다 출처 URL·activityId·`aiAssisted`·단계·digest를 담는다. AI 호출 0회. 숫자 성과는 원장에 기록된 것만 |
| PS-I3 | 공고 공급 `GET /v1/opportunities?kind=&since=&cursor=` (목록) + 공식 원문 스냅숏 참조 | 구인윤 → Studio | **A** | 지금 없는 목록 경로를 만든다. MCP(X-3), CLI(X-8)의 "공고 목록 미제공"도 함께 채운다 |
| PS-I4 | `project.completed` 이벤트 → Studio 경험 후보 가져오기 | 구인윤 → Studio | **A**(이벤트), **C**(가져오기) | 후보는 항상 DRAFT로 들어온다. 본인 역할과 결과는 사용자가 확인하기 전까지 미확인이다 |
| PS-I5 | 제브리스 확장 "포트폴리오" (D7 manifest + HTTP) | 제브리스 → Studio | **A** | 기본 비활성. 운영 배치 구조(학교 서버 ↔ 개인 PC의 Studio)는 [미확인]이며 창업자 결정 대상 |
| PS-I6 | Studio 도구 API (`/api/v1/experiences/search`, `applications`, `documents/preview` 등) | Studio 서버 | **C** (PS-M1 안에서) | 127.0.0.1 전용. 토큰은 env에 둔다. 응답에 원본 파일 경로나 비밀값을 넣지 않는다 |

**actorRef ↔ "나" 매핑:** 구인윤 원장의 `actorRef`를 창업자 본인과 연결하는 설정은 Studio 비공개 설정에만 둔다. 구인윤에는 보내지 않는다.

## 5. Studio 개발 순서 (Codex C)

Studio 기존 계획(M0~M5, 55개 조건)을 그대로 쓰고, 연결 작업만 끼워 넣는다.

| 순서 | 항목 | 내용 | 연결 |
|---|---|---|---|
| 1 | PS-M0 | 로컬 `git init`(원격 없음), 비공개 원본 `.gitignore`, 원본 해시 백업, localStorage 초안 전체 내보내기와 복원 | — |
| 2 | PS-M1 | Node 서버와 SQLite, 원본과 파생 분리, Claim·Evidence·RoleAttribution 모델, 대표 사례 1개 실제 확인, 도구 API 골격(PS-I6) | PS-I1 계약 사용 |
| 3 | PS-M1b | 구인윤 증빙 가져오기 어댑터 (fixture → 로컬 구인윤) | PS-I2 |
| 4 | PS-M2 | 편집기 (블록, 되돌리기, 키보드, 자동 저장, Figma 읽기 전용 양식) | — |
| 5 | PS-M3 | 공고 분석·매칭. 구인윤 공고와 원문을 먼저 쓰고, 채용 공고는 수동 입력 | PS-I3, PS-I4 |
| 6 | PS-M4 | 검수, PDF, 공개 URL 승인 게이트 (게시는 매번 승인) | — |
| 7 | PS-M5 | 반응형, 접근성, 백업·복구, 안정화. 다중 사용자 여부는 이 뒤에 결정 (D27-3) | PS-I5 실연결 확인 |

## 6. 지켜야 할 것

- **구인윤 기록 경계(2026-12-04 창업자):** Studio 관련 기록은 집계 수치와 검증 메타데이터만 남긴다. 개인 프로젝트명·PR 링크·경험 내용은 넣지 않는다. Studio 코드·개인 원본·초안·DB·manifest도 복사하지 않는다.

- **Studio 원본 보존:** 원본 데이터와 `upstream-research/` 원본은 수정하거나 삭제하지 않는다. `setup-studio-app.cjs`는 다시 실행하지 않는다.
- **승인 없이 하지 않는 것:** 외부 배포, 공개 URL 게시, 지원서 제출, Figma 원본 쓰기, GitHub 공개, 유료 모델 호출, 원격 저장소 생성.
- **경험 데이터의 정직성:** 증빙이 없는 성과는 만들지 않는다. AI가 쓴 PR을 직접 코딩으로 표시하지 않는다. 숫자 합격률이나 ATS 점수를 예측하지 않는다.
- **AI 사용 (D8):** 규칙이나 코드로 할 수 있는 일(검색, 매칭 1차 선별, 글자 수, 블라인드 검사)은 AI를 쓰지 않는다. 문장을 다듬는 데 AI를 쓸 때는 원본 사실만 사용하고, 고치기 전후 비교를 보여 주고, 사용자 검수를 거친다.
- **연결 방향:** 구인윤 → Studio는 읽기만 한다. Studio의 비공개 데이터는 구인윤으로 보내지 않는다.

## 7. 창업자 결정 대기

1. Studio 원격 저장소 (비공개 GitHub 저장소) 생성 여부
2. 운영 배치: 제브리스(학교 서버)가 Studio를 어떻게 부를지 (D27-3, PS-I5)
3. 첫 대상 기업과 공고, Figma 원본 파일과 읽기 토큰
4. 다중 사용자(학생) 개방 여부 (PS-M5 뒤)
