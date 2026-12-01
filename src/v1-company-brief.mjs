import {createHash,randomUUID} from 'node:crypto';
import {appendFileSync,existsSync,lstatSync,mkdirSync,readFileSync,realpathSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {readV1CompanyNextActions} from './v1-staging.mjs';

const check=(ok,message)=>{if(!ok)throw Error(message);};
const sha=value=>createHash('sha256').update(value).digest('hex');
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const kstDay=now=>new Date(now+9*3600000).toISOString().slice(0,10);
const plain=(path,dir)=>{
 try{
  const stat=lstatSync(path);
  return !stat.isSymbolicLink()&&(dir?stat.isDirectory():stat.isFile()&&stat.nlink===1)&&same(realpathSync(path),path);
 }catch{return false;}
};
const cell=value=>String(value??'').replace(/\|/g,'\\|').replace(/[\r\n]+/g,' ').trim();
const exactDate=value=>{
 if(typeof value!=='string'||! /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\+09:00)?$/.test(value))return '시각 미확인';
 return value.replace('+09:00',' KST');
};

export function renderV1CompanyBrief({report,intake=null,trend=null,opportunity=null,day}={}){
 check(report?.release==='V1'&&report.executionAuthorized===false&&report.externalAuthorized===false&&report.productionAuthorized===false,'verified non-authorizing V1 report required');
 check(typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day),'KST day required');
 const capacity=report.staffing?.reviewCapacity??{};
 const projects=Array.isArray(report.delivery?.intakeReview)?report.delivery.intakeReview:[];
 const changed=Array.isArray(intake?.items)?intake.items.filter(x=>['changed_bytes_review','new_capture_review','collection_unavailable'].includes(x.status)):[];
 const rows=projects.map(p=>'| '+cell(p.id)+' | '+cell(p.candidateTitle)+' | '+cell(p.candidateDeadlineDay)+' / '+cell(exactDate(p.candidateDeadlineKst))+' | '+cell((p.missing??[]).join(', ')||'미확인 없음')+' | '+cell(p.reviewStatus)+' |');
 const sourceRows=changed.map(x=>'| '+cell(x.projectId)+' | '+cell(x.title)+' | '+cell(x.status)+' | '+cell(x.captureId??'')+' |');
 const trendItems=Array.isArray(trend?.items)?trend.items:[];
 const trendRows=trendItems.map(x=>'| '+cell(x.title)+' | '+cell((x.tags??[]).join(', '))+' | '+cell(x.companyRelevance??'미분류')+' | '+cell((x.departmentHints??[]).join(', ')||'없음')+' | '+cell(x.approxTraffic??'미제공')+' | '+cell(x.priorSnapshotCount??0)+' |');
 const opportunityItems=Array.isArray(opportunity?.candidates)?opportunity.candidates:[];
 const opportunityRows=opportunityItems.map(x=>'| '+cell(x.id)+' | '+cell(x.title)+' | '+cell(x.relevance)+' | '+cell((x.departments??[]).join(', '))+' | HOLD |');
 const missingRoles=(report.staffing?.missingRoles??[]).map(x=>x.roleSlot+' ('+x.taskCount+' tasks)');
 const lines=[
  '# GUINYOON 자동 경영 브리프',
  '',
  '- 기준일: '+day+' KST',
  '- 생성시각: '+new Date(report.observedAt).toISOString(),
  '- 범위: 격리된 V1 rehearsal 데이터',
  '- 주의: 이 문서는 결정론적 상태 요약이며 공식 공고 판정, 직원 자격, 시장 검증 또는 외부 실행 승인이 아니다.',
  '',
  '## 운영 현황',
  '',
  '- 프로젝트: '+report.delivery.projectCount,
  '- 등록 직원 후보: '+report.staff.length,
  '- 실제 활성 직원 기록: '+report.staff.filter(x=>x.state==='active').length,
  '- 별도 결정론적 서비스 워커(비직원): '+(report.serviceWorkers??0),
  '- 현재 업무 적격 기록: '+report.staff.filter(x=>x.recordedActiveEligible===true).length,
  '- 업무 대기열: '+report.operations.queued+' queued / '+report.operations.running+' running',
  '- 미해결 운영 이슈: '+report.operations.openIssues,
  '- 최근 경영 사이클 관측: '+(report.operations.recentCycleObserved?'예':'아니오'),
  '- 승인된 산출물: '+report.operations.accepted,
  '',
  '## 인력 및 검수 병목',
  '',
  '- 후보자 교육 미검수: '+(capacity.pendingEducationAttempts??0),
  '- 활성 독립 평가자: '+(capacity.activeAssessorIdentities??0),
  '- 평가자 미배정 교육 제출: '+(capacity.attemptsWithoutEligibleAssessor??0),
  '- 업무 권한 승인자: '+(capacity.activeGrantApproverIdentities??0),
  '- 산출물 검수자: '+(capacity.activeArtifactReviewerIdentities??0),
  '- 최종 승인자: '+(capacity.activeFinalApproverIdentities??0),
  '- 현재 부족 역할: '+(missingRoles.join(', ')||'없음'),
  '- 후보자 상태를 직원 활성화나 실제 역량으로 간주하지 않는다.',
  '',
  '## 공모전 및 접수 증거',
  '',
  '| ID | 프로젝트 | 마감 후보 | 미확인 항목 | 상태 |',
  '|---|---|---|---|---|',
  ...rows,
  '',
  '## 일일 원문 수집',
  '',
  '- 수집 보고서: '+(intake?.status??'없음'),
  '- 새로 수집 또는 변경된 원문 검수 후보: '+changed.length,
  '- 총 수집: '+(intake?.summary?.collected??0),
  '- 검수 필요: '+(intake?.summary?.review??0),
  '- 제외/건너뜀: '+(intake?.summary?.skipped??0),
  '',
  '| 프로젝트 | 출처 | 바이트 상태 | 캡처 ID |',
  '|---|---|---|---|',
  ...sourceRows,
  '- 원문 바이트 변경은 의미상 공고 변경을 증명하지 않는다. 최신 공식 문서와 첨부파일을 사람이 대조해야 한다.',
  '',
  '## 트렌드 레이더',
  '',
  '- 수집 상태: '+(trend?.status??'수집 대기'),
  '- 관측 검색어: '+trendItems.length,
  '- 이전 스냅샷에서 반복 관측: '+(trend?.summary?.repeatedItems??0),
  '- 독립 출처 수: '+(trend?.summary?.sourceCount??0),
  '- 검색량은 구간형 근사치이며 실제 수요·구매 의향·시장 규모를 뜻하지 않는다.',
  '- 단일 출처만으로 추세를 확정하지 않으며, 모든 항목은 검토 후보일 뿐이다.',
  '',
  '| 검색어 | 규칙 태그 | 회사 관련도 | 부서 힌트 | 트래픽 구간 | 이전 스냅샷 반복 |',
  '|---|---|---|---|---|---|',
  ...trendRows,
  '',
  '## 사업 기회 후보',
  '',
  '- 후보 생성 상태: '+(opportunity?.status??'수집 대기'),
  '- 생성 후보: '+(opportunity?.created??0),
  '- 낮은 관련도로 제외: '+(opportunity?.ignoredLowRelevance??0),
  '- 모든 후보는 HOLD이며 프로젝트·업무·권한·사용자 접촉을 생성하지 않는다.',
  '',
  '| 후보 ID | 검색어 | 관련도 | 부서 힌트 | 판정 |',
  '|---|---|---|---|---|',
  ...opportunityRows,
  '',
  '## 사업·모델·외부 실행 통제',
  '',
  '- 사업 확장: '+report.business.state,
  '- 시장 검증: '+(report.business.marketValidated?'검증됨':'검증되지 않음'),
  '- 모델 호출: '+(report.modelCalled?'호출됨':'없음'),
  '- 외부 실행 권한: '+(report.externalAuthorized?'승인됨':'없음'),
  '- 추가 지출 한도: '+report.additionalSpendAuthorizedKrw+' KRW',
  '- 프로덕션 배포 권한: '+(report.productionAuthorized?'승인됨':'없음'),
  '- 미해결 모델/보안 출시 게이트: '+report.security.unresolved.length,
  '- 미해결 게이트 ID: '+(report.security.unresolved.join(', ')||'없음'),
  '',
  '## 다음 조치',
  '',
  '1. 8개 교육 제출에 대해 작성자와 독립된 실제 평가자를 확보하고 원본 답안을 검수한다.',
  '2. D-R004 참가 적격성 담당자와 업무별 독립 권한 승인자를 검증된 절차로 확보한다.',
  '3. 바이트가 변경된 공고 원문을 최신 공식 공고·정정 공지·FAQ·신청서와 대조한다.',
  '4. 정확한 마감 시각, 참가 자격, AI 사용, 저작권, 현장 참석 및 제출 형식을 확인하기 전까지 HOLD를 유지한다.',
  '5. 모델 보안 출시 게이트를 독립 증거로 해소하기 전에는 AI 워커를 실행하지 않는다.',
  '',
  '이 브리프는 외부 연락·신청·제출·결제·공개 배포를 수행하지 않는다.'
 ];
 return lines.join('\n')+'\n';
}

