#!/usr/bin/env python3
"""Credential-free config warning reproduction using the pinned native binary."""
import hashlib,json,os,pwd,re,select,stat,subprocess,sys,tempfile,time,uuid
from pathlib import Path
PY="/usr/bin/python3"
BASE=Path("/opt/guinyoon-v1")
BIN=BASE/"runtime/vendor/x86_64-unknown-linux-musl/bin/codex"
EXPECTED="ad83b94c093f0cdd8176a6bc8005a461bdf23a759863e157d40f562b8a9d664d"
def require(ok,msg):
    if not ok:raise RuntimeError(msg)
def config(root):
    return 'forced_login_method = "chatgpt"\ncli_auth_credentials_store = "file"\napproval_policy = "never"\nweb_search = "disabled"\ndefault_permissions = "guinyoon_v1"\n[permissions.guinyoon_v1.filesystem]\n":minimal" = "read"\n"'+str(BASE)+'/runtime" = "read"\n"'+str(BASE)+'/work" = "read"\n"'+root+'/profile" = "deny"\n"'+root+'/home" = "deny"\n"/mnt" = "deny"\n[permissions.guinyoon_v1.network]\nenabled = false\n'
def child(root,mode):
    root=Path(root)
    require(os.getuid()!=0 and not (root/"profile/auth.json").exists(),"credential-free required")
    require(not os.access(BASE/"profile/auth.json",os.R_OK) and not os.access("/mnt/c",os.R_OK),"host profile visible")
    require(not Path("/proc/net/route").read_text().splitlines()[1:],"unexpected route")
    require(mode in ("baseline","pinned"),"invalid mode")
    bwrap=BIN.parent.parent/"codex-resources/bwrap"
    for path in (bwrap,*bwrap.parents):
        z=path.lstat();require(z.st_uid==0 and not z.st_mode&0o022 and not path.is_symlink(),"untrusted bwrap")
    with bwrap.open("rb") as f:require(hashlib.file_digest(f,"sha256").hexdigest()=="512b7d47b27de10e13e86525a03d43c1a85422021b013bb15dc6384ae51f6425","bwrap digest")
    require({p.name for p in bwrap.parent.iterdir()}=={"bwrap"},"unexpected resources")
    env={"PATH":(str(bwrap.parent)+":" if mode=="pinned" else "")+"/usr/bin:/bin","HOME":str(root/"home"),"CODEX_HOME":str(root/"profile")}
    p=subprocess.Popen([str(BIN),"app-server","--listen","stdio://"],env=env,cwd=str(BASE/"work"),stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
    end=time.monotonic()+12
    warnings=[];remote=[];buf=b"";total=0
    def send(v):
        p.stdin.write(json.dumps(v).encode()+b"\n");p.stdin.flush()
    def receive(i):
        nonlocal buf,total
        while time.monotonic()<end:
            if b"\n" not in buf:
                if not select.select([p.stdout],[],[],max(0,end-time.monotonic()))[0]:break
                data=os.read(p.stdout.fileno(),8192)
                if not data:break
                total+=len(data);require(total<=262144,"output limit");buf+=data;continue
            line,buf=buf.split(b"\n",1)
            r=json.loads(line)
            if r.get("method")=="remoteControl/status/changed" and "id" not in r:
                params=r.get("params",{})
                remote.append({"envelopeKeys":sorted(k for k in r if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,31}",k)),"status":params.get("status") if params.get("status") in ("disabled","connecting","connected","errored") else "unknown","environmentIdPresent":params.get("environmentId") is not None})
            if r.get("method")=="configWarning" and "id" not in r:
                summary=r.get("params",{}).get("summary")
                require(isinstance(summary,str) and len(summary)<=512,"warning summary limit")
                # Classify the warning; never emit its text or identity values.
                warnings.append("missing_bwrap" if summary.startswith("Codex could not find bubblewrap on PATH.") else "other_config_warning")
            if "id" in r:
                require(r["id"]==i and "result" in r and "method" not in r,"unexpected response")
                return
        raise RuntimeError("response timeout")
    try:
        send({"id":1,"method":"initialize","params":{"clientInfo":{"name":"guinyoon-wsl-account","version":"0.1.0"},"capabilities":{"experimentalApi":False}}});receive(1)
        send({"method":"initialized"})
        send({"id":2,"method":"account/read","params":{"refreshToken":False}});receive(2)
        print(json.dumps({"mode":mode,"warningClasses":warnings,"remoteControl":remote,"credentialFree":True,"modelCalled":False,"executionAuthorized":False,"noGo":True}),flush=True)
    finally:
        p.terminate()
        try:p.wait(timeout=3)
        except subprocess.TimeoutExpired:p.kill();p.wait()
def main():
    if len(sys.argv)==4 and sys.argv[1]=="child":return child(sys.argv[2],sys.argv[3])
    require(len(sys.argv)==1 and os.getuid()==0,"operator only")
    for path in (BIN,*BIN.parents):
        z=path.lstat();require(z.st_uid==0 and not z.st_mode&0o022 and not path.is_symlink(),"untrusted binary path")
    with BIN.open("rb") as f:require(hashlib.file_digest(f,"sha256").hexdigest()==EXPECTED,"binary digest")
    u=pwd.getpwnam("guinyoon-v1")
    with tempfile.TemporaryDirectory(prefix="guinyoon-warning-fixture-",dir="/run") as d:
        root=Path(d);root.chmod(0o755)
        script=root/"fixture.py";script.write_bytes(Path(__file__).read_bytes());script.chmod(0o444)
        for name in ("profile","home"):
            p=root/name;p.mkdir(mode=0o700);os.chown(p,u.pw_uid,u.pw_gid)
        cfg=root/"profile/config.toml";cfg.write_text(config(d));os.chown(cfg,0,u.pw_gid);cfg.chmod(0o440)
        for mode in ("baseline","pinned"):
            p=subprocess.run(["/usr/bin/systemd-run","--quiet","--wait","--pipe","--collect","--unit=guinyoon-warning-fixture-"+uuid.uuid4().hex,"--property=User="+u.pw_name,"--property=PrivateNetwork=yes","--property=NoNewPrivileges=yes","--property=CapabilityBoundingSet=","--property=ProtectHome=yes","--property=PrivateTmp=yes","--property=InaccessiblePaths=-/mnt -/run/WSL -/opt/guinyoon-v1/profile -/opt/guinyoon-v1/home -/init","--property=KillMode=control-group","--property=RuntimeMaxSec=20s",PY,"-I","-B",str(script),"child",d,mode],capture_output=True,text=True,timeout=25)
            require(p.returncode==0,"offline warning fixture failed: "+p.stderr[:1000])
            report=json.loads(p.stdout);require(report["warningClasses"]==(["missing_bwrap"] if mode=="baseline" else []),"warning reproduction mismatch")
            require(report["remoteControl"]==[{"envelopeKeys":["emittedAtMs","method","params"],"status":"disabled","environmentIdPresent":False}],"remote control fixture mismatch")
            print(json.dumps(report),flush=True)
if __name__=="__main__":main()
