import {spawn} from 'node:child_process';
import {join,resolve} from 'node:path';
import {lstatSync,realpathSync,readFileSync,mkdtempSync} from 'node:fs';
import {createInterface} from 'node:readline';
const plain=(p,dir)=>{try{const s=lstatSync(p);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1)&&realpathSync(p).toLowerCase()===p.toLowerCase();}catch{return false;}};
export function summarizeUsage(r,now=Date.now()){
 const b=r?.rateLimitsByLimitId?.codex??r?.rateLimits;
 const windows=[b?.primary,b?.secondary].filter(v=>v!=null);
 const valid=windows.length>0&&windows.every(w=>typeof w.usedPercent==='number'&&Number.isFinite(w.usedPercent)&&w.usedPercent>=0&&w.usedPercent<=100&&Number.isSafeInteger(w.windowDurationMins)&&w.windowDurationMins>0);
 const credits=b?.credits;
 const zeroCredit=credits?.hasCredits===false&&credits?.unlimited===false&&typeof credits.balance==='string'&&/^0(?:\.0+)?$/.test(credits.balance);
 const exhausted=valid&&windows.some(w=>w.usedPercent>=100)||!!b?.rateLimitReachedType||b?.spendControlReached===true||r?.ordinaryUsageAllowed===false;
 return {observedAt:now,usageKnown:valid,windows:valid?windows.map(w=>({usedPercent:w.usedPercent,windowDurationMins:w.windowDurationMins,resetsAt:Number.isSafeInteger(w.resetsAt)?w.resetsAt:null})):[],ordinaryUsageAllowed:r?.ordinaryUsageAllowed===true?true:r?.ordinaryUsageAllowed===false?false:null,zeroCreditVerified:zeroCredit,exhausted:!!exhausted,additionalSpendAuthorizedKrw:0,executionAuthorized:false,modelCalled:false};
}
export async function readCodexUsage(){
 if(process.platform!=='win32')throw Error('Windows only');
 const base=process.env.LOCALAPPDATA,roam=process.env.APPDATA;
 if(!base||!roam)throw Error('profile unavailable');
 const home=join(base,'GUINYOON-Codex-V1'),cfg=join(home,'config.toml'),cli=join(roam,'npm','node_modules','@openai','codex','bin','codex.js');
 const expected='forced_login_method = "chatgpt"\ncli_auth_credentials_store = "file"\napproval_policy = "never"\nsandbox_mode = "read-only"';
 if(!plain(home,true)||!plain(cfg,false)||lstatSync(cfg).size>2048||readFileSync(cfg,'utf8').trim().replace(/\r\n/g,'\n')!==expected||!plain(cli,false))throw Error('unexpected profile or CLI');
 const root=resolve('.enterprise-staging'),marker=join(root,'GUINYOON-V1-STAGING');
 if(!plain(root,true)||!plain(marker,false)||lstatSync(marker).size>64||readFileSync(marker,'utf8').trim()!=='guinyoon-v1-staging-v1')throw Error('staging required');
 const cwd=mkdtempSync(join(root,'codex-usage-'));
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(systemroot|windir|temp|tmp|userprofile|localappdata|appdata|path|comspec|pathext|home)$/i.test(k)));
 env.CODEX_HOME=home;
 return new Promise((ok,fail)=>{
  const child=spawn(process.execPath,[cli,'app-server','--listen','stdio://'],{cwd,env,windowsHide:true,stdio:['pipe','pipe','pipe']});
  let state=0,bytes=0,stderr=0,finished=false;
  const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
  const timer=setTimeout(()=>finish(Error('usage timeout')),18000);
  function finish(e,r){if(finished)return;finished=true;clearTimeout(timer);lines.close();child.stdin.destroy();child.kill();e?fail(e):ok(r);}
  function send(v){child.stdin.write(JSON.stringify(v)+'\n');}
  child.on('error',()=>finish(Error('CLI unavailable')));child.on('close',()=>finish(Error('CLI closed before result')));
  child.stdin.on('error',()=>finish(Error('CLI input failed')));
  child.stderr.on('data',b=>{stderr+=b.length;if(stderr>65536)finish(Error('stderr limit'));});
  child.stdout.on('data',b=>{bytes+=b.length;if(bytes>262144)finish(Error('stdout limit'));});
  lines.on('line',line=>{
   if(finished)return;
   try{
    const r=JSON.parse(line);
    if(r.id===1&&state===0&&r.result&&!r.error){state=1;send({method:'initialized'});send({id:2,method:'account/read',params:{refreshToken:false}});}
    else if(r.id===2&&state===1&&r.result?.account?.type==='chatgpt'&&!r.error){state=2;send({id:3,method:'account/rateLimits/read'});}
    else if(r.id===3&&state===2&&r.result&&!r.error){finish(null,summarizeUsage(r.result));}
    else if(r.id!==undefined){finish(Error('unexpected usage response'));}
   }catch{finish(Error('invalid usage response'));}
  });
  send({id:1,method:'initialize',params:{clientInfo:{name:'guinyoon-usage-readonly',version:'0.1.0'},capabilities:{experimentalApi:false}}});
 });
}
