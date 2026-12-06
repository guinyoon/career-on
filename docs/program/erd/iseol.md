# 이설(iseol-bot) 저장 상태 ERD

§1의 JSON·음성 저장은 보존용 이설의 역사적 관찰이다. 통합 `apps/discord`에는 아래 GitHub 전달 SQLite와 암호화한 OAuth 파일도 있다. §2는 원장 이전 제안이다.

- 경로 규칙: 모든 파일은 `resolve(process.cwd(), "data", <파일>)`. 근거는 각 행에 적는다(저장소 `iseol-bot` 기준).
- 쓰기 방식: 대부분 파일 전체를 읽고 → 고친 배열/객체를 → 통째로 `writeFile`. `review-state`, `calendar-state`, `github-automation-polling`만 `.tmp`에 쓴 뒤 `rename`(원자적 교체). 잠금·트랜잭션은 없다 [관찰].
- 이 작업 사본의 `data/` 디렉터리는 비어 있다 [관찰] — 실제 운영 파일 내용은 확인하지 않았다(개인 데이터 비반입 원칙). 아래 형태는 TypeScript 타입 기준이다.
- `google-oauth.json`에는 비밀값(refresh token)이 들어간다. 이 문서에는 형태만 적는다.

통합 `apps/discord` 기준은 아래 저장 상태를 포함한다. 이설 단독 운영 기준과 비교하기 위해 기존 관찰을 함께 둔다.

| 로컬 통합 파일 | 내용 |
|---|---|
| `data/github-deliveries.sqlite` | `github_delivery` 테이블의 `id`(PK), `digest`, `seen_at`, `outcome`(pending/completed/unknown). 완료 건은 30일 보존한다. |
| `data/google-oauth.enc` | 버전, nonce, 인증 태그, 암호화한 refresh token. 키는 별도 운영 비밀 저장소에서 환경 변수로 주입한다. |

## 1. 보존용 이설의 상태 [역사 기록]

### 1.1 엔티티 그림

관계선은 JSON 안의 ID 값 일치(논리 관계)이며 DB 외래키가 아니다.

