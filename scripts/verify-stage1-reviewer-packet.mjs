import {verifyStage1ReviewPacket} from '../src/academy-review-packet-verify.mjs';
try{
 const result=verifyStage1ReviewPacket(process.argv[2]??'');
 process.stdout.write(JSON.stringify(result,null,2)+'\n');
}catch(error){
 console.error('Stage-one reviewer packet integrity verification failed:',error.message);
 process.exitCode=1;
}
