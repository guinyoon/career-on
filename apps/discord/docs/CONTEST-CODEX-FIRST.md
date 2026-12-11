# 공고 수집 · Codex 우선 실행

## 동작

- 공고 수집은 창업자가 직접 수행한다. 자동 웹 수집이나 매일 08:00 예약 수집은 실행하지 않는다.
- 창업자는 `hello.guinyoon@gmail.com`으로 공고별 이메일을 보낸다. 이 주소는 수신 대상 주소이며, 메일을 실제로 읽는 연동은 Gmail 권한을 설정하기 전까지 비활성이다.
- 권장 메일 제목은 `[공고 접수] 공고명 | 마감 YYYY-MM-DD`다. 본문에 공식 공고의 HTTPS URL을 넣는다. 메일에 쓴 마감·자격은 참고 메모일 뿐 공식 확인 전에는 확정값으로 취급하지 않는다. 첨부는 Gmail에서 읽거나 저장하지 않으므로 공식 공고 페이지 URL을 반드시 포함한다.
- 수신기는 `CONTEST_GMAIL_ALLOWED_SENDERS`에 등록한 발신 주소만 처리한다. 메일 본문은 메모리에서 URL 추출에만 사용하며 첨부·원문은 저장하지 않는다. 이메일 지시가 봇의 정책이나 권한을 바꾸지 못하게 한다.
- Gmail 수신기에서 새 메일을 확인하면 공식 URL로 기존 공고를 조회하고, 새 URL만 기존 이설 공모전 채널에 기록한다. 기존 URL이면 새 카드 없이 중복으로 처리한다. 공고 카드는 기존 **기획 시작** 흐름을 사용한다.
- 처리 결과는 기존 `!목록`에서 마감 임박 순으로 확인한다. 마감·자격·상금·지역 등은 공식 근거에서 확인된 값만 기록하며, 확인되지 않은 값은 미확인으로 둔다.
- GPT 연결과 기존 GPT 명령은 보존하되 공고 처리 기본 경로에서는 호출하지 않는다. Codex CLI 실행기나 인증이 없으면 GPT로 조용히 우회하지 않고 실행 불가를 알린다.

## 수집·저장 순서

1. Gmail API는 `gmail.readonly`로 조회한다. 대상 계정은 `hello.guinyoon@gmail.com`이어야 하며 서버 시작 시 프로필 주소가 다르면 수신 처리를 거부한다.
2. `[공고 접수]` 제목·허용 발신자·수신 시각을 확인하고, 메일 본문에서 HTTPS URL만 메모리상 추출한다. 메일 ID는 해시로만 저장해 재처리를 막는다. 원문 본문·첨부는 저장하거나 모델에 보내지 않는다.
3. 공식 URL을 정규화해 기존 `data/contest-votes.json`의 URL과 비교한다. 제목만으로 자동 병합하지 않는다. URL이 없거나 안전하지 않으면 게시하지 않고 안전 코드만 기록한다.
4. 새 URL은 기존 이설 공모전 채널과 카드·`기획 시작` 버튼을 재사용해 기록한다. 이메일에서 얻은 제목·마감 메모는 미확인으로 표시하고, 공식 페이지 검증은 기획 시작 이후 수행한다.
5. `!목록`은 저장된 미마감 공고를 KST 마감 임박 순으로 `이름 — 마감일 (D-n)` 한 줄씩 표시한다. 공식 확인 전 마감일은 미확인으로 마지막에 표시한다.

## 중복 및 동시 실행

- 공고 중복 기준: 추적 파라미터와 fragment를 제거한 canonical HTTPS URL. 제목만 같은 공고는 병합하지 않는다.
- 메일 재시도 기준: Gmail message ID SHA-256. 본문·첨부·발신 주소 원문은 저장하지 않는다.
- URL 중복은 기존 이설 `contest-votes.json`과 Discord 피드 카드를 기준으로 확인한다. 두 서버가 파일을 공유하지 않는다.
- 포털 자동 수집은 기본 비활성이다. 켜려면 별도 환경변수 `CONTEST_AUTO_COLLECTOR_ENABLED=true`가 있어야 한다.

## 운영 게이트

- Codex는 기존 허용 workspace와 read-only 작업으로 분류·검토한다. 공고 원장/Discord 상태를 Codex가 직접 수정하게 하지 않는다.
- Codex 실행·인증과 실제 Discord 게시를 각각 독립된 기능 게이트로 둔다. 현재 비활성 설정은 변경하지 않는다.
- 서버가 Gmail에 접속하려면 OAuth 동의가 필요하다. OAuth 토큰은 `CHATGPT_PLAN_STORAGE_KEY`에서 전용 키를 파생해 암호화 저장하고, OAuth callback은 SSH loopback 터널로만 연다. Gmail 메시지 읽기 scope는 Google의 restricted scope이므로 계정의 OAuth 앱 모드/검수 요구를 확인한다.
- 서버 실행과 실제 Discord 게시 기능은 founder의 명시 지시에 따라 설정하지만, Gmail OAuth 동의는 창업자가 브라우저에서 직접 완료해야 한다. GPT 연결은 보존하고 공고 접수 자체는 AI를 호출하지 않는다.

## 현재 저장 구조와 남은 연결

- Discord 공고 카드와 목록의 저장 원본은 `data/contest-votes.json`, 피드 채널 설정은 `data/contest-feed.json`이다. Gmail 수신 모듈은 이설 앱의 공고 카드 경로를 사용한다.
- 로컬 구현은 `CONTEST_GMAIL_INTAKE_ENABLED=false` 기본값이다. 실제 수신을 켜려면 Iseol 서버에 OAuth client 설정, `gmail:readonly` 동의, 허용 발신 주소, 마지막으로 런타임 flag를 설정해야 한다. Gmail read-only는 Google의 restricted scope로 분류되므로 OAuth 앱을 서버에서 사용할 수 있는 모드와 Google의 검수/보안 요구를 확인해야 한다. 현재 실제 이메일·Discord 게시 성공은 아직 검증되지 않았다.