```mermaid
erDiagram
  PROJECT ||--o{ PROJECT_TASK : "projectId"
  PROJECT ||--o{ DAILY_SCRUM_RECORD : "projectId"
  PROJECT ||--o{ COMMIT_FEED_STATE : "projectId + side"
  PROJECT ||--o{ AUTOMATION_POLL_REPO : "projectId:repo"
  PROJECT ||--o{ CALENDAR_MAPPING : "projectId"
  PROJECT ||--o{ GOOGLE_OAUTH_SESSION : "projectId (메모리)"
  PROJECT_TASK ||--o| CALENDAR_MAPPING : "calendarEventId"
  CONTEST_FEED_STATE ||--o{ CONTEST_VOTE : "guildId + channelId"
  CONTEST_VOTE ||--o| PROJECT : "prepCategoryId (준비 카테고리)"
  GITHUB_ACCOUNT_LINK ||--o{ PROJECT_TASK : "githubUsername (느슨한 연결)"
  GUILD ||--o{ PROJECT : "guildId"
  GUILD ||--o{ CONTEST_FEED_STATE : "guildId"
  GUILD ||--o{ CONTEST_AUDIENCE_FEED_STATE : "guildId"
  GUILD ||--o{ GITHUB_ACCOUNT_LINK : "guildId"
  GUILD ||--o{ MUSIC_PLAYLIST : "guilds[guildId]"
  GUILD ||--o{ VOICE_STUDY_DAY : "guildId:userId"
  GUILD ||--o{ VOICE_ACTIVE_SESSION : "guildId"
  MUSIC_PLAYLIST ||--o{ MUSIC_TRACK : "tracks[]"
  DAILY_SCRUM_RECORD }o--|| DAILY_SCRUM_REMINDER : "guildId:channelId"

  GUILD {
    string guildId PK "Discord 길드 — 저장 파일 없음, 모든 상태의 분할 키"
  }
  PROJECT {
    string id PK
    string name
    string guildId
    string categoryId
    string organization
    json frontend "owner, repo, url"
    json backend "owner, repo, url"
    number frontendHookId
    number backendHookId
    number frontendAutomationHookId
    number backendAutomationHookId
    string frontendLogChannelId
    string backendLogChannelId
    string calendarId
    string calendarUrl
    string calendarChannelId
    string calendarPanelMessageId
    string hubPanelMessageId
    string hubGuideMessageId
    string scrumChannelId
    string scrumPanelMessageId
    string figmaUrl
    string figmaFileKey
    string figmaChannelId
    string figmaGuideMessageId
    string figmaWebhookId "구버전 커서"
    string figmaLastVersionId "폴링 커서"
    json figmaKnownCommentIds "string[]"
    string notionUrl
    string notionPageId
    string notionChannelId
    string notionGuideMessageId
    string notionLastEditedTime "폴링 커서"
  }
  PROJECT_TASK {
    string id PK
    string projectId FK
    string guildId
    string creatorDiscordId
    string githubUsername
    string repositorySide "frontend|backend"
    string repository
    number issueNumber
    string issueUrl
    string calendarEventId
    string discordChannelId
    string discordMessageId
    string title
    string body
    string start
    string end
    string status "open|completed"
    string createdAt
    string updatedAt
  }
  CONTEST_FEED_STATE {
    string guildId
    string categoryId
    string channelId PK
    json postedKeys "string[] 게시한 공모전 키"
    json remindedKeys "string[] 마감 알림 보낸 키"
    string audienceFilter "all|high-school|university"
    string createdAt
    string lastSyncedAt
  }
  CONTEST_AUDIENCE_FEED_STATE {
    string guildId
    string categoryId
    string channelId PK
    string audienceFilter
    json postedKeys
    string createdAt
    string lastSyncedAt
  }
  CONTEST_VOTE {
    string id PK
    string guildId
    string channelId
    string messageId
    string deadlineReminderMessageId
    string title
    string url
    json sources "ContestSource[]"
    string field
    string target
    string host
    string sponsor
    string period
    number initialDeadlineDays
    string deadlineDate
    string deadlineLastRenderedDate
    string totalPrize
    string firstPrize
    string homepage
    json attachments "name, url"
    string status
    json eligibleVoterIds
    number majority
    json voterIds
    boolean finalized
    string prepCategoryId
    string createdAt
  }
  DAILY_SCRUM_RECORD {
    string guildId
    string projectId FK
    string userId
    string date "KST 날짜 키"
    string todo
    string did
    string channelId
    string messageId
    string updatedAt
  }
  DAILY_SCRUM_REMINDER {
    string key PK "guildId:channelId (구버전 projectId 키 혼재)"
    string date "마지막 알림 날짜"
  }
  GITHUB_ACCOUNT_LINK {
    string guildId
    string discordUserId
    string githubLogin
    string connectedAt
  }
  COMMIT_FEED_STATE {
    string key PK
    string guildId
    string projectId FK
    string side "frontend|backend"
    json seenEventIds
    json seenCommitShas
    string initializedAt
  }
  AUTOMATION_POLL_REPO {
    string repoKey PK "projectId:repo(소문자)"
    json milestones "milestone 번호 → 상태 서명"
  }
  REVIEW_STATE {
    string repository
    number pullNumber
    string headSha
    string reviewedAt
  }
  CALENDAR_MAPPING {
    string externalKey PK "projectId:repo:source:number"
    string projectId FK
    string calendarId
    string eventId
    string source "issue|milestone|discord"
    string repository
    number number
  }
  GOOGLE_OAUTH_TOKEN {
    string refreshToken "비밀값 — 단일 객체"
  }
  GOOGLE_OAUTH_SESSION {
    string state PK "메모리 Map, 1회 소비"
    string projectId
    string guildId
    string userId
    number expiresAt
  }
  MUSIC_PLAYLIST {
    string guildId
    string name
  }
  MUSIC_TRACK {
    string title
    string url
    string playbackUrl
    string source "youtube|spotify"
    string addedBy
  }
  VOICE_STUDY_DAY {
    string userKey "guildId:userId"
    string dateKey
    number seconds
  }
  VOICE_ACTIVE_SESSION {
    string guildId
    string userId
    string channelId
    string startedAt
    string lastAccountedAt
  }
```

### 1.2 파일 목록

