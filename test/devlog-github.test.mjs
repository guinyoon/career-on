import test from 'node:test';
import assert from 'node:assert/strict';
import {createPublicGitHubReader,GitHubWait,publicGitHubTarget,configuredPublicGitHub} from '../src/ext/devlog-github.mjs';
import {publicDevlogRoute} from '../src/ext/devlog-public.mjs';
import {createV1Api} from '../src/api-v1/router.mjs';
import {hashToken} from '../src/api-v1/principals.mjs';
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';

const initial=Date.parse('2026-12-04T00:00:00Z'), a='a'.repeat(40), b='b'.repeat(40);
const url='https://github.com/org/repo/pull/7';
const response=(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json',...headers}});
function fixture(){
  let now=initial,head=a,repoStatus=200,privateRepo=false,rate=false,checksCount=1,statuses=[],conclusion='success',failCi=false;
  const calls=[];
  const fetchImpl=async (target,options)=>{
    calls.push({target,options});
    assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');
    assert.ok(target.startsWith('https://api.github.com/repos/org/repo'));
    assert.ok(!Object.keys(options.headers).some(key=>/authorization|cookie/i.test(key)));
    assert.ok(options.signal instanceof AbortSignal);
    if(rate)return response({},429,{'retry-after':'120','x-ratelimit-remaining':'0','x-ratelimit-reset':String((now+300_000)/1000)});
    const path=new URL(target).pathname;
    if(path==='/repos/org/repo')return response({private:privateRepo,visibility:privateRepo?'private':'public',full_name:'org/repo'},repoStatus);
    if(path==='/repos/org/repo/pulls/7')return response({number:7,state:'open',merged:false,user:{login:'author'},
      head:{sha:head},base:{repo:{private:false,full_name:'org/repo'}},html_url:url,body:'never returned',title:'never returned',user_profile:'never returned'});
    if(path.endsWith('/status'))return failCi?response({},404):response({sha:head,total_count:statuses.length,statuses:statuses.map(state=>({state,description:'never returned'}))});
    if(path.endsWith('/check-runs'))return response({total_count:checksCount,check_runs:checksCount?[{head_sha:head,status:'completed',conclusion,
      output:{text:'never returned'}}]:[]});
    const run=/\/actions\/runs\/(\d+)$/u.exec(path);
    if(run)return response({id:Number(run[1]),head_sha:head,status:'completed',conclusion,html_url:`https://github.com/org/repo/actions/runs/${run[1]}`,
      repository:{private:false,full_name:'org/repo'},logs_url:'never followed'});
    throw Error('unexpected endpoint');
  };
  const reader=createPublicGitHubReader({fetchImpl,clock:()=>now});
  return {reader,calls,clock:()=>now,advance:ms=>{now+=ms;},set(options){
    if('head'in options)head=options.head;if('rate'in options)rate=options.rate;if('repoStatus'in options)repoStatus=options.repoStatus;
    if('privateRepo'in options)privateRepo=options.privateRepo;if('checksCount'in options)checksCount=options.checksCount;
    if('statuses'in options)statuses=options.statuses;if('conclusion'in options)conclusion=options.conclusion;
    if('failCi'in options)failCi=options.failCi;
  }};
}

test('public PR/head/CI metadata uses GET without secrets, bounded cache and SHA-pinned CI refresh',async()=>{
  const f=fixture();let result=await f.reader.read(url);
  assert.equal(result.headSha,a);assert.equal(result.authorRef,'gh:author');assert.equal(result.ci.state,'success');
  assert.equal(f.calls.length,4);assert.ok(!JSON.stringify(result).includes('never returned'));
  result=await f.reader.read(url);assert.equal(f.calls.length,4);assert.equal(result.cacheStatus,'fresh-cache');
  f.advance(31_000);f.set({head:b,statuses:['failure']});result=await f.reader.read(url);
  assert.equal(result.headSha,b);assert.equal(result.ci.state,'failure');
  assert.ok(f.calls.slice(4).filter(call=>call.target.includes('/commits/')).every(call=>call.target.includes(b)));
  assert.equal(configuredPublicGitHub({}),null);
});

test('private, redirected, malformed, noncanonical and off-domain inputs cannot produce public facts',async()=>{
  for(const candidate of ['http://github.com/org/repo/pull/7','https://evil.invalid/org/repo/pull/7',
    'https://github.com/org/repo/pull/7?secret=x','https://github.com/org/repo/pull/7#x',
    'https://token@github.com/org/repo/pull/7','https://github.com/org/repo/pull/%37','https://github.com/org/../pull/7']){
    assert.equal(publicGitHubTarget(candidate),null);const f=fixture();await assert.rejects(f.reader.read(candidate));assert.equal(f.calls.length,0);
  }
  const f=fixture();f.set({privateRepo:true});await assert.rejects(f.reader.read(url));assert.equal(f.calls.length,1);
  for(const fakeResponse of [response({},301),new Response('not json',{status:200,headers:{'Content-Type':'text/plain'}}),
    response({},200,{'Content-Length':String(1024*1024+1)})]){
    const reader=createPublicGitHubReader({fetchImpl:async()=>fakeResponse});await assert.rejects(reader.read(url));
  }
});

test('429/reset gives marked historical cache or wait, never spins, and explicit 404 purges old public facts',async()=>{
  const f=fixture();await f.reader.read(url);f.advance(31_000);f.set({rate:true});
  const result=await f.reader.read(url);assert.equal(result.cacheStatus,'stale-cache');assert.equal(result.ci.cacheStatus,'stale-cache');
  assert.equal(result.asOf,new Date(initial).toISOString());assert.equal(result.retryAt,f.clock()+300_000);
  const count=f.calls.length;await f.reader.read(url);assert.equal(f.calls.length,count);
  await assert.rejects(f.reader.read('https://github.com/org/repo/pull/8'),error=>error instanceof GitHubWait);
  f.advance(601_000);await assert.rejects(f.reader.read(url),error=>error instanceof GitHubWait);
  const g=fixture();await g.reader.read(url);g.advance(31_000);g.set({repoStatus:404});await assert.rejects(g.reader.read(url));
  g.set({rate:true});await assert.rejects(g.reader.read(url),error=>error instanceof GitHubWait);
});

test('local hourly cap includes repository and CI requests and never falls back to an authenticated API',async()=>{
  const f=fixture();
  for(let i=1;i<=59;i++)await f.reader.read(`https://github.com/org/repo/actions/runs/${i}`);
  assert.equal(f.calls.length,60);
  await assert.rejects(f.reader.read('https://github.com/org/repo/actions/runs/60'),error=>error instanceof GitHubWait&&error.retryAt===initial+3600_000);
  assert.equal(f.calls.length,60);
  f.advance(3600_000);await f.reader.read('https://github.com/org/repo/actions/runs/60');assert.equal(f.calls.length,62);
});

test('concurrent identical reads coalesce; incomplete CI or no CI is unknown, not success',async()=>{
  const f=fixture();await Promise.all(Array.from({length:5},()=>f.reader.read(url)));assert.equal(f.calls.length,4);
  const g=fixture();g.set({checksCount:101});let result=await g.reader.read(url);assert.equal(result.ci.complete,false);assert.equal(result.ci.state,'unknown');
  const h=fixture();h.set({checksCount:0});result=await h.reader.read(url);assert.equal(result.ci.state,'unknown');
  const i=fixture();i.set({conclusion:'neutral'});result=await i.reader.read(url);assert.equal(result.ci.state,'neutral');
});

const context={body:{intent:'devlog.pr_summary'}};
const baseResult=()=>({status:200,headers:{'Cache-Control':'no-store'},body:{schemaVersion:1,intent:'devlog.pr_summary',speech:'template',generatedWithAi:false,
  data:{projectId:'PRJ-1',records:[{activityId:'a',digest:'d',url,kind:'pr',source:'github',repo:'org/repo'}],facts:{count:1}}}});
test('public wrapper authorizes before reads, reauthorizes afterwards, and labels rate/cache/outage honestly',async()=>{
  let authorizations=0,network=0;
  const base={readBody:true,handler(){authorizations++;return baseResult();}};
  const github={async read(){network++;return {headSha:a,authorRef:'gh:author',state:'open',ci:{state:'waiting',cacheStatus:'waiting'},
    asOf:new Date(initial).toISOString(),cacheStatus:'stale-cache',retryAt:initial+60_000};}};
  const route=publicDevlogRoute(base,github,{clock:()=>initial});const result=await route.handler(context);
  assert.equal(authorizations,2);assert.equal(network,1);assert.ok(result.body.speech.includes('이전 공개 확인 캐시'));
  assert.equal(result.body.data.records[0].headSha,a);assert.equal(result.body.generatedWithAi,false);
  const denied=publicDevlogRoute({handler(){throw Error('denied');}},github);
  await assert.rejects(denied.handler(context),/denied/);assert.equal(network,1);
  let n=0;
  const revoked=publicDevlogRoute({handler(){if(n++)throw Error('revoked');return baseResult();}},github);
  await assert.rejects(revoked.handler(context),/revoked/);
  for(const error of [new GitHubWait(initial+60_000),new Error('synthetic outage')]){
    const r=await publicDevlogRoute(base,{async read(){throw error;}}).handler(context);
    assert.ok(r.body.speech.includes(error instanceof GitHubWait?'대기 중':'확인하지 못했어요'));
  }
});

test('CI endpoint failure preserves proven PR facts and does not purge the public repository/PR cache',async()=>{
  const f=fixture();f.set({failCi:true});let result=await f.reader.read(url);
  assert.equal(result.headSha,a);assert.equal(result.state,'open');assert.equal(result.ci.state,'unknown');
  assert.equal(result.ci.cacheStatus,'unavailable');result=await f.reader.read(url);
  assert.equal(result.authorRef,'gh:author');
  assert.equal(f.calls.filter(call=>new URL(call.target).pathname==='/repos/org/repo').length,1);
  assert.equal(f.calls.filter(call=>call.target.endsWith('/pulls/7')).length,1);
});

test('a coalesced caller respects its own deadline without cancelling the first request',async()=>{
  let release,calls=0;
  const firstResponse=new Promise(resolve=>{release=resolve;});
  const reader=createPublicGitHubReader({clock:()=>initial,fetchImpl:async(target,options)=>{
    calls++;assert.equal(options.signal.aborted,false);
    if(target.endsWith('/repos/org/repo'))return firstResponse;
    return response({id:1,head_sha:a,status:'completed',conclusion:'success',
      repository:{private:false,full_name:'org/repo'},html_url:'https://github.com/org/repo/actions/runs/1'});
  }});
  const first=reader.read('https://github.com/org/repo/actions/runs/1',{deadline:initial+1000});
  await assert.rejects(reader.read('https://github.com/org/repo/actions/runs/1',{deadline:initial+5}),error=>error instanceof GitHubWait);
  release(response({private:false,visibility:'public',full_name:'org/repo'}));
  assert.equal((await first).status,'completed');assert.equal(calls,2);
});

test('CI and PR timestamps remain separate, and mismatched provenance never reaches GitHub',async()=>{
  const base={handler:baseResult};let calls=0;
  const reader={async read(){calls++;return {headSha:a,state:'open',authorRef:'gh:author',asOf:new Date(initial+31_000).toISOString(),cacheStatus:'live',
    ci:{state:'success',cacheStatus:'stale-cache',asOf:new Date(initial).toISOString()},retryAt:initial+60_000};}};
  const result=await publicDevlogRoute(base,reader).handler(context);
  assert.ok(result.body.speech.includes('PR 확인 시각 '+new Date(initial+31_000).toISOString()));
  assert.ok(result.body.speech.includes('CI 확인 시각 '+new Date(initial).toISOString()+'의 이전 캐시'));
  const mismatch={handler(){const value=baseResult();value.body.data.records[0].repo='other/repo';return value;}};
  const rejected=await publicDevlogRoute(mismatch,reader).handler(context);
  assert.equal(calls,1);assert.equal(rejected.body.data.github.unavailable,1);
});

test('authenticated read-only HTTP POST awaits public facts without replay; invalid auth/scope/PII stays blocked',async t=>{
  let calls=0;
  const token=randomBytes(32).toString('base64url'),other=randomBytes(32).toString('base64url');
  const base={method:'POST',path:/^\/v1\/ext\/devlog$/u,scope:'activity:read',readBody:true,
    handler(context){assert.equal(context.principal.id,'jebris');assert.equal(context.body.intent,'devlog.pr_summary');return baseResult();}};
  const reader={async read(){calls++;await Promise.resolve();return {headSha:a,authorRef:'gh:author',state:'open',
    ci:{state:'success',asOf:new Date(initial).toISOString(),cacheStatus:'verified'},
    asOf:new Date(initial).toISOString(),cacheStatus:'live'};}};
  const api=createV1Api({principalsConfig:JSON.stringify([
    {id:'jebris',scopes:['activity:read'],tokenSha256:hashToken(token)},
    {id:'discord',scopes:['team:read'],tokenSha256:hashToken(other)}]),extraRoutes:[publicDevlogRoute(base,reader)]});
  const server=createServer(api.handle);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const endpoint='http://127.0.0.1:'+server.address().port+'/v1/ext/devlog';
  const request=(auth=token,extra={})=>fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth},
    body:JSON.stringify({schemaVersion:1,intent:'devlog.pr_summary',userRef:'usr_fixture-user',slots:{},locale:'ko-KR',outputs:['voice'],...extra})});
  const first=await request();assert.equal(first.status,200);assert.equal(first.headers.get('idempotent-replayed'),null);
  assert.equal((await first.json()).data.records[0].headSha,a);assert.equal(calls,1);
  assert.equal((await request('bad')).status,401);assert.equal((await request(other)).status,403);
  assert.equal((await request(token,{utterance:'private speech'})).status,422);
  assert.equal(calls,1);
});

test('many verified records keep all structured facts and explicitly limit spoken detail to three',async()=>{
  const base={handler(){const value=baseResult();value.body.data.records=Array.from({length:10},(_,i)=>({
    ...value.body.data.records[0],activityId:'record-'+i,url:'https://github.com/org/repo/pull/'+(i+1)}));return value;}};
  const reader={async read(){return {headSha:a,authorRef:'gh:author',state:'open',asOf:new Date(initial).toISOString(),cacheStatus:'fresh-cache',
    ci:{state:'success',asOf:new Date(initial).toISOString(),cacheStatus:'verified'}};}};
  const result=await publicDevlogRoute(base,reader).handler(context);
  assert.equal(result.body.data.records.length,10);assert.ok(result.body.data.records.every(record=>record.headSha===a));
  assert.ok(result.body.speech.includes('추가 7건'));assert.ok(result.body.speech.includes('앞 3건'));
  assert.ok(result.body.speech.length<1300);
});
