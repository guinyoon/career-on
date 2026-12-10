# BOT-01 분리 서버 협업 런타임 설계

## 의도

이설과 구인윤은 서로 다른 Discord 앱이며 각각 전용 서버에서 실행한다. 두 봇은 같은 workflow/session ID와 durable transcript를 사용하고, 자기 서버에 연결된 GPT 프로필로 맡은 차례를 처리한다. 기획·자료조사·반박·리뷰는 각자 다른 판단을 내고, 개발은 승인된 기획 뒤 Codex worker로 넘긴다.

## 현재 구조와 충돌

`DualBotDebateApplication`은 두 discord.js `Client`, 한 로컬 SQLite DB, 두 역할의 모델 callback을 한 Node 프로세스에 둔다. 새 `guinyoon.ts` 실행기는 구인윤 단일 Client와 자체 GPT/Codex adapter를 가지지만 `/debate`와 workflow worker는 연결하지 않는다. 서로 다른 학교 서버는 SQLite 파일과 OAuth profile 저장소를 공유하지 않으므로 현재 same-process runtime만으로는 운영 배치의 분리가 성립하지 않는다.

## 목표와 제한

- 각 서버는 자기 Discord bot token과 해당 역할의 ChatGPT OAuth profile만 보유한다.
- 구인윤 API host가 작업 ID, 역할별 queue, lease, 결과, turn/outbox를 SQLite에 내구성 있게 기록한다.
- 이설/구인윤 worker는 인증된 HTTPS outbound polling으로 자기 역할의 작업만 가져오고 결과를 돌려준다.
- 기존 webhook server는 기본 `127.0.0.1` bind를 유지한다. 외부 접근은 창업자가 별도 승인·설정한 TLS reverse proxy를 통해서만 가능하다.
- 만료·중복·오래된 버전·틀린 역할·틀린 소유자·결과 불명은 fail closed한다. 세션 멈춤, 계획 승인, 개발 승인, 배포/제출은 사람의 gate다.
- 원격 runtime, HTTP listener route, Discord command registration, ChatGPT/Codex inference는 기본 비활성으로 둔다.
- 개인 OAuth 토큰·Discord bot token·실제 prompt credentials는 bridge payload와 DB에 넣지 않는다.

## 접근 방식

1. **두 봇을 한 호스트·한 프로세스로 합치기:** 구현이 가장 단순하지만 전용 서버 분리와 각 서버의 계정 소유권을 깨므로 채택하지 않는다.
2. **Discord 채널 메시지를 이벤트 버스로 사용:** 별도 서버 설정이 적지만 메시지 재전송, durable lease, 승인 버전, 트랜잭션 기록을 안전하게 맞추기 어렵고 bot 메시지 이벤트 정책에도 묶인다.
3. **기존 통합 API의 인증된 원격 작업 queue:** 현 webhook host/SQLite와 loopback 기본 바인딩을 재사용한다. 두 서버는 outbound HTTPS로 polling하고 역할 토큰으로 요청하므로 전용 서버와 프로필을 유지하면서 공통 작업 원장을 쓸 수 있다. 이것을 채택한다.

## 소유권과 흐름

- **Coordinator:** 구인윤 통합 API host가 workflow/session, role job, attempt/lease, published event, owner decision의 기준 원장이다.
- **Iseol worker:** `iseol` profile로만 GPT 조사·고객/레드팀 반박·검토를 수행하고, 이설 Discord client로 자신의 발언을 게시한다.
- **GUINYOON worker:** `guinyoon` profile로만 사업/기술 제안·adjudication을 수행하고, 구인윤 Discord client로 자신의 발언을 게시한다. 승인 뒤 Codex job도 이 서버의 명시 allowlist workspace에서 수행한다.
- **Owner:** 어느 앱에서든 작업을 만들고 상태를 확인하지만, 계획 승인·개발 시작·취소/재개는 owner identity 및 workflow version에 묶인다.
- **Task lifecycle:** 현재 원장 계약은 `queued → leased → completed|failed|uncertain|expired`다. 만료 lease는 provider/Discord 효과가 이미 일어났을 수 있어 `uncertain`으로 격리하고 자동 재실행하지 않는다. 각 lease는 worker role·task ID·workflow version·claim token에 묶인다. Codex task는 구인윤 역할이어야 하고 승인된 기획의 SHA-256, owner, 시각, workflow version을 포함해야 한다.
- **Discord publication:** project workflow의 coordinator queue가 `discord.publish` role task에 event marker·target channel·workflow version을 고정한다. 역할 worker는 자신의 봇으로만 게시하고 message ID를 ack한다. 같은 event marker는 최근 메시지에서 확인해 중복을 줄이고, send 결과 불명은 task를 `uncertain`으로 두며 자동 재전송하지 않는다. 기존 standalone `/debate` outbox는 아직 분리 서버에 연결해야 한다.

## 검증·운영 경계

현재 구현한 부분은 SQLite 역할 task 원장, 역할 token 검증 HTTP handler, 각 host의 HTTPS outbound poller, 두 GPT handler 조립까지다. Workflow/debate producer, 공통 결과 기록/outbox, 재시작/실계정 검수는 이어서 연결해야 한다. synthetic transport와 fake provider로 contract, auth, role isolation, idempotency, lease fencing, TTL, restart recovery, output/outbox, approval gates를 확인한다. 실서버 reverse proxy·포트·비밀 설정, 실제 Discord/GPT/Codex 로그인·요청, 외부 메시지, 명령 등록은 별도 창업자 확인 전 실행하지 않는다.

## 남은 승인

구인윤 API의 외부 TLS URL, reverse proxy 경로, 역할별 service token, 두 서버의 env 배치, slash 명령 등록, 각 계정 inference, 실제 Discord 메시지 전송은 운영 설정/외부 효과이므로 별도 승인 후 수행한다.
