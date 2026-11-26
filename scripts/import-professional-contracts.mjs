// Reproducible extraction from pinned company-handbook blobs. No network here.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const pins={roles:'7ad861538a6f7119ad7ec4bae3eeb2bc06207d5c',manuals:'0eefd978fd8c86f1531819825bf3c89b35b1db50'};
function verified(path,pin){
 const b=readFileSync(path),hash=createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
 if(hash!==pin)throw Error('source blob mismatch');
 return b.toString('utf8').replace(/\r\n/g,'\n');
}
function sections(s,pattern){
 const lines=s.split('\n'),out=[];let current=null;
 for(const l of lines){
  if(/^#{1,4} /.test(l)){const m=pattern.exec(l);current=m?{match:m,lines:[]}:null;if(current)out.push(current);}
  else if(current)current.lines.push(l);
 }
 return out;
}
const get=(lines,prefix)=>{
 const matching=lines.filter(l=>l.startsWith(prefix));
 if(matching.length!==1||!matching[0].slice(prefix.length).trim())throw Error('missing/ambiguous contract field: '+prefix);
 return matching[0].slice(prefix.length).trim();
};
const rolesSource=verified(process.argv[2],pins.roles),manualSource=verified(process.argv[3],pins.manuals);
const roles=sections(rolesSource,/^#### ([A-N]-R\d{3}) · (.+) \/ (L\d)$/).map(({match:m,lines})=>({
 id:m[1],role:m[2],targetRank:m[3],organization:get(lines,'- 편제: '),
 trigger:get(lines,'- 시작/자율 업무: '),deliverable:get(lines,'- 책임 산출물 및 유지보수 대상: '),
 knowledge:get(lines,'- 핵심 전문 지식: '),judgment:get(lines,'- 판단·안티패턴 규칙: '),
 collaboration:get(lines,'- 협업/검수 후보: '),exercise:get(lines,'- 실기 과제: '),
 ownership:get(lines,'- 관리 책임 계약: ')
}));
const manuals=sections(manualSource,/^#### ([A-N]-P\d{2}) (.+) — v0\.1 \(검증 전\)$/).map(({match:m,lines})=>{
 const header=get(lines,'- 책임 자리: '),owner=header.match(/^([A-N]-R\d{3}) · /)?.[1];
 if(!owner)throw Error('invalid owner: '+m[1]);
 const test=lines.filter(l=>l.startsWith('- 수용시험 AT-'+m[1]+' '));
 if(test.length!==1)throw Error('missing test: '+m[1]);
 const fieldPrefix=lines.find(l=>l.startsWith('- 결과물의 최소 추가 필드'));
 if(!fieldPrefix)throw Error('missing output fields');
 return {id:m[1],title:m[2],version:'0.1',owner,toolCandidates:header,
  procedure:get(lines,'- 순서: '),stopRule:get(lines,'- 판단/중단 조건: '),
  outputFields:fieldPrefix.slice(2),reviewBoundary:get(lines,'- 검수·권한 경계: '),
  acceptanceTest:test[0].slice(2),maintenance:get(lines,'- 유지보수: '),
  contractText:lines.join('\n').trim()};
});
const roster=JSON.parse(readFileSync(new URL('../src/role-slots.json',import.meta.url),'utf8')).slots;
if(roles.length!==163||new Set(roles.map(r=>r.id)).size!==163||manuals.length!==42||new Set(manuals.map(m=>m.id)).size!==42)throw Error('unexpected contract count');
for(const r of roster){const c=roles.find(x=>x.id===r.id);if(!c||c.role!==r.role||c.targetRank!==r.targetRank||c.exercise!==r.exercise)throw Error('roster mismatch '+r.id);}
for(const m of manuals){const r=roles.find(x=>x.id===m.owner);if(!r||!r.ownership.includes(m.id)||r.id[0]!==m.id[0])throw Error('ownership mismatch '+m.id);}
writeFileSync(new URL('../src/professional-contracts.json',import.meta.url),JSON.stringify({sources:{roles:{path:'design/v3.1/baseline/references/cheonsang_role_competency_v2.11.md',blob:pins.roles},manuals:{path:'design/v3.1/baseline/references/cheonsang_practice_manual_v2.13.md',blob:pins.manuals}},roles,manuals},null,2)+'\n');
console.log(JSON.stringify({roles:roles.length,manuals:manuals.length,sourceVerified:true}));
