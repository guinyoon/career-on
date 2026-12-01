export function parseTrainingBatch(text,requests){
 if(typeof text!=='string'||text.length>65000)throw Error('교육 응답 파일 크기 초과');
 const data=JSON.parse(text);
 if(!data||Object.keys(data).sort().join(',')!=='results,version'||data.version!==1||!Array.isArray(data.results)||data.results.length<1||data.results.length>8)throw Error('version 1, results 1~8건 필요');
 const current=new Set(requests.map(r=>r.id)),seen=new Set();
 return data.results.map(r=>{
  if(!r||Object.keys(r).sort().join(',')!=='body,requestId'||typeof r.requestId!=='string'||!/^[a-f0-9]{64}$/.test(r.requestId)||!current.has(r.requestId)||seen.has(r.requestId)||typeof r.body!=='string'||!r.body.trim()||r.body.length>7600)throw Error('현재 교육 요청 ID 또는 응답 내용 불일치');
  seen.add(r.requestId);return {requestId:r.requestId,body:r.body};
 });
}
export async function submitTrainingBatch(rows,{api,isCurrent=()=>true}){
 const outcomes=[];
 for(const r of rows){
  if(!isCurrent())break;
  try{await api('/api/portal/training/'+r.requestId+'/submit',{provider:'gpt',body:r.body});outcomes.push({requestId:r.requestId,submitted:true});}
  catch{outcomes.push({requestId:r.requestId,submitted:false});}
 }
 return outcomes;
}
