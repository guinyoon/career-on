#!/usr/bin/env python3
"""Integrated offline relay/worker boundary. No provider, auth or model paths."""
import importlib.util,json,os,pwd,socket,ssl,stat,struct,subprocess,sys,tempfile,time,uuid
from pathlib import Path
PY="/usr/bin/python3"
BWRAP="/opt/guinyoon-v1/runtime/vendor/x86_64-unknown-linux-musl/codex-resources/bwrap"
MODES=("normal","worker_failure","relay_failure","timeout")
def require(ok,message):
    if not ok:raise RuntimeError(message)
def peer(s):return struct.unpack("3i",s.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))[1]
def check_boundary(uid):
    require(os.getuid()==uid and uid!=0,"wrong uid")
    status=dict(x.split(":",1) for x in Path("/proc/self/status").read_text().splitlines() if ":" in x)
    require(status["NoNewPrivs"].strip()=="1" and all(int(status[k].strip(),16)==0 for k in ("CapInh","CapPrm","CapEff","CapBnd","CapAmb")),"privileges")
    for p in ("/mnt","/run/WSL","/init","/opt","/home","/root","/var","/etc/passwd"):
        require(not Path(p).exists(),"host path visible: "+p)
    require(not os.access("/fixture.py",os.W_OK),"script writable")
    require(not os.access("/usr/bin/python3",os.W_OK),"runtime writable")
    require(not Path("/proc/net/route").read_text().strip().splitlines()[1:],"network route")
def parser():
    spec=importlib.util.spec_from_file_location("observe","/observe.py")
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def relay(uid,worker,mode):
    check_boundary(uid)
    m=parser()
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as server:
        server.bind("/channel/socket");os.chmod("/channel/socket",0o660);server.listen(4);server.settimeout(5)
        # Reject the controller and a mismatched SNI, then accept the valid worker.
        for expected in ("peer","sni","valid"):
            with server.accept()[0] as s:
                s.settimeout(2)
                if peer(s)!=worker:
                    require(expected=="peer","unexpected peer");s.sendall(b"PEER_DENIED");continue
                require(expected!="peer","unauthorized peer accepted")
                try:m.hello(s,"chatgpt.com")
                except (ValueError,OSError):
                    require(expected=="sni","valid hello rejected");s.sendall(b"SNI_DENIED");continue
                require(expected=="valid","bad hello accepted");s.sendall(b"OK")
        print("RELAY_CHECKS_OK",flush=True)
        if mode=="relay_failure":sys.exit(19)
        if mode in ("worker_failure","timeout"):time.sleep(60)
def hello(host):
    i,o=ssl.MemoryBIO(),ssl.MemoryBIO()
    c=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT).wrap_bio(i,o,server_hostname=host)
    try:c.do_handshake()
    except ssl.SSLWantReadError:pass
    return o.read()
def worker(uid,relay_uid,mode):
    check_boundary(uid)
    for host,expected in (("example.com",b"SNI_DENIED"),("chatgpt.com",b"OK")):
        with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as s:
            s.settimeout(3);s.connect("/channel/socket");require(peer(s)==relay_uid,"wrong relay")
            s.sendall(hello(host));require(s.recv(64)==expected,"wrong relay response")
    print("WORKER_CHECKS_OK",flush=True)
    if mode=="worker_failure":sys.exit(17)
    if mode=="timeout":
        import signal
        signal.signal(signal.SIGTERM,signal.SIG_IGN);time.sleep(60)
def sandbox(root,uid,gid,role,other,mode):
    # Same mount boundary for both roles; account observation code is only loaded
    # for its pure SNI parser. No real account function is invoked.
    return [BWRAP,"--unshare-pid","--unshare-ipc","--unshare-uts","--die-with-parent","--cap-drop","ALL","--cap-add","CAP_SETUID","--cap-add","CAP_SETGID","--cap-add","CAP_SETPCAP",
            "--ro-bind","/usr","/usr","--symlink","usr/lib","/lib","--symlink","usr/lib64","/lib64","--symlink","usr/bin","/bin",
            "--proc","/proc","--dev","/dev","--tmpfs","/tmp","--dir","/etc","--ro-bind",str(root/"fixture.py"),"/fixture.py","--ro-bind",str(root/"observe.py"),"/observe.py",
            "--bind",str(root/"channel"),"/channel","--chdir","/","--clearenv","--setenv","PATH","/usr/bin:/bin","/usr/bin/setpriv","--reuid="+str(uid),"--regid="+str(gid),"--clear-groups","--no-new-privs","--bounding-set=-all","--inh-caps=-all","--ambient-caps=-all",PY,"-I","-B","/fixture.py",role,str(uid),str(other),mode]
