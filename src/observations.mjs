// Search-result observations only. Detail page retrieval failed; never promote a
// calendar event or claim an exact finalist date from these records.
const make=(projectId,id,data)=>({projectId,id,observedDay:'2026-11-25',data:{...data,verification:'official_search_extract',detailOpened:false}});
export const SCHEDULE_OBSERVATIONS=[
 make('IN-005','20261125-fiscal',{sourceUrl:'https://www.korea.kr/etc/byulBeforeList.do',title:'기획예산처 대국민 재정교육 아이디어 공모전',deadlineDay:'2026-11-27',deadlineTime:null,notes:'정책브리핑 공식 이벤트 목록의 접수 기간. 마감 시각 및 본선/시상 일정 미확인.'}),
 make('IN-006','20261125-smartcity',{sourceUrl:'https://www.nipa.kr/home/bsnsAll/3/nttDetail?bbsNo=1&bsnsDtlsIemNo=&nttNo=17003&tab=3',title:'국가시범도시 AI 아이디어·기술 공모전',deadlineDay:'2026-12-14',deadlineTime:'18:00 KST',notes:'NIPA 안내 검색 추출과 스마트도시협회 안내가 일치. 원래 포털 링크와의 동일성 및 본선 일정 재확인 필요.'}),
 make('IN-007','20261125-sports',{sourceUrl:'https://www.ksponco.or.kr/contestParticipation/62?mid=a10201030000',title:'한국체육산업개발 공공데이터 활용 경진대회',deadlineDay:'2026-12-01',deadlineTime:null,notes:'공식 공모 목록에서 접수 종료 날짜 확인. 공식 검색 추출: 12월 중 심사, 12월 말 개별 결과 통보. 정확한 시각·발표 심사 및 장소 확인 필요.'}),
 make('IN-009','20261125-seoul',{sourceUrl:'https://academy.visitkorea.or.kr/notice/bbs/detail.do?seq=3814',title:'서울관광 프롬프톤',deadlineDay:'2026-11-29',deadlineTime:null,notes:'관광전문인력포털 안내 검색 추출. 11/30~12월 1주차 서류심사, 12월 1주차 말 개별 안내. 본선 정확한 날짜·참가 조건·장소 원문 재확인 필요.'})
];
