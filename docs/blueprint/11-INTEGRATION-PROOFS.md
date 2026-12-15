# 11. 도구별 실행 증명 및 fallback 매트릭스
이 문서는 09의 후보를 실제 도입하기 위한 test plan이다. 상태는 모두 NOT_RUN(기존 별도 테스트 결과가 있는 기능도 신규 통합 시나리오는 미실행). 담당자는 기존 07 AcceptanceResult로 결과를 남긴다. 외부 인증·모델·sandbox 쓰기·배포·실제 신청은 기존 승인 범위를 따른다.

| ID | 도구/기능 | 실제 실행 요구 | 합격 산출물 | 실패 대안 |
|---|---|---|---|---|
| IT-01 | 기존 두 봇 | staging synthetic intake→각 실제 role worker→독립 수정→동일 승인 | DC-01~12 증거 및 blind 기획 비교 | 기존 workflow/ledger 수정; 새로운 agent framework 금지 until evidence |
| IT-02 | Playwright | 로그인 test account/다단계 폼/한글/파일/iframe/redirect/submit timeout | 실제 Chromium readback·첨부 hash·receipt·중복 0 | 사이트 adapter/locator 또는 사용자 인계 |
| IT-03 | 기존 MV3+local agent | Windows Chrome/Edge/Brave 설치, 허용 탭 연결·권한 회수·Stop·재개 | browser별 PASS/FAIL, 로그에 세션/비밀번호 없음 | 전용 browser profile 우선, 확장 capability 없는 브라우저 미지원 |
| IT-04 | Figma remote MCP | 실제 Codex 연결/인증→sandbox native write→재열기→수정→DS-03~08/12 | editable nodes, variables, variants, instances, auto layout, version evidence | 공식 지원 환경 확인→bounded Plugin API bridge; 여전히 불가 시 BLOCKED |
| IT-05 | code-to-canvas | 자체 localhost 페이지 2 viewport·상태 캡처 | native editable reference layers, 라이브러리 미연결 표시 | scanner + DesignSpec native rebuild |
| IT-06 | Style Dictionary | 승인된 token sample→CSS vars/TS, 모드·alias·타입·잘못된 참조 테스트 | deterministic outputs 및 Figma binding | 작은 token compiler 자체 개발 |
| IT-07 | Radix/shadcn/Storybook | 기존/신규 코드 스택에서 버튼·폼·모달·키보드·상태 구현 | 실제 사용자 동작/반응형/시각 검사, 라이선스 | 기존 컴포넌트 유지 또는 최소 자체 primitive |
| IT-08 | GitHub | 승인된 private sandbox repo에 Issue→worktree→PR/CI→리뷰 | requirement↔commit↔CI↔review trace, 범위 밖 쓰기 0 | 기존 Octokit adapter 수정, 수동 승인 대기 |
| IT-09 | Notion | test page/DB 생성, PRD/ADR 수정, 권한 회수·revision conflict | 실제 page IDs, readback, 변경 제안 및 재조정 | Markdown 원장으로 보존, Notion 연동 BLOCKED |
| IT-10 | kordoc vs python-hwpx | 같은 합성 공모전 양식의 지정 필드만 변경, 표/머리말/문단/글꼴/스타일 보존 | 원본/출력 digest, 구조 diff, 실제 한컴에서 열기/인쇄·한글 가독성·쪽수 검수 | 제한된 HWPX XML patch; HWP 미지원은 변환 승인 또는 사람 인계 |
| IT-11 | DOCX | 실제 지정 양식의 표/번호/필드/서식 편집 및 신규 문서 생성 | Office 호환 열기·렌더·구조 diff, 고정 문구 미변경 | OOXML 부분 패치/별도 템플릿 adapter |
| IT-12 | PptxGenJS/PDF | 합성 기획 발표자료·포트폴리오 PDF 생성 | editable PPTX, 한글 폰트·페이지/slide clipping 없음, 링크·PDF text extraction | 기존 renderer 개선, 누락 포맷 BLOCKED |
| IT-13 | 기존 Studio/Reactive Resume | private synthetic vault→두 직무의 resume/cover letter/portfolio, PDF/DOCX | 모든 사실 claim 연결, 한글/블라인드/문항 길이, 개인정보 외부 전송 0 | 기존 편집기 + 자체 renderer; 앱 중복 구축 금지 |
| IT-14 | Discord 고객 상담 | 별도 customer test guild/inbox 두 고객→요구 확인→범위 초안 | 중복/오인 연결/고객간 접근 0, 사용자 AI 고지 | 기존 interaction adapter/웹 상담 |
| IT-15 | Kakao 공식 채널 | test channel skill request/검증, long task callback 또는 제한 응답 | 공식 응답 규격, timeout/rate limit, 안전한 이관 | 웹/Discord 유지; 비공식 개인톡 자동화 금지 |
| IT-16 | 채용 수집 | 승인된 공식 API/기업 공고→수정/철회/마감/자격→적합도 | source revision, 링크, 실패와 공고 없음 구분 | 공식 원문 URL 수동 intake/허용 source adapter |
| IT-17 | 실제 수직 경로 | synthetic 고객 요구→Notion→Figma→GitHub→preview→고객 검수→납품 | DS-13, 실행 화면/편집 가능한 파일/코드/테스트/검수 manifest | 원인 단계만 개선하고 전체 다시 검증 |

## 문서·디자인 품질 판정
문서 생성은 파일이 존재하거나 parser가 읽을 수 있는 것과 제출 가능성을 구분. PDF/Office/Hancom에서 실제 렌더링을 확인하고 지정 양식에서 허용된 텍스트·필드 외 레이아웃 변경을 검출. 글자/페이지/첨부 제한은 공식 원문 기준. 레이아웃 비교는 원본에서 편집 허용 영역을 명시하고 의도된 변화만 허용. 원본 공식 양식의 필수 고정 문구/서명 영역은 변경하지 않는다.
웹 디자인은 스크린샷 유사성만으로 합격하지 않는다. 디자인 시스템의 native 편집, 수정 전파, 실제 사용자 흐름, 키보드/반응형, 로딩/오류/빈 상태가 모두 확인돼야 한다. 사용성/미감은 두 봇 독립 리뷰와 실제 사용자 평가를 분리 기록. 실환경 불가 시 합성 PoC 결과만 남긴다.

## 실행 결과 필수 필드
toolId/testId, pinned version/sha, environment, license review, inputs digest, expected/observed, artifacts, exit, latency/cost/resource, human steps, scope, verdict, blocker, fallback, next task. 기존 workflow와 신규 도구를 동일 fixture로 비교. 실측 없는 비용/성능 수치 금지. 추가 dependency는 승인된 검증 결과 이후만 lockfile에 추가한다.