export function generateV1CompanyBrief(rootInput,{workspace,now=Date.now()}={}){
 check(typeof workspace==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(workspace),'explicit workspace required');
 check(Number.isSafeInteger(now)&&now>=0&&now<=8640000000000000-9*3600000,'valid clock required');
 const root=resolve(rootInput),day=kstDay(now);
 const kstHour=new Date(now+9*3600000).getUTCHours(),bucketStart=Math.floor(kstHour/6)*6;
 const bucket=String(bucketStart).padStart(2,'0')+'-'+String(bucketStart+6).padStart(2,'0');
 const report=readV1CompanyNextActions(root,workspace,now);
 const intakePath=join(root,'intake-monitor',day,'report.json');
 let intake=null;
 if(existsSync(intakePath)){
  check(plain(intakePath,false)&&lstatSync(intakePath).size<=65536,'ordinary bounded intake report required');
  intake=JSON.parse(readFileSync(intakePath,'utf8'));
  check(intake.day===day&&intake.ageBand==='under19'&&intake.modelCalled===false&&intake.submissionAuthorized===false,'intake report scope mismatch');
 }
 const trendPath=join(root,'trend-monitor',day+'-'+bucket,'report.json');
 let trend=null;
 if(existsSync(trendPath)){
  check(plain(trendPath,false)&&lstatSync(trendPath).size<=65536,'ordinary bounded trend report required');
  trend=JSON.parse(readFileSync(trendPath,'utf8'));
  check(trend.day===day&&trend.bucket===bucket&&trend.source==='https://trends.google.com/trending/rss?geo=KR'&&trend.modelCalled===false&&trend.externalAuthorized===false&&trend.marketDemandValidated===false,'trend report scope mismatch');
 }
 const opportunityPath=join(root,'opportunities',day+'-'+bucket,'report.json');
 let opportunity=null;
 if(existsSync(opportunityPath)){
  check(plain(opportunityPath,false)&&lstatSync(opportunityPath).size<=65536,'ordinary bounded opportunity report required');
  opportunity=JSON.parse(readFileSync(opportunityPath,'utf8'));
  check(opportunity.day===day&&opportunity.bucket===bucket&&opportunity.modelCalled===false&&opportunity.externalAuthorized===false&&
   opportunity.projectCreated===false&&opportunity.taskCreated===false&&opportunity.taskGrantCreated===false&&
   opportunity.customerContactAuthorized===false&&opportunity.marketValidated===false,'opportunity report scope mismatch');
 }
 const body=renderV1CompanyBrief({report,intake,trend,opportunity,day}),digest=sha(body);
 const dir=join(root,'automation');
 if(!existsSync(dir))mkdirSync(dir,{mode:0o700});
 check(plain(dir,true),'ordinary automation directory required');
 const output=join(dir,'daily-brief-latest.md'),temp=join(dir,'daily-brief-'+randomUUID()+'.tmp');
 if(existsSync(output))check(plain(output,false)&&lstatSync(output).size<=200000,'ordinary bounded brief required');
 writeFileSync(temp,body,{flag:'wx',mode:0o600});
 try{renameSync(temp,output);}catch(e){try{unlinkSync(temp);}catch{}throw e;}
 const history=join(dir,'daily-brief-history.jsonl');
 if(existsSync(history)){
  check(plain(history,false),'ordinary brief history archive required');
  if(lstatSync(history).size>=5*1024*1024){
   const backup=history+'.1';
   if(existsSync(backup)){check(plain(backup,false),'ordinary brief history backup required');unlinkSync(backup);}
   renameSync(history,backup);
  }
 }
 appendFileSync(history,JSON.stringify({at:new Date(now).toISOString(),day,digest,projects:report.delivery.projectCount,openIssues:report.operations.openIssues,pendingEducation:report.staffing.reviewCapacity.pendingEducationAttempts,changedSources:intake?.summary?.review??0,trendItems:trend?.summary?.items??0,opportunitiesCreated:opportunity?.created??0,modelCalled:false,externalAuthorized:false})+'\n',{encoding:'utf8',mode:0o600});
 return {workspace,day,path:'automation/daily-brief-latest.md',digest,bytes:Buffer.byteLength(body),openIssues:report.operations.openIssues,pendingEducation:report.staffing.reviewCapacity.pendingEducationAttempts,changedSources:intake?.summary?.review??0,trendItems:trend?.summary?.items??0,opportunitiesCreated:opportunity?.created??0,modelCalled:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
}
