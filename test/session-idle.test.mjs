import test from 'node:test';
import assert from 'node:assert/strict';
import {createIdleSession} from '../web/session-idle.mjs';
function scheduler(){
 let now=0,id=0,queue=new Map();
 const schedule=(fn,ms)=>{const item={id:++id,fn,at:now+ms};queue.set(item.id,item);return item.id;};
 const cancel=key=>queue.delete(key);
 const advance=ms=>{now+=ms;let guard=0;while(guard++<20){const due=[...queue.values()].filter(x=>x.at<=now).sort((a,b)=>a.at-b.at)[0];if(!due)break;queue.delete(due.id);due.fn();}};
 return {clock:()=>now,schedule,cancel,advance,pending:()=>queue.size};
}
test('idle timer resets on activity and expires only after the full inactivity window',()=>{
 const s=scheduler();let expired=0;
 const idle=createIdleSession({onExpire:()=>expired++,clock:s.clock,schedule:s.schedule,cancel:s.cancel,idleMs:15000});
 idle.start();assert.equal(s.pending(),1);
 s.advance(10000);idle.touch();s.advance(14999);assert.equal(expired,0);
 s.advance(1);assert.equal(expired,1);assert.equal(idle.status().active,false);assert.equal(s.pending(),0);
});
test('logout cancels expiry and activity cannot revive a stopped session',()=>{
 const s=scheduler();let expired=0;
 const idle=createIdleSession({onExpire:()=>expired++,clock:s.clock,schedule:s.schedule,cancel:s.cancel,idleMs:15000});
 idle.start();idle.stop();idle.touch();s.advance(60000);
 assert.equal(expired,0);assert.equal(s.pending(),0);assert.equal(idle.status().active,false);
});
test('idle session rejects unsafe policies and duplicate starts',()=>{
 const s=scheduler();const args={onExpire:()=>{},clock:s.clock,schedule:s.schedule,cancel:s.cancel};
 assert.throws(()=>createIdleSession({...args,idleMs:0}));
 const idle=createIdleSession(args);idle.start();assert.throws(()=>idle.start());idle.stop();
});
