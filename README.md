# Career On Enterprise

GUINYOON / 천상천하유아독존의 기업 통합 운영체제. 비공개 개발 저장소.

현재 이 개발 브랜치는 로컬 초기 실증 단계다. 기업 운영 기준은 [company-handbook v3.1](https://github.com/guinyoon/company-handbook/blob/main/design/v3.1/00_README.md)을 따른다. 기존 개인용 커리온과 튜토리오는 이 저장소와 분리하며 기존 코드·운영 데이터는 변경하지 않는다.

## 로컬 실행 (Node 22.13 이상)

최초 한 번만 `npm run init`을 실행하여 새 기업 전용 데이터 디렉터리를 만든다. `npm run import:intake`는 최초 접수 프로젝트를 등록하며 반복 실행해도 중복 등록하지 않는다. `npm start`를 실행하고 http://127.0.0.1:5186 에 접속한다. `.enterprise-data/founder.token`의 내용을 로컬에서만 입력한다. 토큰·운영 DB는 Git 또는 채팅에 올리지 않는다. 기존 데이터 디렉터리가 있다면 재초기화하지 않는다.

## 현재 기능

- 기업 전용 로컬 인증, 데이터/스코프 격리 기반.
- 월간 달력, 공식/잠정 출처, 조건부 본선/참석, 날짜 미정, 장소 및 이동 메모, 일정 변경 이력.
- 프로젝트/업무 등록 및 상태, 내부 마감의 달력 투영, 독립 검수 경계, 기록 및 outbox.
- 최초 접수 10건 (튜토리오 1, 공모전 링크 9). 공식 일정 및 중복 식별은 별도 검증 대상.

`npm test`는 임시 DB 기반 회귀 시험. 브라우저 시험은 `scripts/verify-calendar-ui.mjs`, `scripts/verify-work-ui.mjs`이며 기존 Playwright 설치의 package.json을 CAREERON_PLAYWRIGHT_REQUIRE로 지정한다.

상세: [DEV-01](docs/DEV-01-calendar-pilot.md), [DEV-02](docs/DEV-02-work-calendar.md), [최초 접수 기록](docs/intake/2026-11-25-first-work.md).

## 운영 제한

프로덕션 서비스, AI 직원 자동 실행, 자동 알림, 공식 공고 검증, Google Calendar, 실제 외부 제출/예약/결제는 아직 연결되지 않았다. 로컬 실행기만 사용하고 별도 검수·승인 없이 외부 노출이나 배포하지 않는다. 추가 지출 0원 목표와 독립 검수, 비밀정보 보호 원칙 유지.
