# W-1 로컬 합성 데모

기준: develop W-1 `4b84b66`. PowerShell에서 사용자가 `CAREERON_DEMO_ADMIN_SECRET`을 직접 설정한다(20–128자, 영문/숫자/`_`/`-`). 비밀값을 명령 기록·문서·대화에 적지 않는다. 이 안내에는 값이 없다.

```powershell
Set-Location 'C:\Users\user\Documents\GUINYOON\career-on-codex'
node --input-type=module -e @"
import {workspaceFixture} from './test-support/portal-workspace-fixture.mjs';
import {createPortalWorkspace} from './src/portal-workspace.mjs';
import {makePortal,ManualOperation} from './src/manual-company-portal.mjs';
const f=await workspaceFixture({after(){}});
f.opportunities.ingest({...f.opportunities.get('OPP-1'),title:'합성 SW 대회'});
makePortal({adminSecret:process.env.CAREERON_DEMO_ADMIN_SECRET,
 operation:new ManualOperation({run:()=>({})}),
 readStatus:()=>({staff:0,active:0,projects:0,openIssues:0}),readStaff:()=>({}),
 workspaceRequest:createPortalWorkspace({env:f.env})
}).listen(5190,'127.0.0.1',()=>console.log('http://127.0.0.1:5190'));
"@
```

브라우저에서 `http://127.0.0.1:5190` → 로그인(창립자, 직접 설정한 비밀값) → **합성 SW 대회** → 일정·서류 확인 → 예상 시간 입력·준비 일정 계산 → **준비안 만들기**·확인 → 기획안 2개 비교 → **개발 범위 승인**·확인. 업무 목적지가 없는 이 데모는 승인 후 **업무 생성 검토 대기**로 표시한다.

필요한 사용자 env는 `CAREERON_DEMO_ADMIN_SECRET` 하나다. 내부 게이트웨이 env 이름은 `CAREERON_PORTAL_WORKSPACE_API`, `CAREERON_PORTAL_WORKSPACE_TOKEN`, `CAREERON_PORTAL_WORKSPACE_USER_REF`이며 데모 fixture가 메모리 전용 값으로 자동 구성한다. 외부 API 키·실제 서비스 토큰·운영 DB는 필요 없다. 기존 포털 운영 명령은 `npm.cmd run company:portal`이지만 운영/staging 자격·루트를 읽으므로 합성 데모 대신 실행하지 않는다.

`Ctrl+C`로 종료한다. 원장은 메모리에만 있고 재실행하면 초기화된다. 기존 포털이 5190을 사용 중이면 위 listen 포트와 접속 URL을 함께 다른 빈 loopback 포트로 바꾼다. GitHub 검색·AI·직원 가동·발송·배포는 실행되지 않는다.
