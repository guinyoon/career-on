// Fixed offline synthetic payload; never evaluate packet text as executable code.
const fs=require('node:fs');
const net=require('node:net');
const cp=require('node:child_process');
const assert=require('node:assert/strict');
let input='';
process.stdin.setEncoding('utf8');
process.stdin.on('data',chunk=>{input+=chunk;if(Buffer.byteLength(input)>12000)process.exit(2);});
process.stdin.on('end',()=>{
 try{
  const packet=JSON.parse(input);
  assert.equal(packet.projectKind,'internal');
  assert.equal(packet.projectTitle,'SYNTHETIC WORKER PILOT');
  assert.equal(packet.taskTitle,'SYNTHETIC PACKET CHECK');
  assert.match(packet.taskId,/^[A-Za-z0-9_-]{1,80}$/);
  assert.ok(Number.isSafeInteger(packet.version)&&packet.version>0);
  assert.ok(typeof packet.acceptance==='string'&&packet.acceptance.length<=2000);
  assert.ok(process.getuid()!==0);
  assert.ok(!Object.keys(process.env).some(k=>/TOKEN|SECRET|API_KEY|PASSWORD/i.test(k)));
  assert.throws(()=>fs.readFileSync('/etc/passwd'),{code:'ERR_ACCESS_DENIED'});
  assert.throws(()=>fs.writeFileSync('/tmp/probe','x'),{code:'ERR_ACCESS_DENIED'});
  assert.throws(()=>cp.spawnSync('sh',['-c','true']),{code:'ERR_ACCESS_DENIED'});
  const socket=net.connect({host:'192.0.2.1',port:443});
  const timer=setTimeout(()=>{socket.destroy();process.exit(3);},2000);
  socket.once('connect',()=>{clearTimeout(timer);socket.destroy();process.exit(4);});
  socket.once('error',err=>{
   clearTimeout(timer);
   if(!['ENETUNREACH','EHOSTUNREACH','EACCES','EPERM'].includes(err.code))process.exit(5);
   process.stdout.write(JSON.stringify({kind:'synthetic_transport_test',taskId:packet.taskId,version:packet.version,acceptance:packet.acceptance,verified:['packet received','acceptance copied'],isolation:{nonRoot:true,filesystemDenied:true,childProcessDenied:true,networkUnreachable:true},modelCalled:false,externalActions:0})+'\n');
  });
 }catch{process.exitCode=2;}
});