| 파일 (`data/`) | 최상위 형태 | 엔티티 | 쓰기 모듈 | 근거 |
|---|---|---|---|---|
| `projects.json` | `StoredProject[]` | PROJECT (저장소 참조 `RepositoryRef{owner,repo,url}`) | `services/projects.ts` (프로젝트 설정·허브·Figma/Notion 커서도 `updateProject`로 같은 파일에 씀) | `src/services/projects.ts:6-56`, `src/services/github.ts:3-7`, `src/services/webhook-server.ts:115-178`, `src/services/project-experience/project-settings.ts:15` |
| `project-tasks.json` | `StoredProjectTask[]` | PROJECT_TASK | `services/project-task.ts` | `src/services/project-task.ts:5-30` |
| `contest-feed.json` | `ContestFeedState[]` | CONTEST_FEED_STATE | `services/contest-feed.ts` (1시간 폴링, 마감 10일 전 알림) | `src/services/contest-feed.ts:24-45,79-87` |
| `contest-audience-feeds.json` | `ContestAudienceFeedState[]` | CONTEST_AUDIENCE_FEED_STATE | `services/contest-audience-feed.ts` | `src/services/contest-audience-feed.ts:30-53` |
| `contest-votes.json` | `ContestVote[]` | CONTEST_VOTE (공모전 카드 스냅샷 + 참가 투표) | `services/contest-votes.ts` | `src/services/contest-votes.ts:6-59`, `src/services/contests.ts:6-11` |
| `daily-scrum.json` | `{records: DailyScrumRecord[], reminderDates: Record<key,date>}` | DAILY_SCRUM_RECORD, DAILY_SCRUM_REMINDER | `services/daily-scrum.ts` | `src/services/daily-scrum.ts:7,14-35,159-161,179-180` |
| `github-users.json` | `GitHubAccountLink[]` | GITHUB_ACCOUNT_LINK (Discord ↔ GitHub 로그인) | `services/github-user.ts` | `src/services/github-user.ts:6,10-15,91-100` |
| `github-commit-feed.json` | `CommitFeedState[]` | COMMIT_FEED_STATE (60초 폴링 중복 방지) | `services/github-commit-feed.ts` | `src/services/github-commit-feed.ts:10-38` |
| `github-automation-polling.json` | `{repositories: Record<"projectId:repo", {milestones: Record<번호, 서명>}>}` | AUTOMATION_POLL_REPO | `services/github-automation-poll-state.ts` (원자적 교체) | `src/services/github-automation-poll-state.ts:4-38`, `src/services/github-automation-polling-domain.ts:36-46` |
| `review-state.json` | `ReviewState[]` | REVIEW_STATE (PR 리뷰 멱등: repo+PR+headSha) | `services/review/review-state.ts` (원자적 교체) | `src/services/review/review-state.ts:4-31` |
| `calendar-state.json` | `CalendarMapping[]` | CALENDAR_MAPPING (외부 키 → Google 이벤트) | `services/calendar/calendar-state.ts` (원자적 교체) | `src/services/calendar/calendar-state.ts:4-39` |
| `google-oauth.json` | `{refreshToken}` | GOOGLE_OAUTH_TOKEN (**비밀값**) | `services/calendar/google-oauth.ts`, 시작 시 `config.ts`가 읽음 | `src/services/calendar/google-oauth.ts:23-37`, `src/config.ts:20` |
| `music-playlists.json` | `{guilds: Record<guildId, MusicPlaylist[]>}` | MUSIC_PLAYLIST, MUSIC_TRACK | `services/music.ts` | `src/services/music.ts:14-31` |
| `voice-study-time.json` | `{dailySeconds: Record<"guildId:userId", Record<날짜, 초>>, activeSessions: ActiveStudySession[]}` | VOICE_STUDY_DAY, VOICE_ACTIVE_SESSION | `services/voice-time.ts` | `src/services/voice-time.ts:4-19,69-88` |
| `job-feed.json` | 피드 레코드 배열 | (구버전) | 쓰는 모듈 없음. 길드 초기화만 읽고 지움 — 취업 피드는 비활성 | `src/services/guild-reset.ts:15,127,219`, `src/services/job-feed.ts:3-5` |

