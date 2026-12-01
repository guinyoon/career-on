# AGENTS.md — 이설 (iseol-bot)

Discord 프로젝트 자동화 봇과 공고 수집기. **구인윤(`guinyoon/career-on`)의 `apps/discord`로 통합될 예정이다** (ADR-012, 작업 P1-C). 통합 전까지는 이 저장소에서 작업하고, 통합 후에는 이 저장소를 보존용으로 둔다.
여러 저장소 공통 기준은 `../career-on-codex/docs/program/`에 있다. 세션을 시작하면 그 폴더의 README.md 루틴을 먼저 따른다.

## 구조
- `src/commands/` — 슬래시 명령. `src/services/` — 도메인과 Discord 표시. 표시 코드는 `*-discord.ts`로 분리되어 있다
- `src/services/contests.ts`, `opportunity-candidates.ts`, `src/export-opportunities.ts` — 공고 수집과 후보 내보내기
- `src/services/review/` — CI·PR 리뷰 (Gemini는 기본으로 끈다, ADR-014)
- `tests/` — `node --import tsx --test`

## 명령
- 타입 검사: `npx tsc --noEmit -p .`
- 테스트: `npm test`. 현재 `DISCORD_TOKEN` 없이 9개가 실패한다(기존 실패, P0-04에서 해결). 새로운 실패는 허용하지 않는다
- 후보 내보내기(네트워크 없음): `npm run --silent opportunity:export -- --research-only < leads.json`

## 반드시
- 외부 입력(공고 HTML, Discord 메시지, 웹훅)은 `zod`로 검증한다.
- 수집 실패와 부분 성공을 "새 공고 없음"으로 바꾸지 않는다. 제목만 같은 공고를 병합하지 않는다.
- 음악·음성 채널 기능(`music.ts`, `voice-*`)에는 새 기능을 넣지 않는다. 통합 때 삭제한다.

## 금지 (창업자 승인 없이)
- 운영 봇 실행·재시작 (Docker, pm2), `npm run register:prod`, `github:webhooks`
- 실제 Discord·GitHub·Google·Notion·Figma 토큰을 테스트에 쓰는 것, `.env`를 커밋·출력하는 것
- `git push`, PR 생성
