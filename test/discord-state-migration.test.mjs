// P1-K2 rehearsal: scripts/migrate-discord-state.mjs and src/discord-state.mjs against a synthetic iseol data/ directory
// and a synthetic Enterprise V17 database in temp directories only. Real data is never read.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,rmSync,readFileSync,readdirSync,realpathSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {applyDiscordStateMigration,planDiscordStateMigration,readDiscordStateSource,rollbackDiscordStateMigration,verifyDiscordStateMigration,PLACEMENT} from '../src/discord-state.mjs';
import {discordStateFixture,writeDiscordStateFixture,SYNTHETIC_SECRET_MARKER} from '../test-support/discord-state-fixture.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const script=join(here,'..','scripts','migrate-discord-state.mjs');
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const at='2026-12-05T00:00:00.000Z';
const target={workspace:'W',installationId:'iseol-main'};
const EXPECTED_ROWS={project:2,work_history:4,task:2,external_link:3,integration_hook:5,integration_source:5,source_cursor:6,team_vote:2,team_vote_ballot:2,scrum_entry:2,review_run:1,calendar_sync:2};

function setup(t,data){
 const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'p1k2-discord-state-')));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const root=join(dir,'enterprise'),source=writeDiscordStateFixture(join(dir,'data'),data);
 const store=new Store(root,{initialize:true});
 const token=store.provision({id:'synthetic-reader',workspace:'W',scopes:['work:read','work:write']});
 // A pre-existing project in the workspace that the migration must leave untouched.
 store.db.prepare('INSERT INTO project VALUES(?,?,?,?,?,?)').run('W','PRJ-EXISTING',1,JSON.stringify({title:'Existing',kind:'internal',department:'H',sourceUrl:null,notes:null,duplicateCandidate:null,status:'active'}),null,at);
 store.close();
 mkdirSync(join(root,'backups'));
 return {dir,root,source,db:join(root,'enterprise.sqlite'),token};
}
const run=(f,...args)=>{
 const r=spawnSync(process.execPath,[script,...args],{cwd:f.dir,encoding:'utf8',windowsHide:true});
 // stderr may start with Node's SQLite ExperimentalWarning; the report is the JSON object after it.
 const out=r.status===0?r.stdout:r.stderr,text=out.slice(Math.max(0,out.search(/^\{/m))).trim();let json=null;try{json=JSON.parse(text);}catch{}
 return {code:r.status,json,stdout:r.stdout,stderr:r.stderr};
};
const common=f=>['--root',f.root,'--workspace','W','--installation','iseol-main'];
const tables=db=>db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(x=>x.name);
const dump=path=>{const db=new DatabaseSync(path,{readOnly:true});try{return Object.fromEntries(tables(db).map(n=>[n,db.prepare('SELECT * FROM "'+n+'"').all().map(x=>JSON.stringify(x)).sort()]));}finally{db.close();}};
const files=dir=>Object.fromEntries(readdirSync(dir).sort().map(n=>[n,sha(join(dir,n))]));
const withDb=(f,fn)=>{const db=new DatabaseSync(f.db);try{db.exec('PRAGMA foreign_keys=ON');return fn(db);}finally{db.close();}};

test('rehearsal: dry run, migrate, verify counts and digests, rerun no-op, rollback to identical state, migrate again',t=>{
 const f=setup(t),before=dump(f.db),sourceBefore=files(f.source);

 const plan=run(f,'--plan','--source',f.source,...common(f));
 assert.equal(plan.code,0,plan.stderr);
 assert.equal(plan.json.status,'ready');assert.equal(plan.json.changed,false);
 assert.deepEqual(plan.json.rows,EXPECTED_ROWS);
 assert.deepEqual(plan.json.rehearsal,{inserted:36,roundTrip:'identical',mismatch:[]});
 assert.deepEqual(plan.json.retainedFiles.filter(x=>x.present).map(x=>x.file),['contest-feed.json','github-users.json','google-oauth.json']);
 assert.deepEqual(dump(f.db),before,'dry run writes nothing');
 assert.deepEqual(readdirSync(join(f.root,'backups')),[],'dry run makes no backup');

 const applied=run(f,'--apply','--source',f.source,...common(f));
 assert.equal(applied.code,0,applied.stderr);
 assert.equal(applied.json.status,'migrated_and_verified');assert.equal(applied.json.sourceFilesUnchanged,true);
 assert.deepEqual(applied.json.rows,EXPECTED_ROWS);
 assert.deepEqual(Object.fromEntries(Object.entries(applied.json.projection).map(([k,v])=>[k,v.count])),
  {'projects.json':2,'project-tasks.json':2,'contest-votes.json':2,'daily-scrum.json':2,'review-state.json':1,'calendar-state.json':2,'github-commit-feed.json':1,'github-automation-polling.json':1});
 assert.deepEqual(plan.json.sourceFiles['projects.json'].sha256,sha(join(f.source,'projects.json')));
 const migrated=dump(f.db);
 for(const [table,n] of Object.entries(EXPECTED_ROWS))assert.equal(migrated[table].length-(before[table]?.length??0),n,table);
 assert.equal(migrated.discord_state_migration.length,1);assert.equal(migrated.discord_state_migration_row.length,36);
 assert.equal(migrated.work_outbox.length,before.work_outbox.length,'migration dispatches nothing');
 assert.deepEqual(readdirSync(join(f.root,'backups')).map(n=>n.replace(/-\d{4}-.*/,'')),['before-discord-state-migration']);

 // The secret file is never read; Discord display IDs stay in apps/discord, not in the Enterprise database.
 const bytes=readFileSync(f.db).toString('latin1')+JSON.stringify(migrated);
 assert.equal(bytes.includes(SYNTHETIC_SECRET_MARKER),false);
 for(const out of [plan,applied])assert.equal((out.stdout+out.stderr).includes(SYNTHETIC_SECRET_MARKER),false);
 for(const id of ['900000000000000011','900000000000000099','900000000000000041','900000000000000043'])assert.equal(JSON.stringify(migrated).includes(id),false,'discord-local id leaked: '+id);

 const verify=run(f,'--verify','--source',f.source,...common(f));
 assert.equal(verify.code,0,verify.stderr);
 assert.deepEqual({status:verify.json.status,rows:verify.json.rows,changedRows:verify.json.changedRows,sourceMatches:verify.json.sourceMatches},{status:'verified',rows:36,changedRows:0,sourceMatches:true});

 // WorkStore reads the migrated work items through its normal API.
 const store=new Store(f.root);
 try{
  const work=new WorkStore(store),p=store.authenticate(f.token);
  const alpha=work.getProject(p,'a1b2c3d4e5f6');
  assert.equal(alpha.title,'Synthetic Alpha');assert.equal(alpha.origin,'iseol');assert.equal(alpha.version,1);
  assert.deepEqual(alpha.repositories.map(r=>r.side+':'+r.repo),['frontend:alpha-web','backend:alpha-api']);
  assert.deepEqual(work.listTasks(p,'a1b2c3d4e5f6').map(x=>[x.id,x.status,x.dueDay]),[['0a0b0c0d0e0f','open','2026-12-03']]);
  assert.equal(work.history(p,'task','1a1b1c1d1e1f')[0].actor,'migration:iseol-discord-state');
 }finally{store.close();}

 const migratedState=dump(f.db),again=run(f,'--apply','--source',f.source,...common(f));
 assert.equal(again.code,0,again.stderr);assert.equal(again.json.status,'already_migrated');assert.equal(again.json.backup,null);
 assert.deepEqual(dump(f.db),migratedState,'rerun is a no-op');
 assert.equal(readdirSync(join(f.root,'backups')).length,1);

 const rolled=run(f,'--rollback',...common(f));
 assert.equal(rolled.code,0,rolled.stderr);
 assert.deepEqual({status:rolled.json.status,removedRows:rolled.json.removedRows,identical:rolled.json.identicalToPreMigration},{status:'rolled_back',removedRows:36,identical:true});
 assert.deepEqual(dump(f.db),before,'rollback restores every table exactly');
 assert.deepEqual(files(f.source),sourceBefore,'source JSON files are never modified');
 const twice=run(f,'--rollback',...common(f));
 assert.equal(twice.code,0);assert.equal(twice.json.status,'not_migrated');
 assert.deepEqual(dump(f.db),before);

 const reapplied=run(f,'--apply','--source',f.source,...common(f));
 assert.equal(reapplied.code,0,reapplied.stderr);assert.equal(reapplied.json.status,'migrated_and_verified');
});

test('placement covers every field of every synthetic record (no silent drop)',()=>{
 const data=discordStateFixture();
 for(const name of Object.keys(PLACEMENT)){
  const {backend,discord}=PLACEMENT[name];
  const recs=name==='daily-scrum.json'?data[name].records:name==='github-automation-polling.json'?Object.values(data[name].repositories):data[name];
  for(const r of recs)for(const k of Object.keys(r))assert.ok(backend.includes(k)||discord.includes(k),name+'.'+k);
  assert.equal(backend.filter(k=>discord.includes(k)).length,0,name);
 }
});

test('dry run blocks unknown fields, bad shapes, orphan tasks and existing rows without any change',t=>{
 const data=discordStateFixture();
 data['projects.json'][0].unplacedField='x';
 data['project-tasks.json'][1].projectId='missingproject';
 data['contest-votes.json'][1].voterIds=['800000000000000001','800000000000000001'];
 const f=setup(t,data),before=dump(f.db);
 const r=run(f,'--plan','--source',f.source,...common(f));
 assert.equal(r.code,0,r.stderr);assert.equal(r.json.status,'blocked');
 assert.equal(r.json.problemCount,3);
 assert.ok(r.json.problems.some(x=>/projects\.json\[0\]\.unplacedField: unknown field/.test(x)));
 assert.ok(r.json.problems.some(x=>/projectId has no project/.test(x)));
 assert.ok(r.json.problems.some(x=>/contest-votes\.json\[1\]\.voterIds/.test(x)));
 assert.equal(JSON.stringify(r.json).includes('800000000000000001'),false,'reports carry locations, not values');
 const apply=run(f,'--apply','--source',f.source,...common(f));
 assert.equal(apply.code,1);assert.equal(apply.json.status,'refused');
 assert.deepEqual(dump(f.db),before);assert.deepEqual(readdirSync(join(f.root,'backups')),[]);

 const g=setup(t);
 withDb(g,db=>db.prepare('INSERT INTO review_run VALUES(?,?,?,?,?,?)').run('W','synthetic-org/alpha-web',3,'0123456789abcdef0123456789abcdef01234567','reviewed',at));
 const conflict=run(g,'--plan','--source',g.source,...common(g));
 assert.equal(conflict.json.status,'blocked');assert.deepEqual(conflict.json.conflicts,{review_run:1});
 const s=readDiscordStateSource(g.source);
 withDb(g,db=>{const b=dump(g.db);assert.throws(()=>applyDiscordStateMigration(db,s,{...target,at}),/migration blocked: review_run rows already exist/);assert.equal(db.isTransaction,false);});

 const bad=setup(t);writeFileSync(join(bad.source,'projects.json'),'{not json');
 const parse=run(bad,'--plan','--source',bad.source,...common(bad));
 assert.equal(parse.code,1);assert.match(parse.json.reason,/projects\.json/);
});

test('rollback refuses when a migrated row changed or new work depends on it, leaving the database unchanged',t=>{
 const f=setup(t),s=readDiscordStateSource(f.source);
 withDb(f,db=>assert.equal(applyDiscordStateMigration(db,s,{...target,at}).status,'migrated_and_verified'));
 withDb(f,db=>db.prepare("UPDATE scrum_entry SET did='edited after migration' WHERE workspace='W' AND member_ref='discord:800000000000000002'").run());
 const changed=dump(f.db);
 withDb(f,db=>{
  assert.equal(verifyDiscordStateMigration(db,target,s).status,'drift');
  assert.throws(()=>rollbackDiscordStateMigration(db,target),/migrated row changed since migration: scrum_entry/);
 });
 assert.deepEqual(dump(f.db),changed);
 const cli=run(f,'--rollback',...common(f));
 assert.equal(cli.code,1,cli.stdout+cli.stderr);assert.equal(cli.json?.status,'rolled_back');assert.match(cli.json.reason,/changed since migration/);
 assert.deepEqual(dump(f.db),changed);

 const g=setup(t),gs=readDiscordStateSource(g.source);
 withDb(g,db=>{
  applyDiscordStateMigration(db,gs,{...target,at});
  // A task created later under a migrated project.
  db.prepare('INSERT INTO task VALUES(?,?,?,?,?,?,?,?)').run('W','TASK-LATER','a1b2c3d4e5f6',1,'{}',null,'open',at);
  assert.throws(()=>rollbackDiscordStateMigration(db,target),/FOREIGN KEY/);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM project WHERE id='a1b2c3d4e5f6'").get().n,1);
 });
});

test('a changed source after migration is refused; other installations and workspaces stay separate',t=>{
 const f=setup(t),s=readDiscordStateSource(f.source);
 withDb(f,db=>applyDiscordStateMigration(db,s,{...target,at}));
 const data=discordStateFixture();data['review-state.json'].push({repository:'synthetic-org/alpha-web',pullNumber:4,headSha:'f'.repeat(40),reviewedAt:at});
 writeDiscordStateFixture(f.source,data);
 const r=run(f,'--apply','--source',f.source,...common(f));
 assert.equal(r.code,1);assert.match(r.json.reason,/different source; roll back first/);
 withDb(f,db=>{
  // Same data under a second installation in the same workspace collides on IDs and is blocked, not merged.
  const plan=planDiscordStateMigration(db,readDiscordStateSource(f.source),{workspace:'W',installationId:'second',at});
  assert.equal(plan.status,'blocked');assert.ok(plan.conflicts.project>=2);
  // Keys are workspace-scoped: another workspace has no collisions.
  const other=planDiscordStateMigration(db,readDiscordStateSource(f.source),{workspace:'OTHER',installationId:'iseol-main',at});
  assert.equal(other.status,'ready');assert.deepEqual(other.conflicts,{});
 });
});

test('script refuses usage errors, a pre-V17 database and an open database',t=>{
 const f=setup(t),before=dump(f.db);
 for(const args of [[],['--apply'],['--plan',...common(f)],['--apply','--source',f.source,'--root',f.root],['--rollback',...common(f),'--force','x'],['--verify',...common(f),'--root',f.root]]){
  const r=run(f,...args);assert.equal(r.code,2,JSON.stringify(args));assert.equal(r.json.status,'usage_error');
 }
 writeFileSync(f.db+'-wal','synthetic uncheckpointed frames');
 const open=run(f,'--apply','--source',f.source,...common(f));
 assert.equal(open.code,1);assert.match(open.json.reason,/database must be closed/);
 rmSync(f.db+'-wal');
 withDb(f,db=>db.exec('DROP TABLE discord_state_migration_row; DROP TABLE discord_state_migration; DROP TABLE source_cursor; DROP TABLE integration_source; DROP TABLE integration_hook; DROP TABLE external_link; DROP TABLE team_vote_ballot; DROP TABLE team_vote; DROP TABLE scrum_entry; DROP TABLE review_run; DROP TABLE calendar_sync; PRAGMA user_version=16'));
 const old=run(f,'--plan','--source',f.source,...common(f));
 assert.equal(old.code,1);assert.match(old.json.reason,/V17 database is required.*migrate-enterprise-data-v17/);
 const same=run(f,'--plan','--source',f.root,...common(f));
 assert.equal(same.code,1);
 assert.equal(Object.keys(before).length>0,true);
});
