# PS-I2~I4 후보 검수 (2026-12-05)

목적: 기존활동/공고/완료상태를읽기전용경계로Studio에연결하고개인경험은Studio에만보관한다. 구인윤은코드·계약·합성fixture·집계만기록한다.

- 권한: Studio전용portfolio:read·project/actor grant, 다른principal scope거부·무권한404. 완료feed는Studio+event:read+portfolio:read+project grant이며globalEventLog에완료정보를넣지않는다. 실제토큰/grant/config발급없음.
- 사실: evidence private/unreviewed·AI unknown선언보존, counts는page기록수일뿐공로/성능아님. native artifact actor귀속불가를명시. 공고는공식sourceRefs의참조·원본revision/digest,지원자격판정은미확인. 후보는draft/factual/role/resultunknown/publishfalse.
- 저장: 기존completion transaction에outbox1회·이벤트쓰기실패시상태rollback. Studio owner/source/actor 바인딩불변,canonicalfingerprint,request/page/itemreceipt+cursor atomic·옛페이지replay현재cursor유지,중간충돌시전체rollback·기존draft/application/claim불변.
- 전송: connector기본disabled·토큰env읽기0·고정127.0.0.1 GET만/redirect금지/10초/1MiB. 자동poller·genericURLproxy·외부writer없음. 수동JSONpreview/확인도동일domainvalidator사용. 개인매핑을backend에전송하지않음.
- 검증: producer1160/1147pass/0fail/skip13·MCP24·CLI34; Studiocore30/backup7/M1browser8/smoke7/합성roundtrip4·원본backup1864일치. 독립Important2 RED→GREEN후0,직접집중Studio12/producer5. 기록된검증만주장한다.
- 절충: 공고목록ID정렬·boundedscan10,000;새v2필터cursor는기존v1재사용거부. 실제원문본문/실운영/개인토큰/grant·전체기여검증은범위밖. source설정/프로젝트매핑은Studio로컬뿐이며임의교체하지않음.
- 실패/복구:권한/계약/손상/충돌거부·기존값보존,실패한pull은cursor미진행. connector꺼짐유지/로컬서버종료·코드이력복구,원본/DB/초안/캐시는보존한다. 자동삭제·reset--hard·운영마이그레이션금지. 이벤트증빙은삭제하지않는다.
- 승인: I2privacy최종확인전in_progress·founderConfirmed없음·미push. 수용후최종후보를창업자에게제시한다. 실제운영연결/원격Studio/배포/PR쓰기/AI/발송권한은포함하지않는다.

2026-12-05 창업자가3719ec5 privacy최종확인/develop push승인. I2~I4 done/founderConfirmed2026-12-05이며실제principal발급·actorgrant설정·운영활성화는계속금지. 승인이후제품코드변경0, 실제환경연결검증완료를주장하지않는다.
