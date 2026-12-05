import {openActivitySource} from './activity-source.mjs';
import {activityRoutes} from './activity-routes.mjs';
import {devlogRoutes} from './ext/devlog.mjs';
import {configuredPublicGitHub} from './ext/devlog-github.mjs';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Store,DomainError } from './store.mjs';
import { WorkStore } from './work.mjs';
import { Ops } from './ops.mjs';
import { Staff } from './staff.mjs';
import { Quality } from './quality.mjs';
import { People } from './people.mjs';
import { Providers } from './providers.mjs';
import { ProviderReadiness } from './provider-readiness.mjs';
import { Resources } from './resources.mjs';
import { Management } from './management.mjs';
import { Coordination } from './coordination.mjs';
import { Academy } from './academy.mjs';
import { Knowledge,ResultRetrospectives,RetrospectiveKnowledgeStore } from './knowledge.mjs';
import { ResultTrackingStore } from './result-tracking.mjs';
import { Finance } from './finance.mjs';
import { Business } from './business.mjs';
import { Creative } from './creative.mjs';
import { LocalTools } from './local-tools.mjs';
import { ReviewInbox } from './pipeline.mjs';
import { Professional } from './professional.mjs';
import { Evidence } from './evidence.mjs';
import { Revalidation } from './revalidation.mjs';
import { Dependencies } from './dependencies.mjs';
import { CompanyReadiness } from './company-readiness.mjs';
import { ResearchExecution } from './research-execution.mjs';
import { SpecialistPractice } from './specialist-practice.mjs';
import { ContestGatekeeperPractice } from './contest-gatekeeper-practice.mjs';
import { Consultation } from './consultation.mjs';
import { Improvement } from './improvement.mjs';
import { Reconciliation } from './reconciliation.mjs';
import { ContestWorkflow,contestCalendarProjection } from './contest-workflow.mjs';
import { DevelopmentWorkflow } from './development-workflow.mjs';
import { CompanyCommunication } from './company-communication.mjs';
import { AgentAccounts } from './agent-accounts.mjs';
import { AIAssignments } from './ai-assignments.mjs';
import { GPTHandoffs } from './gpt-handoffs.mjs';
import { SpecialInstructions } from './special-instructions.mjs';
import { prepareAccount,accountStatus,readContainerUsage,destroyAccountProfile } from './codex-container-account.mjs';
import { createV1Api,isV1Path } from './api-v1/router.mjs';
import { candidateSourceFromEnv } from './api-v1/candidates.mjs';
import { AiUsageLedger,aiUsageGate } from './ai-usage.mjs';
import { IcsFeedStore,opportunityCalendarSourceFromEnv } from './notify/ics-feeds.mjs';
import { openPreparationSource,PREPARATION_DIR_ENV,PREPARATION_WORKSPACE_ENV } from './api-v1/preparation-source.mjs';
import { bindPreparationWork } from './preparation-work.mjs';
import { attachDiscordWebhookWorker } from './notify/webhook-discord.mjs';
import { eventLogSource } from './api-v1/events.mjs';
const page=readFileSync(new URL('../web/index.html',import.meta.url));
const script=readFileSync(new URL('../web/calendar.js',import.meta.url));
const workScript=readFileSync(new URL('../web/work.js',import.meta.url));
const opsScript=readFileSync(new URL('../web/ops.js',import.meta.url));
const css=readFileSync(new URL('../web/style.css',import.meta.url));
const companyPage=readFileSync(new URL('../web/company.html',import.meta.url));
const companyScript=readFileSync(new URL('../web/company.js',import.meta.url));
const companyCss=readFileSync(new URL('../web/company.css',import.meta.url));
const academyPage=readFileSync(new URL('../web/academy-operations.html',import.meta.url));
const academyScript=readFileSync(new URL('../web/academy-operations.js',import.meta.url));
const academyCss=readFileSync(new URL('../web/academy-operations.css',import.meta.url));
const messengerPage=readFileSync(new URL('../web/messenger.html',import.meta.url));
const messengerScript=readFileSync(new URL('../web/messenger.js',import.meta.url));
const gptWorkbenchScript=readFileSync(new URL('../web/gpt-workbench.js',import.meta.url));
const reviewerPage=readFileSync(new URL('../web/reviewer.html',import.meta.url));
const reviewerScript=readFileSync(new URL('../web/reviewer.js',import.meta.url));
const reviewerCss=readFileSync(new URL('../web/reviewer.css',import.meta.url));
const commandPage=readFileSync(new URL('../web/command.html',import.meta.url));
const commandScript=readFileSync(new URL('../web/command.js',import.meta.url));
const commandCss=readFileSync(new URL('../web/command.css',import.meta.url));
const messengerCss=readFileSync(new URL('../web/messenger.css',import.meta.url));
const limit=16384;
async function json(req) {
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??'')) throw new DomainError(415,'JSON required');
  let size=0,parts=[];
  for await(const b of req){size+=b.length;if(size>limit) throw new DomainError(413,'request too large');parts.push(b);}
  try{return JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{throw new DomainError(400,'invalid JSON');}
}
export function makeServer(store,{clock=()=>Date.now(),researchFetcher=fetch,inspectionRoot=null,repositoryRoot=null,optimizationWatch=null,optimizationWorkspace=null,codexRuntime={prepareAccount,accountStatus,readContainerUsage,destroyAccountProfile},v1={},aiUsage=null,preparationWork=null,discordWebhook=null,retrospective=null}={}){
  // retrospective (F-5): {results: ResultTrackingStore, knowledge: RetrospectiveKnowledgeStore, ledger?} backing
  // /api/knowledge/retrospective* and /api/academy/material-candidates. Null answers 503 after the scope check.
  // /v1 is the external client API; it has its own principals and never reaches the /api token path.
  // The candidate ledger (P1-D2) answers 503 unless CAREERON_V1_CANDIDATE_WORKSPACE names its workspace.
  // db: durable Idempotency-Key replay and the event feed (schema V15, P0-12/P0-11).
  // aiUsage (P4-C): an AiUsageLedger backing /v1/ai-usage, the finance report's `aiUsage` and server.aiUsage
  // (canSpend/onUsage for a backend AI adapter). Null keeps all three fail closed (503 / null / canSpend false).
  if(aiUsage!==null&&!(aiUsage instanceof AiUsageLedger))throw new TypeError('aiUsage must be an AiUsageLedger or null');
  const work=new WorkStore(store),ops=new Ops(store,{clock}),staff=new Staff(store),quality=new Quality(store,{clock,inspectionRoot,repositoryRoot}),people=new People(store,{clock}),providers=new Providers(store,{clock}),readiness=new ProviderReadiness(store,{clock}),resources=new Resources(store,{clock}),management=new Management(store,{clock}),coordination=new Coordination(store,{clock}),academy=new Academy(store,{clock}),knowledge=new Knowledge(store,{clock}),retrospectives=new ResultRetrospectives(store,{...(retrospective??{}),clock}),finance=new Finance(store,{clock,aiUsage}),business=new Business(store,{clock}),creative=new Creative(store,{clock}),localTools=new LocalTools(store,{clock}),reviewInbox=new ReviewInbox(store),professional=new Professional(store),evidence=new Evidence(store,{clock}),revalidation=new Revalidation(store,{clock}),dependencies=new Dependencies(store,{clock}),companyReadiness=new CompanyReadiness(store,{clock}),research=new ResearchExecution(store,{clock,fetcher:researchFetcher}),specialist=new SpecialistPractice(store,{clock}),gatekeeperPractice=new ContestGatekeeperPractice(store,{clock}),consultation=new Consultation(store,{clock}),improvement=new Improvement(store,{clock}),reconciliation=new Reconciliation(store,{clock}),contestWorkflow=new ContestWorkflow(store,{clock}),developmentWorkflow=new DevelopmentWorkflow(store,{clock}),chat=new CompanyCommunication(store,{clock}),agentAccounts=new AgentAccounts(store,{clock}),aiAssignments=new AIAssignments(store,{clock}),gptHandoffs=new GPTHandoffs(store,{clock}),specialInstructions=new SpecialInstructions(store,{clock});
  const v1Env=v1.env??process.env;
  if(v1.preparation===undefined&&v1.opportunities!==undefined&&v1Env[PREPARATION_DIR_ENV]?.trim()) {
    throw new Error('preparation and opportunity lookup must use the same opportunity source');
  }
  if(preparationWork&&(v1.preparation!==undefined||!v1Env[PREPARATION_DIR_ENV]?.trim())) {
    throw new Error('preparation work requires the dedicated preparation source');
  }
  const boundPreparationWork=preparationWork
    ? bindPreparationWork(store,work,v1Env[PREPARATION_WORKSPACE_ENV]?.trim(),preparationWork) : undefined;
  const eventsDb=Object.hasOwn(v1,'db') ? v1.db : store.db;
  const discordEvents=discordWebhook && v1.events===undefined && eventsDb
    ? eventLogSource(eventsDb,{clock:v1.clock??clock}) : v1.events;
  const preparation=v1.preparation===undefined ? openPreparationSource(v1Env,{
    clock,preparationWork:boundPreparationWork,decisionEvents:discordWebhook?.includeDecisions?discordEvents:undefined,
  }) : null;
  let v1Api;
  let activitySource;
  try {
    activitySource=openActivitySource(v1Env,{clock:v1.clock??clock});
    const activity=activityRoutes({
      source:activitySource,projectsDb:store.db,
      grants:v1Env.CAREERON_V1_ACTIVITY_PROJECT_GRANTS,
      portfolioActorGrants:v1Env.CAREERON_V1_PORTFOLIO_ACTOR_GRANTS,actorGrants:v1Env.CAREERON_V1_ACTIVITY_SCRUM_ACTOR_GRANTS,clock:v1.clock??clock,
      principalsConfig:v1.principalsConfig===undefined?v1Env.CAREERON_V1_PRINCIPALS:v1.principalsConfig,
      extensionManifests:v1.extensionManifests===undefined?v1Env.CAREERON_V1_EXTENSION_MANIFESTS:v1.extensionManifests,
    });
    v1Api=createV1Api({clock,db:store.db,candidates:candidateSourceFromEnv(store.db,v1Env,{clock}),
      aiUsage,...v1, extraRoutes:[...(v1.extraRoutes??[]),...activity,
        ...devlogRoutes({activity,db:store.db,activityDb:activitySource?.ledger.db,env:v1Env,clock:v1.clock??clock,
          github:configuredPublicGitHub(v1Env),
          principalsConfig:v1.principalsConfig===undefined?v1Env.CAREERON_V1_PRINCIPALS:v1.principalsConfig,
          extensionManifests:v1.extensionManifests===undefined?v1Env.CAREERON_V1_EXTENSION_MANIFESTS:v1.extensionManifests})], opportunities:v1.opportunities??preparation?.opportunities,
      preparation:v1.preparation??preparation?.ledger,
      ...(discordWebhook ? {events:discordEvents} : {})});
  } catch(error) {
    activitySource?.close();
    preparation?.close();
    throw error;
  }
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    res.setHeader('Referrer-Policy','no-referrer');
    if(isV1Path(req.url))return v1Api.handle(req,res);
    const reply=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
    try{
      // Only loopback clients and matching Origin may use this pilot.
      if(!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host??'')) throw new DomainError(403,'local host required');
      if(req.headers.origin&&req.headers.origin!=='http://'+req.headers.host) throw new DomainError(403,'origin forbidden');
      const u=new URL(req.url,'http://'+req.headers.host);
      const staticAssets={'/command':[commandPage,'text/html; charset=utf-8'],'/command.js':[commandScript,'text/javascript; charset=utf-8'],'/command.css':[commandCss,'text/css; charset=utf-8'],'/academy':[academyPage,'text/html; charset=utf-8'],'/academy-operations.js':[academyScript,'text/javascript; charset=utf-8'],'/academy-operations.css':[academyCss,'text/css; charset=utf-8'],'/messenger':[messengerPage,'text/html; charset=utf-8'],'/messenger.js':[messengerScript,'text/javascript; charset=utf-8'],'/gpt-workbench.js':[gptWorkbenchScript,'text/javascript; charset=utf-8'],'/gpt-result-import.mjs':[readFileSync(new URL('../web/gpt-result-import.mjs',import.meta.url)),'text/javascript; charset=utf-8'],'/reviewer':[reviewerPage,'text/html; charset=utf-8'],'/reviewer.js':[reviewerScript,'text/javascript; charset=utf-8'],'/reviewer.css':[reviewerCss,'text/css; charset=utf-8'],'/messenger.css':[messengerCss,'text/css; charset=utf-8'],'/company':[companyPage,'text/html; charset=utf-8'],'/company.js':[companyScript,'text/javascript; charset=utf-8'],'/company.css':[companyCss,'text/css; charset=utf-8'],'/':[page,'text/html; charset=utf-8'],'/calendar.js':[script,'text/javascript; charset=utf-8'],'/style.css':[css,'text/css; charset=utf-8'],'/work.js':[workScript,'text/javascript; charset=utf-8'],'/ops.js':[opsScript,'text/javascript; charset=utf-8']};
      if(req.method==='GET'&&Object.hasOwn(staticAssets,u.pathname)){
        const [body,type]=staticAssets[u.pathname];res.writeHead(200,{'Content-Type':type});res.end(body);return;
      }
      const token=/^Bearer ([A-Za-z0-9_-]+)$/.exec(req.headers.authorization??'')?.[1];
      const p=store.authenticate(token);
      if(req.method==='GET'&&u.pathname==='/api/chat/channels')return reply(200,{channels:chat.listChannels(p)});
      if(req.method==='POST'&&u.pathname==='/api/chat/channels')return reply(201,chat.createChannel(p,await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/chat/people')return reply(200,chat.listPeople(p));
      const chatRead=/^\/api\/chat\/channels\/(CH-[0-9a-f-]{36})\/messages\/(MSG-[0-9a-f-]{36})\/read$/.exec(u.pathname);
      if(chatRead&&req.method==='POST')return reply(200,chat.markRead(p,chatRead[1],chatRead[2]));
      const chatMessages=/^\/api\/chat\/channels\/(CH-[0-9a-f-]{36})\/messages$/.exec(u.pathname);
      if(chatMessages&&req.method==='GET'){
        const rawLimit=u.searchParams.get('limit'),limit=rawLimit===null?50:Number(rawLimit),rawAt=u.searchParams.get('beforeAt'),beforeId=u.searchParams.get('beforeId');
        if((rawAt===null)!==(beforeId===null))throw new DomainError(400,'compound message cursor required');
        const before=rawAt===null?null:{createdAt:Number(rawAt),id:beforeId};
        const messages=chat.listMessages(p,chatMessages[1],{limit,before});
        return reply(200,{messages,nextCursor:messages.length===limit?{createdAt:messages[0].createdAt,id:messages[0].id}:null});
      }
      if(chatMessages&&req.method==='POST')return reply(201,chat.postMessage(p,chatMessages[1],await json(req)));
      const chatMembers=/^\/api\/chat\/channels\/(CH-[0-9a-f-]{36})\/members$/.exec(u.pathname);
      if(chatMembers&&req.method==='POST')return reply(200,chat.addMembers(p,chatMembers[1],await json(req)));
      const chatMemberRevoke=/^\/api\/chat\/channels\/(CH-[0-9a-f-]{36})\/members\/([A-Za-z0-9_-]{1,80})\/revoke$/.exec(u.pathname);
      if(chatMemberRevoke&&req.method==='POST')return reply(200,chat.revokeMember(p,chatMemberRevoke[1],chatMemberRevoke[2]));
      const chatArchive=/^\/api\/chat\/channels\/(CH-[0-9a-f-]{36})\/archive$/.exec(u.pathname);
      if(chatArchive&&req.method==='POST')return reply(200,chat.archive(p,chatArchive[1]));
      if(req.method==='GET'&&u.pathname.startsWith('/api/ai-assignments/')&&u.pathname.endsWith('/audit')){
        const employeeId=u.pathname.slice('/api/ai-assignments/'.length,-'/audit'.length);
        if(/^[A-Za-z0-9_-]{1,80}$/.test(employeeId))return reply(200,{history:aiAssignments.history(p,employeeId)});
      }
      if(req.method==='GET'&&u.pathname==='/api/ai-assignments')return reply(200,{assignments:aiAssignments.list(p)});
      if(req.method==='POST'&&u.pathname==='/api/ai-assignments')return reply(200,aiAssignments.set(p,await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/gpt-handoffs')return reply(200,{handoffs:gptHandoffs.list(p)});
      if(req.method==='POST'&&u.pathname==='/api/gpt-handoffs')return reply(201,gptHandoffs.create(p,await json(req)));
      if(req.method==='GET'&&u.pathname.startsWith('/api/gpt-handoffs/')&&u.pathname.endsWith('/audit')){
        const handoffAuditId=u.pathname.slice('/api/gpt-handoffs/'.length,-'/audit'.length);
        if(/^GHT-[0-9a-f-]{36}$/.test(handoffAuditId))return reply(200,{history:gptHandoffs.auditHistory(p,handoffAuditId)});
      }
      const gptHandoff=/^\/api\/gpt-handoffs\/(GHT-[0-9a-f-]{36})(?:\/(result|review|approve))?$/.exec(u.pathname);
      if(gptHandoff&&req.method==='GET'&&!gptHandoff[2])return reply(200,gptHandoffs.inspect(p,gptHandoff[1]));
      if(gptHandoff&&req.method==='POST'&&gptHandoff[2]){const body=await json(req);return reply(200,gptHandoff[2]==='result'?gptHandoffs.submit(p,gptHandoff[1],body):gptHandoff[2]==='review'?gptHandoffs.review(p,gptHandoff[1],body):gptHandoffs.approve(p,gptHandoff[1],body));}
      if(req.method==='GET'&&u.pathname==='/api/agent-accounts')return reply(200,{accounts:agentAccounts.list(p)});
      if(req.method==='GET'&&u.pathname==='/api/special-instructions')return reply(200,{instructions:specialInstructions.list(p)});
      if(req.method==='POST'&&u.pathname==='/api/special-instructions')return reply(201,specialInstructions.submit(p,await json(req)));
      const specialInstructionAudit=/^\/api\/special-instructions\/(SI-[0-9a-f-]{36})\/audit$/.exec(u.pathname);
      if(req.method==='GET'&&specialInstructionAudit)return reply(200,{history:specialInstructions.history(p,specialInstructionAudit[1])});
      const specialInstructionReconcile=/^\/api\/special-instructions\/(SI-[0-9a-f-]{36})\/reconcile$/.exec(u.pathname);
      if(req.method==='POST'&&specialInstructionReconcile)return reply(200,specialInstructions.reconcile(p,specialInstructionReconcile[1]));
      const specialInstruction=/^\/api\/special-instructions\/(SI-[0-9a-f-]{36})$/.exec(u.pathname);
      if(req.method==='GET'&&specialInstruction)return reply(200,specialInstructions.inspect(p,specialInstruction[1]));
      if(req.method==='POST'&&u.pathname==='/api/agent-accounts')return reply(201,agentAccounts.register(p,await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/agent-accounts/activity')return reply(200,{activity:agentAccounts.activity(p,u.searchParams.get('employeeId'))});
      const cliAccount=/^\/api\/agent-accounts\/(PAC-[0-9a-f-]{36})\/cli-(status|usage|disconnect)$/.exec(u.pathname);
      if(cliAccount&&req.method==='POST'){
        store.require(p,'agent-account:manage');
        const account=agentAccounts.list(p).find(x=>x.id===cliAccount[1]);
        if(!account)throw new DomainError(404,'provider account not found');
        if(account.provider!=='codex'||!['oauth','cli_session_reference'].includes(account.authMethod))throw new DomainError(409,'Codex CLI session is not configured');
        const profileId=account.employeeId;
        if(cliAccount[2]==='status'){
          const observation=await codexRuntime.prepareAccount({profileId});
          const synced=agentAccounts.observeCliSession(p,account.id,{employeeId:account.employeeId,profileId,profilePrepared:true,authenticated:observation.chatgptLogin,accountType:observation.chatgptLogin?'chatgpt':null});
          return reply(200,{account:synced,modelCalled:false,executionAuthorized:false});
        }
        if(cliAccount[2]==='usage'){
          const observation=await codexRuntime.accountStatus({profileId});
          if(!observation.chatgptLogin)throw new DomainError(409,'interactive Codex login required');
          return reply(200,{usage:await codexRuntime.readContainerUsage({profileId}),modelCalled:false,executionAuthorized:false});
        }
        const result=await codexRuntime.destroyAccountProfile({profileId});
        const synced=agentAccounts.disconnectCliSession(p,account.id,{employeeId:account.employeeId,profileId,profileDestroyed:true});
        return reply(200,{account:synced,profile:result,modelCalled:false,executionAuthorized:false});
      }
      const agentAccount=/^\/api\/agent-accounts\/(PAC-[0-9a-f-]{36})\/(revoke|activity)$/.exec(u.pathname);
      if(agentAccount&&req.method==='POST')return reply(200,agentAccount[2]==='revoke'?agentAccounts.revoke(p,agentAccount[1]):agentAccounts.recordActivity(p,agentAccount[1],await json(req)));
      if(req.method==='POST'&&u.pathname==='/api/creative/brief')return reply(201,creative.configure(p,await json(req)));
      const creativeArtifact=/^\/api\/creative\/artifacts\/([A-Za-z0-9_-]{1,80})$/.exec(u.pathname);
      if(creativeArtifact&&req.method==='GET')return reply(200,creative.inspect(p,creativeArtifact[1]));
      if(creativeArtifact&&req.method==='POST')return reply(200,creative.review(p,creativeArtifact[1],await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/research/jobs')return reply(200,research.list(p));
      if(req.method==='POST'&&u.pathname==='/api/research/jobs')return reply(201,research.plan(p,await json(req)));
      if(req.method==='POST'&&u.pathname==='/api/research/execute-next')return reply(200,await research.executeNext(p));
      const researchJob=/^\/api\/research\/jobs\/([A-Za-z0-9_-]{1,80})(?:\/(approve|adopt))?$/.exec(u.pathname);
      if(req.method==='GET'&&researchJob&&!researchJob[2])return reply(200,research.inspect(p,researchJob[1]));
      if(req.method==='POST'&&researchJob?.[2])return reply(200,researchJob[2]==='approve'?research.approve(p,researchJob[1],await json(req)):research.adopt(p,researchJob[1]));
      if(req.method==='GET'&&u.pathname==='/api/business/signals')return reply(200,{signals:business.signals(p)});
      if(req.method==='POST'&&u.pathname==='/api/business/signals/from-evidence')return reply(201,business.signalFromEvidence(p,await json(req)));
      if(req.method==='POST'&&u.pathname==='/api/business/signals')return reply(201,business.signal(p,await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/business/hypotheses')return reply(200,{hypotheses:business.list(p)});
      if(req.method==='POST'&&u.pathname==='/api/business/hypotheses')return reply(201,business.propose(p,await json(req)));
      const biz=/^\/api\/business\/hypotheses\/([A-Za-z0-9_-]{1,80})\/(review|approve)$/.exec(u.pathname);
      if(req.method==='POST'&&biz)return reply(200,biz[2]==='review'?business.review(p,biz[1],await json(req)):business.approve(p,biz[1],await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/finance/report')return reply(200,finance.report(p));
      if(req.method==='POST'&&u.pathname==='/api/finance/entries')return reply(201,finance.record(p,await json(req)));
      const finReview=/^\/api\/finance\/entries\/([A-Za-z0-9_-]{1,80})\/review$/.exec(u.pathname);
      if(req.method==='POST'&&finReview)return reply(200,finance.review(p,finReview[1],await json(req)));
      if(req.method==='POST'&&u.pathname==='/api/rewards/pool')return reply(201,finance.proposePool(p,await json(req)));
      if(req.method==='POST'&&u.pathname==='/api/rewards/approve')return reply(200,finance.approvePool(p,await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/performance')return reply(200,finance.performance(p));
      if(req.method==='GET'&&u.pathname==='/api/knowledge/report')return reply(200,knowledge.report(p));
      if(req.method==='GET'&&u.pathname==='/api/knowledge')return reply(200,{records:knowledge.list(p,u.searchParams.get('projectId'))});
      if(req.method==='GET'&&u.pathname==='/api/knowledge/retrospectives')return reply(200,retrospectives.list(p));
      if(req.method==='POST'&&u.pathname==='/api/knowledge/retrospectives')return reply(201,retrospectives.capture(p,await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/knowledge/retrospective')return reply(200,retrospectives.get(p,u.searchParams.get('opportunityId')));
      if(req.method==='GET'&&u.pathname==='/api/academy/material-candidates')return reply(200,retrospectives.academyCandidates(p));
      const quarantine=/^\/api\/knowledge\/([A-Za-z0-9_-]{1,80})\/quarantine$/.exec(u.pathname);
      if(req.method==='POST'&&quarantine)return reply(200,knowledge.quarantine(p,quarantine[1],await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/evidence')return reply(200,{sources:evidence.list(p,u.searchParams.get('projectId'))});
      if(req.method==='POST'&&u.pathname==='/api/evidence')return reply(201,evidence.record(p,await json(req)));
      if(req.method==='POST'&&u.pathname==='/api/evidence/grants')return reply(201,evidence.grant(p,await json(req)));
      const sourceRoute=/^\/api\/evidence\/([A-Za-z0-9_-]{1,80})(?:\/(review|quarantine))?$/.exec(u.pathname);
      if(req.method==='GET'&&sourceRoute&&!sourceRoute[2])return reply(200,evidence.inspect(p,sourceRoute[1]));
      if(req.method==='POST'&&sourceRoute?.[2])return reply(200,sourceRoute[2]==='review'?evidence.review(p,sourceRoute[1],await json(req)):evidence.quarantine(p,sourceRoute[1],await json(req)));
      const sourceGrant=/^\/api\/evidence\/grants\/([A-Za-z0-9_-]{1,80})\/revoke$/.exec(u.pathname);
      if(req.method==='POST'&&sourceGrant)return reply(200,evidence.revoke(p,sourceGrant[1]));
      const runSearch=/^\/api\/runs\/([A-Za-z0-9_-]{1,80})\/search$/.exec(u.pathname);
      if(req.method==='POST'&&runSearch)return reply(200,evidence.searchForRun(p,runSearch[1],await json(req)));
      const runSources=/^\/api\/runs\/([A-Za-z0-9_-]{1,80})\/sources$/.exec(u.pathname);
      if(req.method==='POST'&&runSources)return reply(200,evidence.forRun(p,runSources[1],await json(req)));
      const developmentRoute=/^\/api\/development-workflow\/([A-Za-z0-9_-]{1,80})(?:\/(approve))?$/.exec(u.pathname);
      if(developmentRoute&&req.method==='GET'&&!developmentRoute[2])return reply(200,developmentWorkflow.list(p,developmentRoute[1]));
      if(developmentRoute&&req.method==='POST')return reply(201,developmentRoute[2]?developmentWorkflow.approve(p,developmentRoute[1],await json(req)):developmentWorkflow.propose(p,developmentRoute[1],await json(req)));
      const contestRoute=/^\/api\/contest-workflow\/([A-Za-z0-9_-]{1,80})(?:\/(approve|release-plan|judging-self-check))?$/.exec(u.pathname);
      if(contestRoute&&req.method==='GET'&&!contestRoute[2])return reply(200,contestWorkflow.list(p,contestRoute[1]));
      if(contestRoute?.[2]==='judging-self-check'&&req.method==='POST')return reply(200,contestWorkflow.judgingSelfCheck(p,contestRoute[1],await json(req)));
      if(contestRoute&&req.method==='POST')return reply(201,contestRoute[2]==='release-plan'?contestWorkflow.releasePlan(p,contestRoute[1],await json(req)):contestRoute[2]==='approve'?contestWorkflow.approve(p,contestRoute[1],await json(req)):contestWorkflow.propose(p,contestRoute[1],await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/reconciliation')return reply(200,reconciliation.list(p));
      const reconRoute=/^\/api\/reconciliation\/(run|research)\/([A-Za-z0-9_-]{1,80})\/(review|approve)$/.exec(u.pathname);
      if(req.method==='POST'&&reconRoute)return reply(200,reconRoute[3]==='review'?reconciliation.propose(p,reconRoute[1],reconRoute[2],await json(req)):reconciliation.approve(p,reconRoute[1],reconRoute[2],await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/improvement')return reply(200,improvement.report(p));
      const improvementRoute=/^\/api\/improvement\/([A-Za-z0-9_-]{1,80})\/(plan|review)$/.exec(u.pathname);
      if(req.method==='POST'&&improvementRoute)return reply(200,improvementRoute[2]==='plan'?improvement.plan(p,improvementRoute[1],await json(req)):improvement.review(p,improvementRoute[1],await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/consultations')return reply(200,{requests:consultation.list(p)});
      if(req.method==='POST'&&u.pathname==='/api/consultations')return reply(201,consultation.plan(p,await json(req)));
      const consultationApproval=/^\/api\/consultations\/([A-Za-z0-9_-]{1,80})\/approve$/.exec(u.pathname);
      if(req.method==='POST'&&consultationApproval)return reply(200,consultation.approve(p,consultationApproval[1],await json(req)));
      const stageHandoff=/^\/api\/runs\/([A-Za-z0-9_-]{1,80})\/stage-handoff$/.exec(u.pathname);
      if(req.method==='POST'&&stageHandoff)return reply(200,ops.stageHandoff(p,stageHandoff[1],await json(req)));
      const runConsultations=/^\/api\/runs\/([A-Za-z0-9_-]{1,80})\/consultations$/.exec(u.pathname);
      if(req.method==='POST'&&runConsultations)return reply(200,consultation.forRun(p,runConsultations[1],await json(req)));
      if(req.method==='POST'&&u.pathname==='/api/specialist/gatekeeper/start')return reply(200,gatekeeperPractice.start(p));
      if(req.method==='POST'&&u.pathname==='/api/specialist/gatekeeper/submit')return reply(200,gatekeeperPractice.submit(p,await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/specialist/gatekeeper/own')return reply(200,gatekeeperPractice.own(p));
      if(req.method==='GET'&&u.pathname==='/api/specialist/gatekeeper/report')return reply(200,gatekeeperPractice.report(p));
      if(req.method==='POST'&&u.pathname==='/api/specialist/start')return reply(200,specialist.start(p));
      if(req.method==='POST'&&u.pathname==='/api/specialist/submit')return reply(200,specialist.submit(p,await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/specialist/own')return reply(200,specialist.own(p));
      if(req.method==='GET'&&u.pathname==='/api/specialist/report')return reply(200,specialist.report(p));
      if(req.method==='GET'&&u.pathname==='/api/professional/expertise')return reply(200,professional.expertise(p,u.searchParams.get('department')));
      if(req.method==='GET'&&u.pathname==='/api/professional/consultation')return reply(200,professional.consultation(p,u.searchParams.get('from'),u.searchParams.get('to')));
      if(req.method==='GET'&&u.pathname==='/api/academy/consultation')return reply(200,academy.consultation(p,u.searchParams.get('to')));
      if(req.method==='GET'&&u.pathname==='/api/professional')return reply(200,professional.index(p));
      const professionalRole=/^\/api\/professional\/roles\/([A-N]-R\d{3})$/.exec(u.pathname);
      if(req.method==='GET'&&professionalRole)return reply(200,professional.role(p,professionalRole[1]));
      const professionalPractice=/^\/api\/professional\/practices\/([A-N]-P\d{2})$/.exec(u.pathname);
      if(req.method==='GET'&&professionalPractice)return reply(200,professional.practice(p,professionalPractice[1]));
      const academyPractice=/^\/api\/academy\/practice\/([A-N]-P\d{2})$/.exec(u.pathname);
      if(req.method==='GET'&&academyPractice)return reply(200,academy.practice(p,academyPractice[1]));
      if(req.method==='GET'&&u.pathname==='/api/academy/report')return reply(200,{enrollments:academy.report(p)});
      if(req.method==='GET'&&u.pathname==='/api/academy/packet')return reply(200,academy.packet(p));
      if(req.method==='GET'&&u.pathname==='/api/academy/remediation-pending')return reply(200,{attempts:academy.remediationPending(p)});
      if(req.method==='GET'&&u.pathname==='/api/academy/pending')return reply(200,{attempts:academy.pending(p)});
      if(req.method==='POST'&&u.pathname==='/api/academy/submit')return reply(201,academy.submit(p,await json(req)));
      const edu=/^\/api\/academy\/([A-Za-z0-9_-]{1,80})\/(enroll|review|remediate)$/.exec(u.pathname);
      if(req.method==='POST'&&edu)return reply(200,edu[2]==='enroll'?academy.enroll(p,edu[1]):edu[2]==='remediate'?academy.remediate(p,edu[1],await json(req)):academy.review(p,edu[1],await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/workflow/dependencies')return reply(200,{plans:dependencies.list(p)});
      if(req.method==='POST'&&u.pathname==='/api/workflow/dependencies')return reply(201,dependencies.configure(p,await json(req)));
      if(req.method==='POST'&&u.pathname==='/api/workflow/dependencies/approve')return reply(200,dependencies.approve(p,await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/revalidation/report')return reply(200,revalidation.report(p));
      if(req.method==='GET'&&u.pathname==='/api/revalidation/packet')return reply(200,revalidation.packet(p));
      if(req.method==='GET'&&u.pathname==='/api/revalidation/pending')return reply(200,{attempts:revalidation.pending(p)});
      if(req.method==='POST'&&u.pathname==='/api/revalidation/open')return reply(201,revalidation.open(p,await json(req)));
      if(req.method==='POST'&&u.pathname==='/api/revalidation/submit')return reply(201,revalidation.submit(p,await json(req)));
      const rv=/^\/api\/revalidation\/([A-Za-z0-9_-]{1,80})\/(review|release|triage)$/.exec(u.pathname);
      if(req.method==='POST'&&rv)return reply(200,rv[2]==='review'?revalidation.review(p,rv[1],await json(req)):rv[2]==='release'?revalidation.release(p,rv[1],await json(req)):revalidation.triage(p,rv[1],await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/employees/qualification-pending')return reply(200,{employees:people.qualificationPending(p)});
      if(req.method==='GET'&&u.pathname==='/api/employees/activation-pending')return reply(200,{employees:people.activationPending(p)});
      if(req.method==='GET'&&u.pathname==='/api/employees')return reply(200,{employees:people.list(p)});
      if(req.method==='POST'&&u.pathname==='/api/employees')return reply(201,people.register(p,await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/service-workers')return reply(200,{serviceWorkers:people.listServiceWorkers(p)});
      if(req.method==='POST'&&u.pathname==='/api/service-workers')return reply(201,people.registerServiceWorker(p,await json(req)));
      if(req.method==='POST'&&u.pathname==='/api/service-workers/provision')return reply(201,people.provisionServiceWorker(p,await json(req)));
      const serviceWorker=/^\/api\/service-workers\/([A-Za-z0-9_-]{1,80})\/(grant|suspend)$/.exec(u.pathname);
      if(req.method==='POST'&&serviceWorker)return reply(200,serviceWorker[2]==='grant'?people.grantService(p,serviceWorker[1],await json(req)):people.suspend(p,serviceWorker[1]));
      const employee=/^\/api\/employees\/([A-Za-z0-9_-]{1,80})\/(assess|activate|grant|suspend)$/.exec(u.pathname);
      if(req.method==='POST'&&employee){
        const [,id,action]=employee;
        return reply(200,action==='assess'?people.assess(p,id,await json(req)):action==='grant'?people.grant(p,id,await json(req)):action==='activate'?people.activate(p,id):people.suspend(p,id));
      }
      const grant=/^\/api\/grants\/([A-Za-z0-9_-]{1,80})\/revoke$/.exec(u.pathname);
      if(req.method==='POST'&&grant)return reply(200,people.revoke(p,grant[1]));
      if(req.method==='GET'&&u.pathname==='/api/staff/roster')return reply(200,{employees:staff.roster(p)});
      if(req.method==='GET'&&u.pathname==='/api/staff/slots')return reply(200,staff.list(p));
      if(req.method==='GET'&&u.pathname==='/api/staff/assignments')return reply(200,{assignments:staff.assignmentCandidates(p)});
      if(req.method==='GET'&&u.pathname==='/api/staff/service-grant-readiness')return reply(200,{tasks:staff.serviceGrantReadiness(p)});
      if(req.method==='GET'&&u.pathname==='/api/review-inbox/summary')return reply(200,reviewInbox.summary(p));
      if(req.method==='GET'&&u.pathname==='/api/review-inbox')return reply(200,{items:reviewInbox.list(p,u.searchParams.get('stage'))});
      if(req.method==='GET'&&u.pathname==='/api/artifacts')return reply(200,{artifacts:quality.list(p)});
      if(req.method==='POST'&&u.pathname==='/api/artifacts'){const b=await json(req);return reply(201,quality.capture(p,b?.runId));}
      const repositoryInspection=/^\/api\/artifacts\/([A-Za-z0-9_-]{1,80})\/inspect-repository$/.exec(u.pathname);
      if(req.method==='POST'&&repositoryInspection)return reply(200,quality.inspectRepository(p,repositoryInspection[1],await json(req)));
      const packageInspection=/^\/api\/artifacts\/([A-Za-z0-9_-]{1,80})\/inspect-package$/.exec(u.pathname);
      if(req.method==='POST'&&packageInspection)return reply(200,quality.inspectPackage(p,packageInspection[1],await json(req)));
      const artifact=/^\/api\/artifacts\/([A-Za-z0-9_-]{1,80})(\/(?:review|decide))?$/.exec(u.pathname);
      if(artifact&&req.method==='GET'&&!artifact[2])return reply(200,quality.get(p,artifact[1]));
      if(artifact&&req.method==='POST'&&artifact[2])return reply(200,artifact[2]==='/decide'?quality.decide(p,artifact[1],await json(req)):quality.review(p,artifact[1],await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/reminders')return reply(200,{reminders:ops.reminders(p)});
      if(req.method==='POST'&&u.pathname==='/api/reminders/ack'){const b=await json(req);return reply(200,ops.acknowledge(p,b?.key));}
      if(req.method==='GET'&&u.pathname==='/api/company/readiness')return reply(200,companyReadiness.report(p));
      if(req.method==='GET'&&u.pathname==='/api/management/report')return reply(200,coordination.report(p));
      if(req.method==='GET'&&u.pathname==='/api/coordination/inbox')return reply(200,coordination.inbox(p));
      if(req.method==='POST'&&u.pathname==='/api/coordination/delegate')return reply(201,coordination.grant(p,await json(req)));
      if(req.method==='POST'&&u.pathname==='/api/coordination/decision')return reply(200,coordination.decide(p,await json(req)));
      if(req.method==='POST'&&u.pathname==='/api/coordination/handoff/ack')return reply(200,coordination.acknowledgeHandoff(p,await json(req)));
      const delegation=/^\/api\/coordination\/delegation\/([A-Za-z0-9_-]{1,80})\/revoke$/.exec(u.pathname);
      if(req.method==='POST'&&delegation)return reply(200,coordination.revoke(p,delegation[1]));
      if(req.method==='GET'&&u.pathname==='/api/management')return reply(200,management.dashboard(p));
      if(req.method==='POST'&&u.pathname==='/api/management/tick')return reply(200,management.tick(p));
      if(req.method==='GET'&&u.pathname==='/api/resources/optimization'){store.require(p,'work:read');return reply(200,optimizationWatch&&p.workspace===optimizationWorkspace?optimizationWatch.snapshot():{enabled:false,executionAuthorized:false});}
      if(req.method==='GET'&&u.pathname==='/api/resources')return reply(200,{devices:resources.list(p)});
      if(req.method==='POST'&&u.pathname==='/api/resources/sample')return reply(200,resources.ingest(p,await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/providers/readiness')return reply(200,{readiness:readiness.list(p)});
      const assessment=/^\/api\/providers\/(codex|claude|opencode|orca)\/readiness(?:\/(review|revoke))?$/.exec(u.pathname);
      if(req.method==='POST'&&assessment){const [,provider,action]=assessment;return reply(200,action==='revoke'?readiness.revoke(p,provider):action==='review'?readiness.review(p,provider,await json(req)):readiness.record(p,provider,await json(req)));}
      if(req.method==='GET'&&u.pathname==='/api/providers')return reply(200,providers.list(p));
      const reservation=/^\/api\/runs\/([A-Za-z0-9_-]{1,80})\/reserve$/.exec(u.pathname);
      if(req.method==='POST'&&reservation)return reply(200,providers.reserve(p,reservation[1],await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/runs')return reply(200,{runs:ops.listRuns(p)});
      if(req.method==='POST'&&u.pathname==='/api/runs')return reply(201,ops.enqueue(p,await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/tools')return reply(200,localTools.list(p));
      if(req.method==='POST'&&u.pathname==='/api/tools/plan')return reply(201,localTools.configure(p,await json(req)));
      if(req.method==='POST'&&u.pathname==='/api/tools/approve')return reply(200,localTools.approve(p,await json(req)));
      if(req.method==='POST'&&u.pathname==='/api/runs/claim-v1-baseline'){const b=await json(req);if(!b||Object.keys(b).length!==1||typeof b.taskId!=='string'||!/^DEV-[a-f0-9]{36}$/.test(b.taskId))throw new DomainError(400,'exact baseline task required');return reply(200,{claim:ops.claim(p,{v1Only:true,baselineTaskId:b.taskId})});}
      if(req.method==='POST'&&u.pathname==='/api/runs/claim-v1-package'){const b=await json(req);if(!b||Object.keys(b).length!==1||typeof b.taskId!=='string'||!/^CST-[a-f0-9]{36}$/.test(b.taskId))throw new DomainError(400,'exact package task required');return reply(200,{claim:ops.claim(p,{v1Only:true,packageTaskId:b.taskId})});}
      if(req.method==='POST'&&u.pathname==='/api/runs/claim-v1')return reply(200,{claim:ops.claim(p,{v1Only:true})});
      if(req.method==='POST'&&u.pathname==='/api/runs/claim-tool')return reply(200,{claim:ops.claim(p,{toolOnly:true})});
      const toolRun=/^\/api\/runs\/([A-Za-z0-9_-]{1,80})\/execute-tool$/.exec(u.pathname);
      if(req.method==='POST'&&toolRun)return reply(200,localTools.execute(p,toolRun[1],await json(req)));
      if(req.method==='POST'&&u.pathname==='/api/runs/claim-synthetic')return reply(200,{claim:ops.claim(p,{syntheticOnly:true})});
      if(req.method==='POST'&&u.pathname==='/api/runs/claim')return reply(200,{claim:ops.claim(p)});
      const run=/^\/api\/runs\/([A-Za-z0-9_-]{1,80})\/(heartbeat|finish)$/.exec(u.pathname);
      if(req.method==='POST'&&run)return reply(200,run[2]==='heartbeat'?ops.heartbeat(p,run[1],await json(req)):ops.finish(p,run[1],await json(req)));
      if(req.method==='GET'&&u.pathname==='/api/projects')return reply(200,{projects:work.listProjects(p)});
      if(req.method==='POST'&&u.pathname==='/api/projects')return reply(201,work.createProject(p,await json(req)));
      const project=/^\/api\/projects\/([A-Za-z0-9_-]{1,80})(?:\/(tasks|history|observations))?$/.exec(u.pathname);
      if(project){
        const [,id,part]=project;
        if(req.method==='GET'&&part==='observations')return reply(200,{observations:ops.observations(p,id)});
        if(req.method==='GET'&&part==='tasks')return reply(200,{tasks:work.listTasks(p,id)});
        if(req.method==='POST'&&part==='tasks')return reply(201,work.createTask(p,id,await json(req)));
        if(req.method==='GET'&&part==='history')return reply(200,{history:work.history(p,'project',id)});
        if(req.method==='GET'&&!part)return reply(200,work.getProject(p,id));
        if(req.method==='PUT'&&!part){const b=await json(req);if(!b||typeof b!=='object'||Array.isArray(b))throw new DomainError(400,'object required');return reply(200,work.updateProject(p,id,b.expectedVersion,b.project));}
      }
      const task=/^\/api\/tasks\/([A-Za-z0-9_-]{1,80})(?:\/(transition|review|history))?$/.exec(u.pathname);
      if(task){
        const [,id,part]=task;
        if(req.method==='GET'&&part==='history')return reply(200,{history:work.history(p,'task',id)});
        if(req.method==='POST'&&part==='transition')return reply(200,work.transition(p,id,await json(req)));
        if(req.method==='POST'&&part==='review')return reply(200,work.review(p,id,await json(req)));
        if(req.method==='PUT'&&!part){const b=await json(req);if(!b||typeof b!=='object'||Array.isArray(b))throw new DomainError(400,'object required');return reply(200,work.updateTask(p,id,b.expectedVersion,b.task));}
      }
      if(req.method==='GET'&&u.pathname==='/api/calendar'){
        const month=u.searchParams.get('month'),events=store.list(p,month);
        // The projection is derived from task deadlines, never duplicated as editable events.
        let deadlines=[],projection={events:[],supersededProjects:[]};try{deadlines=work.deadlines(p,month);projection=contestCalendarProjection(store.db,p.workspace,month,clock());}catch(e){if(!(e instanceof DomainError)||e.status!==403)throw e;}
        const current=new Set(projection.supersededProjects);
        // Keep original portal records editable/auditable, label them rather than removing or rewriting them.
        const recorded=events.map(e=>current.has(e.projectId)&&e.kind==='application_deadline'&&e.sourceType==='portal'&&e.status==='tentative'?{...e,supersededByApprovedBrief:true}:e);
        return reply(200,{events:[...recorded,...deadlines,...projection.events]});
      }
      if(req.method==='POST'&&u.pathname==='/api/calendar') return reply(201,store.create(p,await json(req)));
      const match=/^\/api\/calendar\/([0-9a-f-]{36})(\/history)?$/.exec(u.pathname);
      if(match&&req.method==='GET'&&match[2]) return reply(200,{history:store.history(p,match[1])});
      if(match&&req.method==='PUT'&&!match[2]){
        const body=await json(req);if(!body||typeof body!=='object'||Array.isArray(body)) throw new DomainError(400,'object required');
        return reply(200,store.update(p,match[1],body.expectedVersion,body.event));
      }
      reply(404,{error:'not found'});
    }catch(e){if(!res.headersSent) reply(e instanceof DomainError?e.status:500,{error:e instanceof DomainError?e.message:'internal error'});}
  });
  server.aiUsage=aiUsageGate(aiUsage);
  if(preparation)server.once('close',preparation.close);
  if(activitySource){server.once('close',activitySource.close);server.on('error',()=>{if(!server.listening)activitySource.close();});}
  if(discordWebhook){
    try {
      server.discordWebhook=attachDiscordWebhookWorker(server,{...discordWebhook,clock,
        log:()=>discordEvents?.log()});
    } catch(error) {
      activitySource?.close();
      preparation?.close();
      throw error;
    }
  }
  return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const dataRoot=resolve('.enterprise-data'),store=new Store(dataRoot);
  // Ledger file: .enterprise-data/ai-usage/ledger.jsonl; a defective CAREERON_AI_* budget variable stops startup.
  // X-2 calendar feed tokens (SHA-256 digests only): .enterprise-data/calendar-feeds/feeds.json.
  // F-5 retrospectives: .enterprise-data/result-tracking/records.json (F-11) and .enterprise-data/knowledge/retrospectives.json.
  const server=makeServer(store,{retrospective:{results:ResultTrackingStore.atDataRoot(dataRoot),knowledge:RetrospectiveKnowledgeStore.atDataRoot(dataRoot)},aiUsage:AiUsageLedger.atDataRoot(dataRoot),v1:{calendar:{feeds:IcsFeedStore.atDataRoot(dataRoot),opportunities:opportunityCalendarSourceFromEnv(store.db)}}});
  server.listen(5186,'127.0.0.1',()=>console.log('Enterprise calendar: http://127.0.0.1:5186'));
  const stop=()=>server.close(()=>{store.close();process.exit(0);});
  process.on('SIGINT',stop);process.on('SIGTERM',stop);
}
