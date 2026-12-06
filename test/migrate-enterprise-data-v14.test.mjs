// P1-D2 script after P0-12: the code targets schema V15, so scripts/migrate-enterprise-data-v14.mjs is superseded by
// scripts/migrate-enterprise-data-v15.mjs (which migrates V12, V13 and V14 databases, imports a P1-D ledger file and lists
// legacy receipts). The rehearsal coverage this file held (plan/apply/backup/row preservation, V12 path, legacy 409, live
// listing, --import-ledger with conflicts/open file/missing file, snapshot+restore of ledger rows, corrupt and unsafe
// inputs) now lives in test/migrate-enterprise-data-v15.test.mjs. What remains here: the V14 script must refuse every
// mode without touching the database, so nobody can run a stale reviewed script against newer code.
// Temp directories and synthetic data only; the script resolves .enterprise-data from cwd=<temp dir>.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,rmSync,readFileSync,readdirSync,realpathSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {INITIAL_INTAKE} from '../src/intake.mjs';

const script=join(dirname(fileURLToPath(import.meta.url)),'..','scripts','migrate-enterprise-data-v14.mjs');
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const run=(cwd,...args)=>{
 const r=spawnSync(process.execPath,[script,...args],{cwd,encoding:'utf8',windowsHide:true});
 let json=null;try{json=JSON.parse((r.status===0?r.stdout:r.stderr).trim());}catch{}
 return {code:r.status,json,stdout:r.stdout,stderr:r.stderr};
};

function fixture(t,schemaVersion){
 const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'p1d2-v14-superseded-')));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const root=join(dir,'.enterprise-data'),db=join(root,'enterprise.sqlite');
 const store=new Store(root,{initialize:true});
 const p=store.authenticate(store.provision({id:'synthetic-founder',workspace:'A',scopes:['work:read','work:write','work:review','calendar:read','calendar:write']}));
 new WorkStore(store).importIntake(p,INITIAL_INTAKE);
 store.close();
 const raw=new DatabaseSync(db);
 try{
  raw.exec('DROP TABLE discord_state_migration_row; DROP TABLE discord_state_migration; DROP TABLE source_cursor; DROP TABLE integration_source; DROP TABLE integration_hook; DROP TABLE external_link; DROP TABLE team_vote_ballot; DROP TABLE team_vote; DROP TABLE scrum_entry; DROP TABLE review_run; DROP TABLE calendar_sync; PRAGMA user_version=16');
  raw.exec('DROP TABLE collection_event; DROP TABLE collection_failure_receipt; DROP TABLE collection_event_feed; PRAGMA user_version=15');
  if(schemaVersion<=14)raw.exec('DROP TABLE v1_idempotency; DROP TABLE v1_event; DROP TABLE v1_event_feed; PRAGMA user_version=14');
  if(schemaVersion<=13)raw.exec('DROP TABLE candidate_observation; DROP TABLE candidate_batch_receipt; PRAGMA user_version=13');
  if(schemaVersion===12)raw.exec('DROP TABLE intake_receipt_digest; PRAGMA user_version=12');
 }finally{raw.close();}
 mkdirSync(join(root,'backups'));
 for(const s of ['-wal','-shm','-journal'])assert.equal(existsSync(db+s),false,'fixture must be closed cleanly');
 return {dir,root,db};
}

test('V14 script refuses every mode on V15 code with exit 1, no change and no backup',async t=>{
 for(const schemaVersion of [12,13,14,15]){
  await t.test('V'+schemaVersion+' database',t=>{
   const f=fixture(t,schemaVersion),hash=sha(f.db);
   for(const mode of ['--plan','--apply','--import-ledger','--list-legacy-receipts']){
    const r=run(f.dir,mode);
    assert.equal(r.code,1,r.stdout+r.stderr);
    assert.equal(r.json.status,'refused');assert.equal(r.json.changed,false);
    // Without a legacy ledger file --import-ledger stops even earlier; either way nothing runs.
    assert.match(r.json.reason,mode==='--import-ledger'?/only targets schema V14; code is at V17|no legacy ledger file/:/only targets schema V14; code is at V17/);
   }
   assert.equal(sha(f.db),hash);
   assert.deepEqual(readdirSync(join(f.root,'backups')),[]);
  });
 }
});

test('V14 script usage errors still exit 2 before touching anything',t=>{
 const f=fixture(t,12),hash=sha(f.db);
 for(const args of [[],['--force'],['--apply','--plan']]){const r=run(f.dir,...args);assert.equal(r.code,2);assert.equal(r.json.status,'usage_error');}
 assert.equal(sha(f.db),hash);
});
