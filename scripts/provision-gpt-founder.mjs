import {existsSync,writeFileSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {Store} from '../src/store.mjs';

const root=resolve('.enterprise-data'),tokenPath=join(root,'gpt-founder.token');
if(process.argv.length!==3||process.argv[2]!=='--create')throw Error('explicit --create required');
if(existsSync(tokenPath))throw Error('GPT founder token already exists; refusing overwrite');
const store=new Store(root);let created=false;
const scopes=['chat:read','chat:write','chat:manage','work:read','work:write','work:review','agent-account:read','agent-account:manage'];
try{
 if(store.db.prepare('SELECT 1 FROM principal WHERE id=?').get('local-founder-gpt'))throw Error('GPT founder principal already exists');
 store.db.exec('BEGIN IMMEDIATE');
 try{
  const token=store.provision({id:'local-founder-gpt',workspace:'guinyoon',scopes});
  writeFileSync(tokenPath,token+'\n',{flag:'wx',mode:0o600});
  created=true;store.db.exec('COMMIT');
 }catch(e){if(store.db.isTransaction)store.db.exec('ROLLBACK');if(created)rmSync(tokenPath,{force:true});throw e;}
 console.log(JSON.stringify({status:'created',principalId:'local-founder-gpt',workspace:'guinyoon',tokenFile:tokenPath,scopes,tokenPrinted:false,modelCalled:false,additionalSpendKrw:0},null,2));
}finally{store.close();}
