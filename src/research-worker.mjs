// Dedicated public-read execution only. Fixed research endpoints; never sends local project content.
export async function executeResearchOnce(input,{signal}={}){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!=='origin,token')throw Error('invalid research worker config');
 const u=new URL(input.origin);
 if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||!u.port||u.pathname!=='/'||u.username||u.password||u.search||u.hash||typeof input.token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(input.token))throw Error('loopback research credential required');
 const timeout=AbortSignal.timeout(25000);
 const r=await fetch(u.origin+'/api/research/execute-next',{method:'POST',headers:{Authorization:'Bearer '+input.token},redirect:'error',signal:signal?AbortSignal.any([timeout,signal]):timeout});
 if(!r.ok)throw Error('research worker rejected');
 const result=await r.json();
 if(!['idle','complete','blocked_unknown'].includes(result.status)||result.externalAuthorized!==false)throw Error('research result requires reconciliation');
 return {status:result.status,...(result.id?{id:result.id}:{}),externalAuthorized:false};
}
