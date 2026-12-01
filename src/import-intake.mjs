import { Store } from './store.mjs';
import { WorkStore } from './work.mjs';
import { INITIAL_INTAKE } from './intake.mjs';
import { readFileSync } from 'node:fs';
import { resolve,join } from 'node:path';
const root=resolve('.enterprise-data'),store=new Store(root);
try{
 const principal=store.authenticate(readFileSync(join(root,'founder.token'),'utf8').trim());
 const result=new WorkStore(store).importIntake(principal,INITIAL_INTAKE);
 console.log(JSON.stringify(result));
}finally{store.close();}