메모리 전용 상태 [관찰]: Google OAuth 세션 `Map<state, session>`(`src/services/calendar/google-oauth.ts:20,111-118`, 재시작 시 사라짐), 음악 재생 큐·플레이어(`src/services/music.ts:33-40`), 길드 멤버 캐시 60초(`src/services/contest-feed.ts:28`).

길드 초기화: `guild-reset.ts`가 위 파일들에서 해당 `guildId` 행을 한꺼번에 지운다(`src/services/guild-reset.ts:10-18,123-130,215-221`). 파일마다 따로 쓰므로 중간 실패 시 일부만 지워질 수 있다 [관찰: 트랜잭션 없음].

### 1.3 관찰된 문제

- **동시 쓰기**: 폴링(60초·5분·1시간)과 명령 처리가 같은 파일을 읽고-고치고-쓰기 한다. 잠금이 없어 마지막 쓰기가 앞선 변경을 덮을 수 있다(특히 `projects.json` — 설정, Figma/Notion 커서, 허브 메시지 ID가 모두 이 파일).
- **중복 원장**: 공모전 정보가 `contest-votes.json` 카드 스냅샷과 Discord 메시지에 복제된다. 마감 변경을 revision으로 추적하지 않는다(`deadlineLastRenderedDate`만 보관).
- **키 혼재**: 일일 스크럼 알림 키가 `guildId:channelId`와 `projectId` 두 형식으로 읽힌다(`src/services/daily-scrum.ts:141,179-180`).
- **비밀값 파일**: 이 기록의 평문 JSON은 통합본에서 일회성 이전 입력이다. 통합본은 `google-oauth.enc`를 사용한다.

## 2. 통합 후 위치 [제안]

