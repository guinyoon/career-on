#!/usr/bin/env python3
"""Synthetic-only containment probe. No real profile, model or Windows process used."""
import json,os,pwd,stat,subprocess,sys,tempfile,time,socket,struct,shutil
PY="/usr/bin/python3"
SETPRIV="/usr/bin/setpriv"
def require(ok,why):
    if not ok: raise RuntimeError(why)
def priv(uid,gid):
    return [SETPRIV,"--reuid="+str(uid),"--regid="+str(gid),"--clear-groups","--no-new-privs","--bounding-set=-all","--inh-caps=-all","--ambient-caps=-all"]
def status():
    return dict(x.split(":",1) for x in open("/proc/self/status") if ":" in x)
def flags():
    s=status()
    return s["NoNewPrivs"].strip()=="1" and all(int(s[k].strip(),16)==0 for k in ("CapInh","CapPrm","CapEff","CapBnd","CapAmb"))
def peer(sock): return struct.unpack("3i",sock.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))
def relay(path,secret,worker_uid):
    require(flags(),"relay privilege flags")
    require(not os.access(secret,os.R_OK),"relay can read synthetic profile")
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as s:
        s.bind(path);os.chmod(path,0o660);s.listen(1);s.settimeout(8)
        with s.accept()[0] as c:
            require(peer(c)[1]==worker_uid,"unexpected relay peer")
            require(c.recv(16)==b"CANARY","unexpected payload")
            c.sendall(b"OK")
def worker(path,secret,relay_uid,host_pid,host_ipc):
    require(flags(),"worker privilege flags")
    require(open(secret).read()=="SYNTHETIC_ONLY","worker cannot read own fake profile")
    require(not os.path.exists("/mnt/c"),"Windows drive visible")
    require(not os.path.exists("/run/WSL"),"WSL socket directory visible")
    require(not os.path.exists("/proc/"+host_pid),"host PID visible")
    require(os.readlink("/proc/self/ns/ipc")!=host_ipc,"IPC namespace unchanged")
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as c:
        c.settimeout(5);c.connect(path)
        require(peer(c)[1]==relay_uid and relay_uid!=os.getuid(),"relay UID not separate")
        c.sendall(b"CANARY");require(c.recv(2)==b"OK","relay canary failed")
    p=subprocess.Popen([PY,"-I","-B","-c","import time;time.sleep(60)"],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True)
    # Intentional orphan in synthetic PID namespace; PID 1 exit must kill it.
    print(json.dumps({"distinctUID":True,"nnpAndCaps":True,"fakeProfileAllowed":True,"windowsMountHidden":True,"wslSocketPathHidden":True,"hostPidHidden":True,"ipcNamespaceSeparate":True,"detachedChildStarted":p.pid>0,"modelCalled":False}),flush=True)
def inner(path,secret,uid,gid,r_uid,host_pid,host_ipc):
    require(os.getpid()==1,"fresh PID namespace required")
    require(subprocess.check_output(["/usr/bin/findmnt","-n","-o","PROPAGATION","/"],text=True).strip()=="private","private mount required")
    for p in ("/mnt","/run","/tmp"):
        subprocess.run(["/usr/bin/mount","-t","tmpfs","-o","size=1m,nosuid,nodev,noexec","tmpfs",p],check=True)
    subprocess.run([*priv(uid,gid),PY,"-I","-B",__file__,"worker",path,secret,str(r_uid),host_pid,host_ipc],check=True,timeout=10)
def main():
    if len(sys.argv)>1:
        mode=sys.argv[1];a=sys.argv[2:]
        if mode=="relay":return relay(a[0],a[1],int(a[2]))
        if mode=="worker":return worker(a[0],a[1],int(a[2]),a[3],a[4])
        if mode=="inner":return inner(a[0],a[1],int(a[2]),int(a[3]),int(a[4]),a[5],a[6])
        raise RuntimeError("invalid probe mode")
    require(os.getuid()==0,"root fixture controller required")
    u=pwd.getpwnam("guinyoon-v1");r=pwd.getpwnam("nobody")
    require(u.pw_uid!=r.pw_uid and u.pw_uid!=0 and r.pw_uid!=0,"distinct fixture UIDs")
    with tempfile.TemporaryDirectory(prefix="guinyoon-review-",dir="/var/tmp") as base:
        os.chmod(base,0o711);profile=base+"/profile";os.mkdir(profile,0o700);os.chown(profile,u.pw_uid,u.pw_gid)
        secret=profile+"/synthetic.txt";open(secret,"w").write("SYNTHETIC_ONLY");os.chown(secret,u.pw_uid,u.pw_gid);os.chmod(secret,0o400)
        relay_dir=base+"/relay";os.mkdir(relay_dir,0o750);os.chown(relay_dir,r.pw_uid,u.pw_gid);os.chmod(relay_dir,0o2750);path=relay_dir+"/socket"
        proc=subprocess.Popen([*priv(r.pw_uid,r.pw_gid),PY,"-I","-B",__file__,"relay",path,secret,str(u.pw_uid)],stdin=subprocess.DEVNULL)
        try:
            for _ in range(50):
                if os.path.exists(path):break
                require(proc.poll() is None,"relay failed")
                time.sleep(.1)
            require(os.path.exists(path),"relay socket unavailable")
            host_pid=str(os.getpid());host_ipc=os.readlink("/proc/self/ns/ipc")
            # Root fixture controller is outside the PID namespace. --kill-child applies only to this synthetic unit.
            subprocess.run(["/usr/bin/unshare","--pid","--ipc","--mount","--mount-proc","--net","--fork","--kill-child","--propagation","private",PY,"-I","-B",__file__,"inner",path,secret,str(u.pw_uid),str(u.pw_gid),str(r.pw_uid),host_pid,host_ipc],check=True,timeout=20)
            require(proc.wait(timeout=3)==0,"relay UID/flags/fake profile check failed")
            print(json.dumps({"relayExited":True,"relayDeniedFakeProfile":True,"pidNamespaceExited":True,"fixtureOnly":True,"completeIsolationProven":False,"modelCalled":False}),flush=True)
        finally:
            if proc.poll() is None:proc.kill();proc.wait()
if __name__=="__main__":main()
