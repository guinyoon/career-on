export function createIdleSession({onExpire,clock=Date.now,schedule=setTimeout,cancel=clearTimeout,idleMs=900000}={}){
 if(typeof onExpire!=='function'||typeof clock!=='function'||typeof schedule!=='function'||typeof cancel!=='function'||!Number.isSafeInteger(idleMs)||idleMs<1000||idleMs>3600000)throw Error('invalid idle session policy');
 let active=false,lastActivity=0,timer=null;
 const clear=()=>{if(timer!==null){cancel(timer);timer=null;}};
 const expire=()=>{
  if(!active)return;
  const remaining=idleMs-(clock()-lastActivity);
  if(remaining<=0){active=false;timer=null;onExpire();return;}
  timer=schedule(expire,remaining);
 };
 return Object.freeze({
  start(){if(active)throw Error('idle session already active');active=true;lastActivity=clock();clear();timer=schedule(expire,idleMs);},
  touch(){if(!active)return;lastActivity=clock();clear();timer=schedule(expire,idleMs);},
  stop(){active=false;clear();lastActivity=0;},
  status(){return {active,lastActivity,idleMs,timerActive:timer!==null};}
 });
}
