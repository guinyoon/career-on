// Grounded only in docs/intake/2026-11-25-first-work.md. Dates are provisional,
// not official-source verification or evidence of eligibility or advancement.
const contest=(id,title,sourceUrl,start=null,duplicateCandidate=null)=>({
 id,project:{title,kind:'contest',department:'D',sourceUrl,status:duplicateCandidate?'on_hold':'intake',duplicateCandidate,notes:'2026-11-25 최초 접수. 공고 원문·참가 자격·AI 사용 규정·기존 기획을 재확인. '+(duplicateCandidate?'동일 공모전 후보: '+duplicateCandidate+'. 준비·출품 보류.':'명칭·마감은 접수 명세의 잠정 정보.')},
 task:{title:duplicateCandidate?'공고 동일성 및 중복 확인':'공식 공고 및 기존 조사 인수인계',department:'D',roleSlot:'D-R004',dueDay:null,description:'공식 원본, 날짜·시각·장소, 본선/발표/참가 확인, AI 규정, 기존 기획 자료 확인.',acceptance:'공식 원문 URL 및 첨부, 참가 자격, 실제 마감/미정 여부, 중복 판단 근거를 기록. 창립자 승인 대상 구분.'},
 // Unknown dates are explicit; duplicated candidate has no competing deadline.
 event:duplicateCandidate?null:{title:title,kind:'application_deadline',dateKind:start?'day':'unknown',start,sourceType:'portal',sourceUrl,status:'tentative',notes:'최초 접수 기록 기반. 공식 시각 및 마감일 재확인 필요. 날짜 미정이면 임의 날짜 설정 금지.'}
});
export const INITIAL_INTAKE={id:'first-work-20261125-v1',items:[
 {id:'IN-001',project:{title:'튜토리오 (Tutorio)',kind:'development',department:'H',status:'intake',sourceUrl:'https://github.com/tutorio-app/Frontend',notes:'기존 독립 Frontend/Backend/Ai 저장소 유지. 소유권·기준점·미커밋 상태 확인 후 착수.'},task:{title:'기존 프로젝트 기준점 및 출시 조건 확인',department:'H',roleSlot:'H-R002',dueDay:null,description:'기존 기획·API·구현 상태와 실제 Git/Android SDK/실기기/모델 환경 확인. 기존 소스 수정 금지.',acceptance:'확인한 브랜치와 제약, 기존 테스트 재실행 가능 여부, 실기기 검증 계획 및 권한 경계 보고.'}},
 contest('IN-002','공모전 90407 · 제목 확인 필요','https://www.allforyoung.com/posts/90407'),
 contest('IN-003','대국민 재정교육 · 중복 후보','https://www.allforyoung.com/posts/89641',null,'IN-005'),
 contest('IN-004','공모전 90395 · 제목 확인 필요','https://www.allforyoung.com/posts/90395'),
 contest('IN-005','대국민 재정교육 아이디어 공모전','https://linkareer.com/activity/361051','2026-11-27'),
 contest('IN-006','국가시범도시 AI 아이디어·기술 · 식별 후보','https://www.allforyoung.com/posts/90386','2026-12-14'),
 contest('IN-007','한국체육산업개발 공공데이터 활용 경진대회','https://linkareer.com/activity/362183','2026-12-01'),
 contest('IN-008','공모전 89761 · 제목 확인 필요','https://www.allforyoung.com/posts/89761'),
 contest('IN-009','서울관광 프롬프톤','https://www.allforyoung.com/posts/90152','2026-11-29'),
 contest('IN-010','공모전 90601 · 제목 확인 필요','https://www.allforyoung.com/posts/90601')
]};