def service(root,mode):
    root=Path(root);u=pwd.getpwnam("guinyoon-v1");r=pwd.getpwnam("guinyoon-v1-relay")
    require(u.pw_uid!=r.pw_uid and min(u.pw_uid,r.pw_uid)>0,"distinct uid")
    channel=root/"channel";channel.mkdir();os.chown(channel,r.pw_uid,u.pw_gid);channel.chmod(0o2750)
    cg=Path("/proc/self/cgroup").read_text().strip().split(":",2)[2]
    require(cg.startswith("/system.slice/guinyoon-integrated-fixture-"),"wrong cgroup")
    relay_proc=subprocess.Popen(sandbox(root,r.pw_uid,r.pw_gid,"relay",u.pw_uid,mode),stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,text=True)
    for _ in range(50):
        if (channel/"socket").exists():break
        require(relay_proc.poll() is None,"relay startup failed");time.sleep(.1)
    else:raise RuntimeError("relay timeout")
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as s:
        s.settimeout(2);s.connect(str(channel/"socket"));require(s.recv(64)==b"PEER_DENIED","peer check")
    worker_proc=subprocess.Popen(sandbox(root,u.pw_uid,u.pw_gid,"worker",r.pw_uid,mode),stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,text=True)
    require(worker_proc.stdout.readline().strip()=="WORKER_CHECKS_OK","worker checks failed")
    require(relay_proc.stdout.readline().strip()=="RELAY_CHECKS_OK","relay checks failed")
    # Record the complete observed service cgroup membership before controller exit.
    pids=(Path("/sys/fs/cgroup")/cg.lstrip("/")/"cgroup.procs").read_text().split()
    identities={}
    for pid in pids:
        try:identities[pid]=Path("/proc",pid,"stat").read_text().rsplit(")",1)[1].split()[19]
        except FileNotFoundError:pass
    print(json.dumps({"mode":mode,"cgroup":cg,"identities":identities,"peerDenied":True,"sniDenied":True,"validHelloAccepted":True,"bothMountBoundariesVerified":True}),flush=True)
    if mode=="worker_failure":require(worker_proc.wait(timeout=2)==17,"worker exit mismatch");sys.exit(17)
    if mode=="relay_failure":require(relay_proc.wait(timeout=2)==19,"relay exit mismatch");sys.exit(19)
    if mode=="timeout":time.sleep(60)
    require(worker_proc.wait(timeout=2)==0 and relay_proc.wait(timeout=2)==0,"normal exit mismatch")
def run(root,mode):
    unit="guinyoon-integrated-fixture-"+uuid.uuid4().hex
    p=subprocess.run(["/usr/bin/systemd-run","--wait","--pipe","--collect","--unit="+unit,"--property=PrivateNetwork=yes","--property=KillMode=control-group","--property=TimeoutStopSec=2s","--property=RuntimeMaxSec=10s","--property=UMask=0077",PY,"-I","-B",str(root/"fixture.py"),"service",str(root),mode],capture_output=True,text=True,timeout=20)
    expected={"normal":(0,"success"),"worker_failure":(17,"exit-code"),"relay_failure":(19,"exit-code"),"timeout":(1,"timeout")}[mode]
    require(p.returncode==expected[0] and "Finished with result: "+expected[1] in p.stderr,"unexpected unit result: "+str(p.returncode)+" "+p.stderr[-4000:])
    report=json.loads(p.stdout.strip())
    require(report["mode"]==mode and report["cgroup"]=="/system.slice/"+unit+".service","report mismatch")
    require(all(report.get(k) is True for k in ("peerDenied","sniDenied","validHelloAccepted","bothMountBoundariesVerified")),"missing checks")
    require(len(report["identities"])>=2,"missing cgroup process evidence")
    cg=Path("/sys/fs/cgroup")/report["cgroup"].lstrip("/")
    for _ in range(40):
        live=[]
        for pid,start in report["identities"].items():
            try:
                fields=Path("/proc",pid,"stat").read_text().rsplit(")",1)[1].split()
                if fields[19]==start and fields[0]!="Z":live.append(pid)
            except FileNotFoundError:pass
        remaining=(cg/"cgroup.procs").read_text().strip() if cg.exists() else ""
        if not live and not remaining:break
        time.sleep(.1)
    else:raise RuntimeError("cgroup residual")
    print(json.dumps({"mode":mode,"observedProcesses":len(report["identities"]),"cgroupEmpty":True,"peerDenied":True,"sniDenied":True,"validHelloAccepted":True,"bothMountBoundariesVerified":True,"fixtureOnly":True,"liveRelayVerified":False,"modelCalled":False,"executionAuthorized":False,"noGo":True}),flush=True)
def main():
    if len(sys.argv)==5 and sys.argv[1] in ("relay","worker") and sys.argv[4] in MODES:
        return (relay if sys.argv[1]=="relay" else worker)(int(sys.argv[2]),int(sys.argv[3]),sys.argv[4])
    if len(sys.argv)==4 and sys.argv[1]=="service" and sys.argv[3] in MODES:return service(sys.argv[2],sys.argv[3])
    require(len(sys.argv)==1 and os.getuid()==0,"operator only")
    for p in (Path(BWRAP),*Path(BWRAP).parents):
        s=p.lstat();require(s.st_uid==0 and not s.st_mode&0o022 and not p.is_symlink(),"untrusted bwrap path")
    for mode in MODES:
        with tempfile.TemporaryDirectory(prefix="guinyoon-integrated-fixture-",dir="/run") as d:
            root=Path(d);root.chmod(0o755)
            for source,dest in ((Path(__file__),root/"fixture.py"),(Path(__file__).with_name("wsl-contained-account-observation.py"),root/"observe.py")):
                dest.write_bytes(source.read_bytes());dest.chmod(0o444)
            run(root,mode)
if __name__=="__main__":main()
