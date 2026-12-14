# 통합 프로그램 핸드북 — 제브리스 · 구인윤 · 이설

여러 저장소에 걸친 공통 기준을 이 폴더 한 곳에 둔다. 각 저장소의 AGENTS.md는 이 폴더를 가리킨다.
새로 합류한 사람(사람이든 AI든)은 아래 순서로 읽으면 바로 작업을 이어갈 수 있다.

> 현행 V1 범위와 네 단계 자동화 목표의 기준은 [GUINYOON 프로젝트 안내](../GUINYOON-MAP.md)다. 아래 문서들은 과거 제품 계획을 포함한 주제별 상세 기록이므로, 상충하면 최신 V1 안내와 날짜가 더 최근인 진행 기록을 따른다.

| 순서 | 문서 | 내용 |
|---|---|---|
| 1 | [HANDOVER.md](HANDOVER.md) | 지금 어디까지 왔는지, 결정 사항, 막힌 것, 다음 할 일 |
| 2 | [ARCHITECTURE.md](ARCHITECTURE.md) | 목표 구조, 서비스 경계, 인터페이스, 데이터 소유권, 기능별 역할 |
| 3 | [WORKFLOW.md](WORKFLOW.md) | 브랜치, 커밋, PR, 리뷰, 완료 기준, 병렬 작업, 증거 규칙 |
| 4 | [feature-list.json](feature-list.json) | 작업 목록과 상태. **진행 상태의 원본은 이 파일 하나뿐이다** |
| 5 | [PROGRESS.md](PROGRESS.md) | 세션별 작업 기록 (최신 항목이 위) |
| 5.5 | [SETUP.md](SETUP.md) | 개발 환경 세팅, 검증 명령, 승인 요청 방법 |
| 5.6 | [ROADMAP.md](ROADMAP.md) | 에픽, 로컬 마일스톤, 다음 스프린트 검토 범위 |
| 6 | [../architecture/](../architecture/README.md) | 기존 구인윤 아키텍처 기준선과 ADR (ADR-012부터가 통합 결정) |

명세 (실무 초기 세팅 산출물):

| 문서 | 내용 |
|---|---|
| [REQUIREMENTS.md](REQUIREMENTS.md) | 요구사항 명세서 (ID, 화면, 내용, 중요도, 수락 기준, 출처, 상태) |
| [GLOSSARY.md](GLOSSARY.md) | 용어집. 같은 개념에는 같은 단어만 쓴다 |
| [PRACTICE.md](PRACTICE.md) | 개발팀 회의부터 기술 발표·전산직 실무까지 프로젝트 사례로 연습 |
| [FLOWS.md](FLOWS.md) | 워크플로우 (현재 코드 흐름과 목표 흐름, 실패·복구 흐름) |
| [SCREENS.md](SCREENS.md) | 화면 목록과 레이아웃 (현재 화면 전수, 목표 화면 와이어프레임) |
| [API.md](API.md) | 현재 엔드포인트 전수와 목표 `/v1` API |
| [erd/](erd/) | ERD. 구인윤은 `npm run docs:erd`로 자동 생성, 제브리스·이설은 스키마·상태 파일 기준 |
| [TECH-STACK.md](TECH-STACK.md) | 기술 선택 근거 (문제 → 대안 → 이유 → 트레이드오프 → 재검토 조건) |
| [../templates/project-kit/](../templates/project-kit/README.md) | 구인윤이 학생 공모전 프로젝트를 실무처럼 진행할 때 쓰는 문서 키트 |

## 세션 시작 루틴 (사람·AI 공통)

1. `HANDOVER.md`의 "현재 상태"와 `PROGRESS.md` 최신 항목 3개를 읽는다.
2. 작업할 저장소에서 `git status`와 `git log --oneline -10`을 확인한다.
3. 해당 저장소의 검증 명령을 한 번 실행해 기준선이 초록인지 확인한다 ([WORKFLOW.md §1](WORKFLOW.md#1-저장소와-검증-명령)).
4. [로드맵](ROADMAP.md)의 스프린트 목표와 기존 승인 범위를 확인한다. `feature-list.json`에서 `status: "todo"`이고 `depends_on`이 모두 `done`인 항목 중 우선순위가 가장 높은 것을 고른다.
5. 작업 단위마다 인수인계와 검증 증거를 갱신한다. 세션 종료와 토큰 3% 전에 저장하는 기준은 [WORKFLOW §12](WORKFLOW.md#12-스프린트와-세션-인수인계)를 따른다.

## 작업 공간 배치 (로컬)

```
GUINYOON/
 ├ career-on/          원본 보존본 (런타임 데이터 포함, 작업 금지)
 ├ career-on-codex/    구인윤 작업본 → 이설 통합 대상, 이 핸드북의 위치
 ├ iseol-bot/          이설 작업본 (통합 완료 전까지 독립)
 ├ jebris/             제브리스 작업본 (메인 제품)
 └ README·HANDOVER·ROADMAP·VERIFICATION.md   2026-12-01 최초 인수인계 스냅샷 (역사 기록, 갱신하지 않음)
```
