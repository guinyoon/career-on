import { Store } from './store.mjs';
import { Ops } from './ops.mjs';
import { SCHEDULE_OBSERVATIONS } from './observations.mjs';
import { readFileSync } from 'node:fs';
import { resolve,join } from 'node:path';
const root=resolve('.enterprise-data'),store=new Store(root);
try{const p=store.authenticate(readFileSync(join(root,'founder.token'),'utf8').trim());console.log(JSON.stringify(new Ops(store).importObservations(p,SCHEDULE_OBSERVATIONS)));}finally{store.close();}