기준: [ARCHITECTURE.md §2](../ARCHITECTURE.md#2-컨테이너-실행-단위) — Discord 봇(`career-on/apps/discord`)은 **자체 원장이 없고 길드·채널 설정과 Discord↔백엔드 사용자 연결만** 가진다. 업무·일정·투표·활동·공고는 career-on 백엔드 SQLite가 원본이다. career-on의 기존 테이블 이름은 [career-on.md](career-on.md)(자동 생성)를 따른다.

| 현재 엔티티 | 통합 후 위치 | 대상 (기존 / 신규 [제안]) | 비고 |
|---|---|---|---|
| PROJECT — 이름, 조직, 저장소 쌍 | **백엔드** | 기존 `project` (JSON `data`에 `repositories:[{side,owner,repo}]`) | 저장소 → 프로젝트 조회는 백엔드 API. `workspace` 열로 길드별 분리 여부 [미정] |
| PROJECT — `*ChannelId`, `*MessageId`, `categoryId`, `guildId` | **apps/discord** | 신규 `discord_binding(guild_id, project_id, purpose, channel_id, message_id)` (봇 로컬 SQLite 또는 JSON) | 순수 Discord 표시 설정 |
| PROJECT — GitHub webhook hook id | **백엔드** | 신규 `integration_hook(project_id, provider, repo, hook_id, events, created_at)` | 웹훅 수신이 백엔드로 이동하므로 |
| PROJECT — Figma/Notion URL·키, 폴링 커서(`figmaLastVersionId`, `figmaKnownCommentIds`, `notionLastEditedTime`) | **백엔드** | 신규 `integration_source(project_id, provider, external_ref)` + `source_cursor(source_id, cursor, updated_at)` | 수집 결과는 `activity`로 기록 |
| PROJECT_TASK | **백엔드** | 기존 `task` + 신규 `external_link(task_id, provider, ref, url)`(GitHub 이슈·Google 이벤트·Discord 메시지) | API `/v1/projects/{id}/tasks`. Discord 메시지 ID는 apps/discord 쪽 `discord_binding`에 둘 수도 있음 |
| CONTEST_VOTE — 공모전 카드 필드 | **백엔드** | 신규 `candidate`/`opportunity`/`opportunity_revision`/`opportunity_deadline` | 카드 스냅샷 대신 `opportunityId`+`revision` 참조 |
| CONTEST_VOTE — 투표자·과반·확정 | **백엔드** | 신규 `team_vote(vote_id, subject_kind, subject_id, subject_revision, majority, finalized_at, prep_project_id)` + `team_vote_ballot(vote_id, voter_ref, choice, at)` | API `/v1/votes` |
| CONTEST_VOTE — `messageId`, `deadlineReminderMessageId` | **apps/discord** | `discord_binding` | |
| CONTEST_FEED_STATE / CONTEST_AUDIENCE_FEED_STATE — 채널·필터 | **apps/discord** | 설정 (`guild_feed(guild_id, channel_id, kind, audience_filter)`) | |
| 위 피드의 `postedKeys`, `remindedKeys` | **apps/discord** (전달 기록) | `feed_delivery(channel_id, event_id 또는 opportunity_id+revision, delivered_at)` | 이벤트 피드 `eventId`로 중복 제거. 마감 알림 판단은 백엔드(revision 기준) |
| DAILY_SCRUM_RECORD | **백엔드** | 신규 `scrum_entry(project_id, member_ref, date_kst, todo, did, updated_at)` UNIQUE(project, member, date) | API `PUT /v1/projects/{id}/scrum/{date}/{memberRef}` |
| DAILY_SCRUM_REMINDER | **apps/discord** | 설정·전달 기록 | 키 형식 하나로 정리(`guildId:channelId`) |
| GITHUB_ACCOUNT_LINK | **apps/discord** (사용자 연결) + 백엔드 `actor_ref` | 봇: `user_link(guild_id, discord_user_id, backend_user_ref, github_login, connected_at)`. 백엔드는 `actorRef=gh:<login>`만 | ARCHITECTURE §2 "Discord↔백엔드 사용자 연결" |
| COMMIT_FEED_STATE, AUTOMATION_POLL_REPO | **백엔드** | `source_cursor` + `activity`(`activityId` UNIQUE = commit sha / delivery id) | 웹훅 우선, 폴링은 보완 |
| REVIEW_STATE | **백엔드** | 신규 `review_run(repo, pull_number, head_sha, state, reviewed_at)` UNIQUE(repo, PR, sha) | PR 리뷰를 백엔드 업무(AI 정책 ADR-014)로 |
| CALENDAR_MAPPING | **백엔드** | 기존 `calendar`(+`calendar_history`) + 신규 `calendar_sync(external_key, provider, calendar_id, event_id)` | 외부 키 형식 유지 `projectId:repo:source:number` |
| GOOGLE_OAUTH_TOKEN | **비밀 저장소** (DB 아님) | Windows DPAPI `windows-credential-vault` 또는 서버 `/etc/jebris/*.env` (ARCHITECTURE §8) | Git·프롬프트·DB 평문 금지 |
| GOOGLE_OAUTH_SESSION | **백엔드 메모리** 또는 만료 있는 `oauth_state` 테이블 | 콜백 엔드포인트가 백엔드로 이동할 때 결정 | 재시작 내성 필요 시 테이블 |
| MUSIC_PLAYLIST / MUSIC_TRACK | **apps/discord** 유지 | 로컬 파일 그대로 | 회사 업무와 무관한 커뮤니티 기능 |
| VOICE_STUDY_DAY / VOICE_ACTIVE_SESSION | **apps/discord** 유지 | 로컬 파일 그대로 | 포트폴리오 연계가 필요해지면 그때 백엔드 이관 검토 |
| `job-feed.json` | 폐기 | — | 쓰는 코드 없음. 공식 API 연동 시 백엔드 `candidate` 수집기로 |

이관 순서 [제안]
1. 백엔드 테이블과 `/v1` API를 먼저 만들고, 봇은 읽기만 백엔드로 전환(쓰기는 기존 파일 유지).
2. 일회성 import 스크립트로 `projects.json`, `project-tasks.json`, `daily-scrum.json`, `contest-votes.json`을 백엔드로 옮긴다. 같은 ID를 유지하고, 다시 실행해도 결과가 같게(멱등) 만든다. 원본 파일은 보관(삭제 금지).
3. 봇 쓰기를 API로 전환한 뒤 해당 JSON 파일 쓰기 코드를 제거한다.
4. Discord 설정 파일은 `apps/discord` 전용 저장소(작은 SQLite 1개 권장)로 모아 동시 쓰기 문제를 없앤다.

## 3. P1-K2 구현 (Enterprise schema V17) [구현 확인 · 합성 데이터만]

§2의 백엔드 배치를 스키마 V17(`src/discord-state-schema.mjs`)과 설치별 1회 이전 도구(`src/discord-state.mjs`, `scripts/migrate-discord-state.mjs`)로 구현했다. 실제 `data/*.json` 이전은 창업자 승인 후에만 실행한다(risk:data-migration).

| 원본 | 대상 | §2와 다른 점 |
|---|---|---|
| PROJECT 이름·조직·저장소 쌍 | `project` (`data.origin="iseol"`, `repositories:[{side,owner,repo,url}]`, 원래 역할 목록은 `repositoryRoles`, `kind=development`, 부서는 `--department`, 기본 H) | 같은 ID 유지 |
| PROJECT hook id 4종 | `integration_hook(project_id, provider, side, purpose=feed\|automation, repo, hook_id)` | 단일 저장소가 두 슬롯을 쓰므로 `side` 열 추가 |
| PROJECT Figma·Notion·Google Calendar | `integration_source` (`figma:`·`notion:`·`google-calendar:<projectId>`) + `source_cursor` (`webhook-id`, `last-version-id`, `known-comment-ids`, `last-edited-time`) | `calendarId`·`calendarUrl`도 연동 원본으로 둔다 |
| PROJECT_TASK | `task` (`data.origin="iseol"`, 원래 시각·작성자는 `data.iseol`) + `external_link`(github-issue, google-calendar-event) | 작업마다 공급자당 1개 링크 |
| CONTEST_VOTE | `team_vote`(카드 스냅샷은 `subject_snapshot`) + `team_vote_ballot`(`voter_ref=discord:<id>`, 순서 `seq`) | `opportunity`/revision 연결은 하지 않았다. 이설 데이터에 안정된 opportunityId가 없다 |
| DAILY_SCRUM_RECORD | `scrum_entry` (`member_ref=discord:<id>`) | — |
| REVIEW_STATE / CALENDAR_MAPPING | `review_run` / `calendar_sync` | — |
| COMMIT_FEED_STATE / AUTOMATION_POLL_REPO | `integration_source`(`github-commit-feed:<key>`, `github-automation:<projectId:repo>`) + `source_cursor`(`commit-feed`, `milestones`) | `activity` 기록은 만들지 않는다 |

- **옮기지 않는 것**: 길드·카테고리·채널·메시지 ID(PROJECT, TASK, VOTE, SCRUM, COMMIT_FEED의 Discord 필드), `daily-scrum.json`의 `reminderDates`, 공모전 피드 2종, `github-users.json`, 음악·음성. §2대로 apps/discord에 남으며 JSON 파일 그대로다. `discord_binding` 등 봇 전용 저장소(이관 순서 4)는 아직 없다.
- **비밀값**: `google-oauth.json`·`google-oauth.enc`는 열지 않는다. 보고서에는 존재 여부만 적는다.
- **영수증과 되돌리기**: `discord_state_migration`(작업공간+설치 ID당 1행, 원본 파일 SHA-256, 이전 전 표 digest)과 `discord_state_migration_row`(넣은 행의 키·digest). 같은 원본으로 다시 실행하면 변경 없음, 원본이 바뀌면 거부. `--rollback`은 영수증 행이 이전 뒤 바뀌지 않았는지 확인하고 정확히 그 행만 지운다. 바뀐 행이나 이전 뒤 생긴 하위 업무가 있으면 전체를 거부한다.
- **검증**: 원본의 백엔드 필드 투영과 DB에서 복원한 투영의 digest가 같아야 COMMIT한다. 알 수 없는 필드, 잘못된 형태, 프로젝트 없는 업무, 기존 행 충돌은 dry-run에서 위치만 보고하고 적용을 막는다(값은 출력하지 않는다).
- **봇 읽기**: `ISEOL_STATE_SOURCE=workstore`(+`ISEOL_WORKSTORE_DB`, `ISEOL_WORKSTORE_WORKSPACE`)일 때만 프로젝트·업무를 DB에서 읽기 전용으로 읽고 Discord 필드는 JSON에서 합친다. 이 모드에서 두 JSON 파일 쓰기는 거부한다. 기본값은 기존 JSON 동작이다. 투표·스크럼·리뷰·캘린더·피드 상태의 읽기 전환과 쓰기 API 전환(이관 순서 3)은 남은 일이다.
