# Career On Status

신뢰된 로컬 작업 공간의 VS Code 확장 개발 호스트에서 실행합니다. 저장소에서 `code --extensionDevelopmentPath=<저장소 절대 경로>/apps/vscode`를 실행하고 명령 팔레트의 **Career On: 공고 및 프로젝트 선택**에서 ID를 입력합니다. 확장이 같은 체크아웃의 X-3 읽기 클라이언트를 사용하므로 `apps/mcp`도 함께 있어야 합니다.

VS Code 시작 프로세스에 읽기 전용 `CAREERON_MCP_BASE_URL`과 `CAREERON_MCP_TOKEN`을 제공합니다. 마감과 체크리스트에는 `opportunity:read`가 필요합니다. 환경에 이미 실행 중인 VS Code 인스턴스가 있으면 별도 개발 프로필을 사용해 새 프로세스에 설정을 전달할 수 있습니다.

상태 표시줄에서 현재 업무, 공고 D-day와 서류 상태를 확인합니다. 프로젝트 업무를 보려면 토큰에 `team:read`가 있고 백엔드에서 그 프로젝트 조회를 허용해야 합니다. 진행 중인 업무를 우선 표시하며, 없으면 열린 업무를 표시합니다.

`node --test apps/vscode/test/status.test.mjs`로 합성 데이터를 검증합니다.
