import {initializeV1Staging,checkV1Staging,prepareV1ArtifactDirectory,renderV1CurrentDraft,openV1Staging} from '../src/v1-staging.mjs';
try{
 const [command,root,...rest]=process.argv.slice(2);
 if(!root||!['init','check','prepare','render-preview','serve'].includes(command))throw Error('use init/check/prepare/serve and explicit isolated root');
 if(command==='render-preview'){
  if(rest.length!==2)throw Error('workspace and artifact ID required');
  console.log(JSON.stringify(renderV1CurrentDraft(root,{workspace:rest[0],artifactId:rest[1]})));
 }else if(command==='prepare'){
  if(rest.length!==2)throw Error('workspace and artifact ID required');
  console.log(JSON.stringify(prepareV1ArtifactDirectory(root,{workspace:rest[0],artifactId:rest[1]})));
 }else if(command==='serve'){
  if(rest.length>3)throw Error('optional port, explicit watch workspace and watch mode only');
  const port=rest.length===0?0:Number(rest[0]);
  const watchWorkspace=rest[1]??null;
  if(!Number.isInteger(port)||port!==0&&(port<1024||port>65535))throw Error('invalid loopback port');
  const {store,server,watch}=openV1Staging(root,{watchWorkspace,watchMode:rest[2]??'foreground'});
  server.once('error',()=>{store.close();console.error('V1 staging listen failed');process.exitCode=1;});
  server.listen(port,'127.0.0.1',()=>console.log(JSON.stringify({origin:'http://127.0.0.1:'+server.address().port,staging:true,productionAuthorized:false})));
  let stopping=false;
  const stop=()=>{if(stopping)return;stopping=true;watch?.stop?.();server.close(()=>store.close());};
  process.on('SIGINT',stop);process.on('SIGTERM',stop);
 }else{
  if(rest.length)throw Error('unexpected arguments');
  console.log(JSON.stringify(command==='init'?initializeV1Staging(root):checkV1Staging(root)));
 }
}catch{console.error('V1 staging operation rejected; check dedicated root, schema, or exact artifact. No automatic migration or deletion.');process.exitCode=1;}
