# 최초 업무 접수 — 2026-11-25 KST

상태: 접수 및 인수인계 초안. Career On Enterprise 런타임이 아직 구현되지 않았으므로 실제 AI 직원 배정·가동·업무 완료를 뜻하지 않는다. 기존 v3.1 명세의 제품 코드 착수 게이트 유지. 사용자 요청 범위: 튜토리오 개발 및 다른 대화에 공유한 공모전 링크 9건 준비.

## IN-001 튜토리오 (Tutorio) — 기존 프로젝트 인계
- 로컬 프로젝트: 바탕화면/튜토리오. 기존 독립 저장소: https://github.com/tutorio-app/Frontend, https://github.com/tutorio-app/Backend, https://github.com/tutorio-app/Ai.
- 실제 로컬 README와 Frontend/docs/implementation-status.md(2026-11-23) 확인. 제품 0.4 일부 구현: Expo UI, Android OCR 화면 도움 로컬 모듈, Fastify Backend, 독립 AI HTTP worker. AI는 사용자 직접 조작을 안내하고 임의로 조작하지 않는다.
- 남은 일: 소유권/브랜치·미커밋 변경 확인, 최신 제품 기획·기술 명세·API 계약 대조, 기존 구현 테스트 재실행, Android SDK/실기기 확보·빌드·권한 철회/앱 전환·회전·OCR/지연·접근성·터치 비간섭 검증, 음성 범위와 개인정보 전송 정책, 서버 세션 내구성, 실제 공급자 비용·권한·저장정책 검증.
- H 기술개발 주관, F 제품기획, G 접근성/UX, N 보안, J 독립 검수 후보. 기존 tutorio-app 소유 저장소/원본은 이전·복사·수정하지 않는다. 수정 작업은 권한 및 작업 기준 확인 후 기존 프로젝트의 적절한 브랜치에서 수행.
- 과거 테스트 수치는 문서 기록일 뿐 이번 실행 결과가 아니다. 실기기·실모델 시험 미검증.

## 공모전 링크 접수 (9건)
| ID | 원본 링크 | 현재 식별 결과 | 마감일(잠정) |
| --- | --- | --- | --- |
| IN-002 | https://www.allforyoung.com/posts/90407 | 제목 미확인 | 미확인 |
| IN-003 | https://www.allforyoung.com/posts/89641 | 과거 대화 제목상 대국민 재정교육, IN-005와 중복 후보 | 11/27 후보 |
| IN-004 | https://www.allforyoung.com/posts/90395 | 제목 미확인 | 미확인 |
| IN-005 | https://linkareer.com/activity/361051 | 2026 대국민 재정교육 아이디어 공모전 | 2026-11-27 |
| IN-006 | https://www.allforyoung.com/posts/90386 | 2026 국가시범도시 AI 아이디어·기술 공모전 (링크를 명시한 커뮤니티 게시물 기반 연결 후보) | 2026-12-14 |
| IN-007 | https://linkareer.com/activity/362183 | 한국체육산업개발 공공데이터 활용 경진대회 (링크를 명시한 커뮤니티 게시물 기반 연결) | 2026-12-01 |
| IN-008 | https://www.allforyoung.com/posts/89761 | 제목 미확인 | 미확인 |
| IN-009 | https://www.allforyoung.com/posts/90152 | 과거 대화 제목상 2026 서울관광 프롬프톤 | 2026-11-29 (참가 신청) |
| IN-010 | https://www.allforyoung.com/posts/90601 | 제목 미확인 | 미확인 |

근거: 링크 자체 직접 열기 실패. 검색 결과에서 IN-005 원문 제목과 공식 정책브리핑 목록(https://www.korea.kr/etc/byulBeforeList.do), IN-006 공모요강(https://smartcity-ai.kr/notice) 및 안내기관(https://www.nipa.kr/home/bsnsAll/6/nttDetail?bbsNo=1&bsnsDtlsIemNo=&nttNo=17003&tab=3), IN-007 주최기관 공모참여(https://www.ksponco.or.kr/contestParticipation?mid=a10201030000), IN-009 공식 행사(https://prompt2026.sto.or.kr/) 확인. 공식 상세 요강/첨부 파일과 실제 참가 자격·시각·AI 규정·기존 기획 확정 상태는 재검증해야 한다. 9개 URL이 9개 별도 대회를 뜻하지 않을 수 있다. 중복 여부는 공식 공고·요강으로 판단한다. 기존 대화 산출물 전체는 회수하지 못했으며 아이디어를 임의로 확정하지 않는다.

## 접수 후 수행 계약
D 공모전사업본부 주관, C 연구소 공식 원자료 및 심사 의도 연구, G/H 필요한 산출물, J 독립 검수, B 마감 조정, N 데이터/외부 실행 통제. 마감 미확인 건도 즉시 확인 대상으로 한다. 재정교육·서울관광 우선 검토 후보(마감 임박).
1. 공식 공고·첨부 원본·개정 여부·개인/팀/연령/출품 자격·AI 사용 및 권리 규정 확인. 원본 링크/접수 마감 KST/증빙 등록.
2. 기존 대화의 조사·기획·산출물·창립자 승인 버전 인계. 중복 후보 통합. 검증되지 않은 내용은 미확인.
3. 주최자 목적/실제 문제/대안/차별성/평가표/실현 가능성 분석, 기존 기획을 기준으로 보강. 기획·아이디어 유형의 핵심 기획 및 중대한 변경은 창립자 승인 필수.
4. 유형에 맞는 문서·시제품·영상·디자인 제작, 공식 양식/분량/폰트/논리/통계/권리/렌더/시연 검증. 자동 생성물을 허위 실측치나 참가자 작업으로 표시하지 않는다.
5. J 독립 모의심사 및 수정, 최종 패키지와 미확인 사항 보고. 외부 제출·계약·공개·결제는 별도 권한/승인 전 금지. AI 사용 금지 또는 제한 공모전에는 해당 규정 우선.
6. 접수번호·심사결과는 실제 확인 후 기록. 무단 자동 제출/외부 연락/출품 명의 변경 금지.

## 착수 경계 / 확인 사항
- Desktop Commander 연결 정상, Node v22.23.2/npm 10.9.8 및 codex/claude 명령 존재 확인. 실행 인증/모델 한도/격리 동작 미검증.
- 개인용 커리온: 로컬 HEAD 5c2c5d1, feat/cs-foundations-expert-roadmap, 수정 파일 8개/미추적 파일 4개(조회 시점). 절대 reset/stash/checkout/commit/push/이전하지 않는다. 학교 서버 기업 사용 허가 미확인.
- 튜토리오 상위 Git 소유자가 CodexSandboxOffline 계정으로 표시되어 Git이 dubious ownership 오류 반환. 전역 safe.directory 설정을 바꾸거나 무단 우회하지 않는다. 해당 프로젝트의 소유권 및 기준점 확인 필요.
- 이 문서는 사전 접수 명세이며 업무 운영 데이터는 향후 Career On Enterprise의 인증/스코프/업무 API가 검증된 뒤 중복 방지 키로 이관한다. 직원 프로필, 실제 실행, 시험, 운영 데이터 이전, 제품 코드 작성 없음.
