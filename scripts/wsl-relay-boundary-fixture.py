#!/usr/bin/env python3
"""Synthetic relay boundary and failure cleanup only. No credentials or provider."""
import errno,json,os,pwd,signal,socket,stat,subprocess,sys,tempfile,time,uuid
from pathlib import Path
PY="/usr/bin/python3"
RELAY="guinyoon-v1-relay"
MODES=("normal","failure","timeout")
def require(ok,why):
    if not ok: raise RuntimeError(why)
def denied(path,mode):
    try:
        fd=os.open(path,mode)
    except OSError as e:
        require(e.errno in (errno.EACCES,errno.EPERM,errno.EROFS,errno.ENOENT),"unexpected denial errno")
        return
    os.close(fd)
    raise RuntimeError("unexpected fixture access")
def identity(pid):
    try:
        fields=Path("/proc/"+str(pid)+"/stat").read_text().rsplit(")",1)[1].split()
        return fields[19],fields[0]
    except FileNotFoundError:return None
def service(root,mode):
    root=Path(root)
    require(os.getuid()==pwd.getpwnam(RELAY).pw_uid and os.getuid()!=0,"relay UID mismatch")
    status=dict(x.split(":",1) for x in Path("/proc/self/status").read_text().splitlines() if ":" in x)
    require(status["NoNewPrivs"].strip()=="1" and all(int(status[k],16)==0 for k in ("CapInh","CapPrm","CapEff","CapBnd","CapAmb")),"privilege boundary")
    require((root/"public").read_text()=="POSITIVE_CONTROL","read control")
    denied(root/"hidden"/"canary",os.O_RDONLY)
    denied(root/"public",os.O_WRONLY)
    # These checks only inspect path visibility; never open real auth or execute interop.
    for p in ("/mnt/c","/run/WSL","/opt/guinyoon-v1/profile/auth.json","/init"):
        require(not os.access(p,os.R_OK),"protected path readable: "+p)
    try:
        with socket.socket(socket.AF_INET,socket.SOCK_STREAM):pass
    except OSError as e:require(e.errno in (errno.EAFNOSUPPORT,errno.EPERM,errno.EACCES),"unexpected socket error")
    else:raise RuntimeError("offline relay created INET socket")
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM):pass
    # Timeout child ignores TERM; normal and failure controls respond to TERM.
    child=subprocess.Popen([PY,"-I","-B","-c","import signal,time;"+("signal.signal(signal.SIGTERM,signal.SIG_IGN);" if mode=="timeout" else "")+"print('READY',flush=True);time.sleep(60)"],start_new_session=True,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
    require(child.stdout.readline().strip()=="READY","child not ready")
    child.stdout.close()
    ident=identity(child.pid);require(ident is not None,"child missing")
    print(json.dumps({"mode":mode,"pid":child.pid,"start":ident[0],"relayUidVerified":True,"syntheticReadDenied":True,"syntheticWriteDenied":True,"protectedPathsNotReadable":True,"offlineInetDenied":True}),flush=True)
    if mode=="failure":sys.exit(17)
    if mode=="timeout":time.sleep(60)
def check(root,mode):
    unit="guinyoon-relay-fixture-"+uuid.uuid4().hex
    props=["User="+RELAY,"NoNewPrivileges=yes","CapabilityBoundingSet=","PrivateNetwork=yes","RestrictAddressFamilies=AF_UNIX","ProtectSystem=strict","ProtectHome=yes","PrivateTmp=yes","PrivateDevices=yes","InaccessiblePaths="+str(root/"hidden")+" -/mnt -/run/WSL -/opt/guinyoon-v1/profile -/opt/guinyoon-v1/home -/init","KillMode=control-group","SendSIGKILL=yes","TimeoutStopSec=2s","RuntimeMaxSec=5s","UMask=0077"]
    cmd=["/usr/bin/systemd-run","--wait","--pipe","--collect","--unit="+unit,*["--property="+x for x in props],PY,"-I","-B",str(root/"fixture.py"),"service",str(root),mode]
    p=subprocess.run(cmd,capture_output=True,text=True,timeout=20)
    require((p.returncode==0)==(mode=="normal"),"unexpected service exit: "+str(p.returncode)+" "+p.stderr[:400])
    expected={"normal":"success","failure":"exit-code","timeout":"timeout"}[mode]
    require("Finished with result: "+expected in p.stderr,"unexpected systemd result: "+p.stderr[:600])
    r=json.loads(p.stdout.strip())
    require(r.get("mode")==mode and all(r.get(k) is True for k in ("relayUidVerified","syntheticReadDenied","syntheticWriteDenied","protectedPathsNotReadable","offlineInetDenied")),"fixture report invalid")
    for _ in range(40):
        ident=identity(r["pid"])
        if ident is None or ident[0]!=r["start"] or ident[1]=="Z":break
        time.sleep(.1)
    else:raise RuntimeError("detached child still live")
    print(json.dumps({**r,"serviceResult":expected,"serviceExitCode":p.returncode,"detachedChildNoLongerLive":True,"fixtureOnly":True,"productionRelayVerified":False,"windowsInteropVerified":False,"modelCalled":False,"executionAuthorized":False,"noGo":True}),flush=True)
def main():
    if len(sys.argv)==4 and sys.argv[1]=="service" and sys.argv[3] in MODES:return service(sys.argv[2],sys.argv[3])
    require(len(sys.argv)==1 and os.getuid()==0,"fixture operator only")
    u=pwd.getpwnam(RELAY)
    require(u.pw_uid!=0 and u.pw_shell=="/usr/sbin/nologin","dedicated relay required")
    with tempfile.TemporaryDirectory(prefix="guinyoon-relay-fixture-",dir="/run") as d:
        root=Path(d);root.chmod(0o755)
        script=root/"fixture.py";script.write_bytes(Path(__file__).read_bytes());script.chmod(0o444)
        (root/"public").write_text("POSITIVE_CONTROL");(root/"public").chmod(0o666)
        (root/"hidden").mkdir(mode=0o755);(root/"hidden"/"canary").write_text("SYNTHETIC_ONLY");(root/"hidden"/"canary").chmod(0o444)
        # Outside sandbox both controls are accessible to the same relay UID.
        subprocess.run(["/usr/bin/setpriv","--reuid="+str(u.pw_uid),"--regid="+str(u.pw_gid),"--clear-groups",PY,"-I","-B","-c","import os,sys;assert open(sys.argv[1]).read()=='SYNTHETIC_ONLY';assert os.access(sys.argv[2],os.W_OK)",str(root/"hidden"/"canary"),str(root/"public")],check=True,timeout=5)
        for mode in MODES:check(root,mode)
if __name__=="__main__":main()
