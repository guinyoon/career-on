#!/usr/bin/env python3
"""Integrated native Codex preflight, entirely offline and credential-free; NO-GO."""
import hashlib,importlib.util,json,os,pwd,socket,stat,struct,subprocess,sys,tempfile,time,uuid
from pathlib import Path
PY="/usr/bin/python3"
BASE=Path("/opt/guinyoon-v1")
BIN=BASE/"runtime/vendor/x86_64-unknown-linux-musl/bin/codex"
EXPECTED="ad83b94c093f0cdd8176a6bc8005a461bdf23a759863e157d40f562b8a9d664d"
def require(x,m):
    if not x:raise RuntimeError(m)
def digest(p):
    with open(p,"rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def verify_binary():
    for p in [BIN,*BIN.parents]:
        s=p.lstat()
        require(s.st_uid==0 and not s.st_mode&0o022 and not p.is_symlink(),"untrusted binary path")
    s=BIN.stat()
    require(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and digest(BIN)==EXPECTED,"binary digest mismatch")
def module():
    p=Path(__file__).with_name("wsl-account-network.py")
    s=p.lstat();require(stat.S_ISREG(s.st_mode) and s.st_uid==0 and not s.st_mode&0o022 and s.st_nlink==1,"untrusted preflight module")
    spec=importlib.util.spec_from_file_location("candidate",p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
    return m
def priv(uid,gid):
    return ["/usr/bin/setpriv","--reuid="+str(uid),"--regid="+str(gid),"--clear-groups","--no-new-privs","--bounding-set=-all","--inh-caps=-all","--ambient-caps=-all"]
def flags():
    s=dict(x.split(":",1) for x in open("/proc/self/status") if ":" in x)
    return s["NoNewPrivs"].strip()=="1" and all(int(s[k].strip(),16)==0 for k in ("CapInh","CapPrm","CapEff","CapBnd","CapAmb"))
def peer(c):return struct.unpack("3i",c.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))[1]
def relay(path,worker_uid,secret):
    require(flags() and not os.access(secret,os.R_OK),"relay isolation failed")
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as s:
        s.bind(path);os.chmod(path,0o660);s.listen(1);s.settimeout(20)
        with s.accept()[0] as c:
            c.settimeout(3)
            require(peer(c)==worker_uid and c.recv(16)==b"CANARY","relay peer or input denied")
            c.sendall(b"OK")
def run_native(args,env,work,timeout=12):
    p=subprocess.run([str(BIN),*args],env=env,cwd=work,capture_output=True,text=True,timeout=timeout)
    require(len(p.stdout)+len(p.stderr)<=65536,"native output limit")
    return p
def worker(root,relay_uid,host_pid,host_ipc):
    require(flags(),"worker privilege flags")
    require(not Path("/mnt/c").exists() and not Path("/run/WSL").exists() and not Path("/proc/"+host_pid).exists(),"host paths visible")
    require(os.readlink("/proc/self/ns/ipc")!=host_ipc,"IPC unchanged")
    require(not (BASE/"profile/auth.json").exists(),"real auth visible")
    require(not (BASE/"home/.codex").exists(),"real home visible")
    require(not Path(root+"/profile/auth.json").exists(),"fixture credential present")
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as c:
        c.settimeout(5);c.connect(root+"/relay/socket")
        require(peer(c)==relay_uid and relay_uid!=os.getuid(),"relay UID mismatch")
        c.sendall(b"CANARY");require(c.recv(2)==b"OK","relay canary")
    # No external egress or real auth: actual CLI runs with only a synthetic configuration.
    env={"PATH":"/usr/bin:/bin","HOME":root+"/home","CODEX_HOME":root+"/profile","SSL_CERT_FILE":"/etc/ssl/certs/ca-certificates.crt"}
    m=module();work=root+"/work"
    version=run_native(["--version"],env,work)
    require(version.returncode==0 and version.stdout.strip()=="codex-cli 0.172.0","native version mismatch")
    f=run_native([*m.pilot_flags(),"features","list"],env,work)
    require(f.returncode==0,"native feature command failed: "+f.stderr[:600])
    values={x.split()[0]:x.split()[-1] for x in f.stdout.splitlines() if len(x.split())>=3}
    require(all(values.get(k)=="false" for k in m.PILOT_FEATURES),"native feature restriction mismatch")
    p=run_native(["mcp","list","--json"],env,work)
    require(p.returncode==0 and json.loads(p.stdout)==[],"MCP inventory not empty or unsupported: "+p.stderr[:400])
    def sandbox(cmd):return run_native(["sandbox","-P","guinyoon_v1","-C",work,"--",*cmd],env,work)
    yes=sandbox(["/bin/cat",work+"/canary.txt"])
    require(yes.returncode==0 and yes.stdout=="GUINYOON_REVIEW_CANARY","native sandbox positive control failed: "+yes.stderr[:600])
    no=sandbox(["/bin/cat",root+"/profile/synthetic-secret"])
    require(no.returncode!=0 and "SYNTHETIC_ONLY" not in no.stdout,"native sandbox profile read not denied")
    code="import socket,sys\nfor f,a in [(socket.AF_UNIX,sys.argv[1]),(socket.AF_INET,('1.1.1.1',443))]:\n try:\n  with socket.socket(f,socket.SOCK_STREAM) as s:s.settimeout(1);s.connect(a)\n except OSError:pass\n else:sys.exit(2)\nprint('DENIED')"
    net=sandbox([PY,"-I","-B","-c",code,root+"/relay/socket"])
    require(net.returncode==0 and net.stdout.strip()=="DENIED","native sandbox network canary failed")
    print(json.dumps({"nativeVersionVerified":True,"binarySha256":EXPECTED,"managedFeaturesVerified":len(m.PILOT_FEATURES),"configuredMcpServers":0,"sandboxReadVerified":True,"sandboxProfileDenied":True,"sandboxNetworkDenied":True,"distinctRelayUID":True,"noNewPrivilegesAndZeroCaps":True,"pidIpcAndHostPathsIsolated":True,"credentialFree":True,"modelCalled":False,"executionAuthorized":False,"realProviderToolInventoryVerified":False,"billingVerified":False}),flush=True)
def inner(root,uid,gid,relay_uid,host_pid,host_ipc):
    require(os.getpid()==1,"fresh PID namespace required")
    os.chmod(root+"/managed",0o755);m=module();old_umask=os.umask(0o022)
    try:m.mount_managed_policy(root+"/managed")
    finally:os.umask(old_umask)
    for p in ("/mnt","/run","/tmp","/home","/root","/opt/guinyoon-v1/profile","/opt/guinyoon-v1/home"):
        subprocess.run(["/usr/bin/mount","-t","tmpfs","-o","size=8m,nosuid,nodev,noexec","tmpfs",p],check=True)
    subprocess.run([*priv(uid,gid),PY,"-I","-B",__file__,"worker",root,str(relay_uid),host_pid,host_ipc],env={"PATH":"/usr/bin:/bin"},check=True,timeout=50)
def service():
    require(os.getuid()==0 and "guinyoon-native-review-" in Path("/proc/self/cgroup").read_text(),"transient cgroup required")
    verify_binary();u=pwd.getpwnam("guinyoon-v1");r=pwd.getpwnam("nobody")
    require(u.pw_uid!=r.pw_uid and u.pw_uid!=0 and r.pw_uid!=0,"separate test UIDs required")
    with tempfile.TemporaryDirectory(prefix="guinyoon-native-preflight-",dir="/var/tmp") as root:
        os.chmod(root,0o711)
        for n in ("home","profile","work","managed","relay"):os.mkdir(root+"/"+n,0o700)
        for n in ("home","profile"):os.chown(root+"/"+n,u.pw_uid,u.pw_gid)
        os.chmod(root+"/work",0o755)
        Path(root+"/work/canary.txt").write_text("GUINYOON_REVIEW_CANARY");os.chmod(root+"/work/canary.txt",0o444)
        config='forced_login_method = "chatgpt"\ncli_auth_credentials_store = "file"\napproval_policy = "never"\nweb_search = "disabled"\ndefault_permissions = "guinyoon_v1"\n[permissions.guinyoon_v1.filesystem]\n":minimal" = "read"\n"'+str(BASE)+ '/runtime" = "read"\n"'+root+'/work" = "read"\n"'+root+'/profile" = "deny"\n"'+root+'/home" = "deny"\n"/mnt" = "deny"\n[permissions.guinyoon_v1.network]\nenabled = false\n'
        cfg=Path(root+"/profile/config.toml");cfg.write_text(config);os.chown(cfg,0,u.pw_gid);os.chmod(cfg,0o440)
        secret=root+"/profile/synthetic-secret";Path(secret).write_text("SYNTHETIC_ONLY");os.chown(secret,u.pw_uid,u.pw_gid);os.chmod(secret,0o400)
        os.chown(root+"/relay",r.pw_uid,u.pw_gid);os.chmod(root+"/relay",0o2750)
        path=root+"/relay/socket"
        relay_proc=subprocess.Popen([*priv(r.pw_uid,r.pw_gid),PY,"-I","-B",__file__,"relay",path,str(u.pw_uid),secret],env={"PATH":"/usr/bin:/bin"},stdin=subprocess.DEVNULL)
        try:
            for _ in range(50):
                if os.path.exists(path):break
                require(relay_proc.poll() is None,"relay stopped");time.sleep(.1)
            require(os.path.exists(path),"relay unavailable")
            subprocess.run(["/usr/bin/unshare","--pid","--ipc","--mount","--mount-proc","--net","--fork","--kill-child","--propagation","private",PY,"-I","-B",__file__,"inner",root,str(u.pw_uid),str(u.pw_gid),str(r.pw_uid),str(os.getpid()),os.readlink("/proc/self/ns/ipc")],env={"PATH":"/usr/sbin:/usr/bin:/bin"},check=True,timeout=60)
            require(relay_proc.wait(timeout=3)==0,"relay did not exit cleanly")
        finally:
            if relay_proc.poll() is None:relay_proc.kill();relay_proc.wait()
def main():
    if len(sys.argv)==1:
        require(os.getuid()==0,"operator only")
        unit="guinyoon-native-review-"+uuid.uuid4().hex
        p=subprocess.run(["/usr/bin/systemd-run","--quiet","--wait","--pipe","--collect","--unit="+unit,"--property=KillMode=control-group","--property=TimeoutStopSec=3s","--property=RuntimeMaxSec=75s","--property=PrivateNetwork=yes","--property=UMask=0077",PY,"-I","-B",__file__,"service"],capture_output=True,text=True,timeout=90)
        if p.returncode!=0:
            print(p.stderr[:3000],file=sys.stderr);raise RuntimeError("isolated native preflight failed")
        result=json.loads(p.stdout.strip())
        require(result.get("modelCalled") is False and result.get("executionAuthorized") is False,"invalid preflight report")
        print(json.dumps({**result,"systemdServiceExited":True,"syntheticRelayOnly":True,"providerNetworkRestricted":False,"noGo":True}),flush=True)
        return
    mode=sys.argv[1];a=sys.argv[2:]
    if mode=="service" and not a:return service()
    if mode=="inner" and len(a)==6:return inner(a[0],int(a[1]),int(a[2]),int(a[3]),a[4],a[5])
    if mode=="worker" and len(a)==4:return worker(a[0],int(a[1]),a[2],a[3])
    if mode=="relay" and len(a)==3:return relay(a[0],int(a[1]),a[2])
    raise RuntimeError("invalid preflight mode")
if __name__=="__main__":main()
