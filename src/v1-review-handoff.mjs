const clean=(value,max=2000)=>typeof value==='string'?value.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,'').slice(0,max).trim():'';
const inline=(value,max=240,fallback='미등록')=>clean(value,max).replace(/\s+/g,' ').replace(/[\\`*_#[\]<>|]/g,'\\$&')||fallback;
const quote=(value,max=2000,fallback='기록 없음')=>(clean(value,max)||fallback).split('\n').map(line=>'> '+line).join('\n');
const stamp=value=>{
 if(Number.isSafeInteger(value)&&value>=0)return new Date(value).toISOString();
 if(typeof value==='string'&&Number.isFinite(Date.parse(value)))return new Date(value).toISOString();
 return '미기록';
};
const list=(items,format,fallback='기록 없음',limit=10)=>{
 const rows=Array.isArray(items)?items.slice(0,limit):[];
 return rows.length?rows.map((item,index)=>'- '+format(item,index)).join('\n'):('- '+fallback);
};

// A deterministic, read-only handoff built only from the founder task projection.
export function buildV1ReviewHandoffSummary(task,{generatedAt=Date.now()}={}){
 if(!task||typeof task!=='object'||typeof task.id!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(task.id)||!Number.isSafeInteger(task.version)||task.version<1||!Number.isSafeInteger(generatedAt)||generatedAt<0)throw Error('valid version-bound review task required');
 const blockers=Array.isArray(task.reviewBlockers)?task.reviewBlockers.filter(x=>typeof x==='string').slice(0,12):[];
 const markdown=[
  '# 독립 검수 인계 요약',
  '',
  '- 기준 시각(UTC): '+new Date(generatedAt).toISOString(),
  '- 업무 ID: '+task.id,
  '- 업무 버전: v'+task.version,
  '- 프로젝트: '+inline(task.projectTitle,240)+' ('+inline(task.projectKind,80,'분류 미등록')+')',
  '- 업무 상태: '+inline(task.statusLabel,80,inline(task.status,80,'미확인')),
  '- 담당 직무: '+inline(task.roleSlot,80),
  '- 마감일: '+inline(task.dueDay,20),
  '- 제출 상태: '+(task.submitted?'제출 기록 있음':'제출 기록 없음'),
  '- 등록된 출처 URL (공식성·최신성 별도 확인): '+inline(task.projectSourceUrl,2048),
  '',
  '## 요청 내용',
  quote(task.description,3000,'업무 설명 미등록'),
  '',
  '## 완료 기준',
  quote(task.acceptance,2000,'완료 기준 미등록'),
  '',
  '## 제출 근거',
  quote(task.evidence,3000,'제출 근거 미등록'),
  '',
  '## 차단 사유 및 전용 검수 경로',
  quote(task.blockReason,1000,'별도 차단 사유 없음'),
  list(blockers,x=>inline(x,240),'일반 검수 경로 제한 없음',12),
  '',
  '## 실행 기록 (최근 10건)',
  list(task.runs,(run)=>[inline(run.statusLabel,100,inline(run.status,60,'상태 미확인')),'시도 '+(Number.isSafeInteger(run.attempts)?run.attempts:'미기록')+'회','업무 버전 '+(Number.isSafeInteger(run.taskVersion)?run.taskVersion:'미기록'),'갱신 '+stamp(run.updatedAt)].join(' · '),'실행 기록 없음'),
  '',
  '## 최근 실행 활동 (최대 10건)',
  list(task.events,event=>[stamp(event.at),inline(event.label,100,inline(event.action,60,'활동')),inline(event.detail,600,'')].filter(Boolean).join(' · '),'실행 활동 없음'),
  '',
  '## 업무 변경 이력 (최근 10건)',
  list(task.history,entry=>['v'+(Number.isSafeInteger(entry.version)?entry.version:'?'),stamp(entry.at),inline(entry.statusLabel,80,inline(entry.status,60,'상태 미확인')),inline(entry.summary,120,'')].filter(Boolean).join(' · '),'변경 이력 없음'),
  '',
  '## 검수 확인 항목',
  '- 각 완료 기준이 제출 근거와 직접 연결되는지 확인',
  '- 출처 URL이 존재하더라도 주최기관 원문인지, 최신 공지인지 별도 확인',
  '- 근거로 확인되지 않는 사실·수치·수행 주장은 UNVERIFIED로 구분',
  '- 작성자와 검수자의 이해상충 여부 및 검수 권한을 별도로 확인',
  '- 전용 검수 경로가 필요한 경우 해당 경로에서만 판정',
  '',
  '## 권한 및 판단 경계',
  '- 이 문서는 저장된 업무 투영을 정리한 참고 자료이며 원문 진위나 실제 역량을 보증하지 않음',
  '- 요약 생성·복사는 업무 상태, 검수 결과, 직원 권한 또는 실행 상태를 변경하지 않음',
  '- 승인·보완·완료 판정은 권한이 있는 독립 검수자가 원본 근거를 확인한 뒤 별도로 기록해야 함',
  '- 모델 호출, 외부 제출, 연락, 결제, 배포는 수행하거나 승인하지 않음'
 ].join('\n');
 return {format:'markdown',taskId:task.id,taskVersion:task.version,generatedAt,awaitingReview:task.status==='in_review',hasEvidence:Boolean(clean(task.evidence,3000)),specializedReviewRequired:blockers.length>0,markdown};
}
