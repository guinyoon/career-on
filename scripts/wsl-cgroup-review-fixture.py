"""Transient systemd control-group cleanup fixture: no provider or auth."""
import os,subprocess,sys,time,json,uuid
PY="/usr/bin/python3"
def child(mode):
    p=subprocess.Popen([PY,"-I","-B","-c","import time;time.sleep(60)"],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True)
    with open("/proc/"+str(p.pid)+"/stat") as f: start=f.read().rsplit(")",1)[1].split()[19]
    print(json.dumps({"pid":p.pid,"start":start}),flush=True)
    if mode=="timeout":time.sleep(60)
def check(mode):
    unit="guinyoon-review-fixture-"+uuid.uuid4().hex
    cmd=["/usr/bin/systemd-run","--quiet","--wait","--pipe","--collect","--unit="+unit,
         "--property=KillMode=control-group","--property=TimeoutStopSec=2s","--property=RuntimeMaxSec=3s",
         "--property=NoNewPrivileges=yes","--property=CapabilityBoundingSet=","--property=PrivateNetwork=yes",
         "--property=User=nobody",PY,"-I","-B",__file__,"child",mode]
    p=subprocess.run(cmd,capture_output=True,text=True,timeout=15)
    if (p.returncode==0)!=(mode=="normal"):raise RuntimeError("unexpected systemd exit: "+str(p.returncode)+" "+p.stderr[:200])
    r=json.loads(p.stdout.strip())
    for _ in range(30):
        try:
            with open("/proc/"+str(r["pid"])+"/stat") as f:s=f.read().rsplit(")",1)[1].split()
            live=s[19]==r["start"] and s[0]!="Z"
        except FileNotFoundError:live=False
        if not live:break
        time.sleep(.1)
    if live:raise RuntimeError("detached fixture child still live")
    print(json.dumps({"mode":mode,"detachedChildNoLongerLive":True,"fixtureOnly":True,"modelCalled":False}),flush=True)
if __name__=="__main__":
    if len(sys.argv)==3 and sys.argv[1]=="child":child(sys.argv[2])
    elif len(sys.argv)==1:
        check("normal");check("timeout")
    else:raise RuntimeError("invalid fixture mode")
