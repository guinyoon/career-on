import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
export const SCHEMA_VERSION=17;
const V16_DIGEST='b31b9f80483e9fdbfb6af4fcd87dd348f6147c10dc7b1857dcae3efb5ccb606b';
// V17 (P1-K2) adds the iseol Discord state placement tables (discord-state-schema.mjs). V16 is pinned above.
const V15_DIGEST='78d3d22e4ab522c7cf40bdc2199022c8b7565d533d7bb9068baf203aba8d57cd';
// V16 adds workspace collection feeds and permanent failure publication receipts. V15 is pinned above.
const V14_DIGEST='72afac2afbd3b33525b29f0f4bd92ea5fb2e7118e0869ed89f57c9427d88275f';
// V14 (P1-D2) added the candidate ledger tables (candidate-ledger-schema.mjs).
const V13_DIGEST='bfc67725d3494acdc995d1eb756277df4cbef9dceacd3c296f7bcfa08fac2bf8';
const V12_DIGEST='dacf8e458cfc23140b7728e97caebfbe0f5477bf60d0092e463ab19691e7430d';
const V9_DIGEST='3ff3fd321d9ad97d80815ffcd4dd725a2803d855d8652264bbf5f17f6aca93c1';
const V10_DIGEST='aa04b215d984c0effe8bd5655cb0fdc12af730483ad22c2697ab192290650953';
const V11_DIGEST='0402ba8206e5ddeece64d81a56132c05bb829abaf31aa2d56a0d795a48f3d2e5';
const V8_DIGEST='674e321a9774f3200bc624ffe6e65d2e5f5909cee972c21aabda583d99529a00';
const V7_DIGEST='19e0a27e39e674dcfa69e433199d1387be6bc34a3ff5c9b8fc016e369ee61306';
const V6_DIGEST='a8bf603555c09689b818537f159eaf7fcea6da21ded5841299d1e6b339f6877a';
const V5_DIGEST='194fee9aefeda081fb5e2915c523853f1a5a9791965395c9d42027e75a5ad56a';
const V4_DIGEST='751d0cb55a1be158b860551c1663582bef1ca534aa87bee241ef064f242b9845';
const V3_DIGEST='03d04f42f92b92381e2bae02d482eb8944363e3e011e802cfdd87a05cda2dc43';
const V2_DIGEST='3caa95c776659c6a6f3c7a8cc3fa077d39af8b339d7450020e6f9669257a61ba';
const V1_DIGEST='d672e685240a2af0c1c94f1899e9f7f488dcdcd95cb41136afec2ea4f7ae37f5';
const base=`
CREATE TABLE IF NOT EXISTS principal(id TEXT PRIMARY KEY, workspace TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL, scopes TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS calendar(id TEXT PRIMARY KEY, workspace TEXT NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL, start_day TEXT, end_day TEXT, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS calendar_range ON calendar(workspace,start_day,end_day);
CREATE TABLE IF NOT EXISTS calendar_history(event_id TEXT NOT NULL, workspace TEXT NOT NULL, version INTEGER NOT NULL, actor TEXT NOT NULL, at TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(event_id,version), FOREIGN KEY(event_id) REFERENCES calendar(id));
`;
export const BASE_SCHEMA=base;
const objects=db=>db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all().map(r=>({...r,sql:r.sql?.trim()??null}));
const normalize=s=>s?.replace(/\s+/g,' ').trim()??null;
const signature=r=>JSON.stringify([r.type,r.name,r.tbl_name,normalize(r.sql)]);
const validate=(actual,expected,{allowMissing=false}={})=>{
 const known=new Map(expected.map(x=>[x.name,signature(x)])),seen=new Set();
 for(const r of actual){if(known.get(r.name)!==signature(r))throw Error('unexpected or incompatible schema object: '+r.name);seen.add(r.name);}
 if(!allowMissing&&expected.some(r=>!seen.has(r.name)))throw Error('schema objects missing');
};
export function schemaManifest(schemas){
 const db=new DatabaseSync(':memory:');
 try{db.exec(base);for(const schema of schemas)db.exec(schema);const expected=objects(db);return {version:SCHEMA_VERSION,expected,digest:createHash('sha256').update(JSON.stringify(expected.map(signature))).digest('hex')};}finally{db.close();}
}
export function inspectSchema(db,schemas){
 const {expected,digest,version}=schemaManifest(schemas),current=db.prepare('PRAGMA user_version').get().user_version,actual=objects(db);
 if(!Number.isInteger(current)||current<0||current>version)throw Error('unsupported database version');
 if(current>=1&&current<SCHEMA_VERSION){const previous=schemaManifest(schemas.slice(0,current-SCHEMA_VERSION));if(previous.digest!==({1:V1_DIGEST,2:V2_DIGEST,3:V3_DIGEST,4:V4_DIGEST,5:V5_DIGEST,6:V6_DIGEST,7:V7_DIGEST,8:V8_DIGEST,9:V9_DIGEST,10:V10_DIGEST,11:V11_DIGEST,12:V12_DIGEST,13:V13_DIGEST,14:V14_DIGEST,15:V15_DIGEST,16:V16_DIGEST})[current])throw Error('migration baseline mismatch');validate(actual,previous.expected);}else validate(actual,expected,{allowMissing:current===0});
 return {version:current,targetVersion:version,existingObjects:actual.length,expectedObjects:expected.length,missingObjects:expected.length-actual.length,schemaDigest:digest,compatible:true};
}
export function migrateSchema(db,schemas,{initialize=false,allowLegacyMigration=true,verifyBeforeCommit=null}={}){
 db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; BEGIN IMMEDIATE');
 try{
  const before=inspectSchema(db,schemas);
  if(!initialize&&before.existingObjects===0)throw Error('existing enterprise database is empty');
  if(!initialize&&!allowLegacyMigration&&before.version!==SCHEMA_VERSION)throw Error('explicit reviewed migration required before normal startup');
  if(db.prepare('PRAGMA foreign_key_check').get())throw Error('foreign key integrity failed');
  db.exec(base);for(const s of schemas)db.exec(s);
  const {expected,digest}=schemaManifest(schemas);
  validate(objects(db),expected);
  if(db.prepare('PRAGMA foreign_key_check').get())throw Error('foreign key integrity failed');
  if(verifyBeforeCommit!==null){if(typeof verifyBeforeCommit!=='function')throw Error('invalid migration verification');verifyBeforeCommit(db,before);}
  db.exec('PRAGMA user_version='+SCHEMA_VERSION+'; COMMIT');
  return {from:before.version,to:SCHEMA_VERSION,schemaDigest:digest,addedObjects:before.missingObjects};
 }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e;}
}
