import { Store } from './store.mjs';
import { writeFileSync } from 'node:fs';
import { resolve,join } from 'node:path';
const root=resolve('.enterprise-data');
const store=new Store(root,{initialize:true});
try {
  const token=store.provision({id:'local-founder',workspace:'guinyoon',scopes:[
    'calendar:read','calendar:write','work:read','work:write','work:review',
    'chat:read','chat:write','chat:manage','agent-account:read','agent-account:manage'
  ]});
  writeFileSync(join(root,'founder.token'),token+'\n',{flag:'wx',mode:0o600});
  console.log('Local pilot initialized. Token saved in .enterprise-data/founder.token (never commit or share).');
} finally {store.close();}
