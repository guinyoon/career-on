#!/usr/bin/env python3
"""Offline abstract Unix-socket isolation probe; no real WSL socket or Windows executable."""
import errno,json,os,pwd,socket,subprocess,sys,tempfile,uuid
from pathlib import Path
PY="/usr/bin/python3"
def require(ok,why):
    if not ok:raise RuntimeError(why)
def connect(name):
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as s:
        s.settimeout(2);s.connect("\0"+name)
def child(name,host_namespace,expected_uid):
    require(os.getuid()==int(expected_uid),"unexpected uid")
    require(os.readlink("/proc/self/ns/net")!=host_namespace,"network namespace not isolated")
    try:connect(name)
    except OSError as e:require(e.errno==errno.ECONNREFUSED,"unexpected socket failure")
    else:raise RuntimeError("host abstract socket reachable")
    # Positive control inside the private namespace: the socket API itself works.
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as listener:
        listener.bind("\0"+name);listener.listen(1)
        connect(name)
        with listener.accept()[0]:pass
    print(json.dumps({"hostAbstractSocketDenied":True,"privateAbstractSocketPositive":True,"distinctNetworkNamespace":True,"windowsInteropVerified":False,"modelCalled":False,"executionAuthorized":False,"noGo":True}),flush=True)
def main():
    if len(sys.argv)==5 and sys.argv[1]=="child":return child(*sys.argv[2:])
    require(len(sys.argv)==1 and os.getuid()==0,"operator only")
    name="guinyoon-abstract-fixture-"+uuid.uuid4().hex
    host=os.readlink("/proc/self/ns/net")
    with tempfile.TemporaryDirectory(prefix="guinyoon-abstract-fixture-",dir="/run") as d:
        root=Path(d);root.chmod(0o755)
        script=root/"fixture.py";script.write_bytes(Path(__file__).read_bytes());script.chmod(0o444)
        with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as listener:
            listener.bind("\0"+name);listener.listen(4);listener.settimeout(3)
            for role in ("guinyoon-v1","guinyoon-v1-relay"):
                uid=pwd.getpwnam(role).pw_uid
                # Same UID outside the namespace can reach the synthetic socket.
                p=subprocess.run(["/usr/bin/setpriv","--reuid="+str(uid),"--regid="+str(pwd.getpwnam(role).pw_gid),"--clear-groups",PY,"-I","-B","-c","import socket,sys;s=socket.socket(socket.AF_UNIX);s.connect(chr(0)+sys.argv[1]);s.close()",name],capture_output=True,text=True,timeout=5)
                require(p.returncode==0,"host positive control failed")
                with listener.accept()[0]:pass
                p=subprocess.run(["/usr/bin/systemd-run","--quiet","--wait","--pipe","--collect","--unit=guinyoon-abstract-fixture-"+uuid.uuid4().hex,"--property=User="+role,"--property=PrivateNetwork=yes","--property=NoNewPrivileges=yes","--property=CapabilityBoundingSet=","--property=KillMode=control-group","--property=RuntimeMaxSec=10s",PY,"-I","-B",str(script),"child",name,host,str(uid)],capture_output=True,text=True,timeout=15)
                require(p.returncode==0,"isolated probe failed: "+p.stderr[:500])
                r=json.loads(p.stdout);require(r["hostAbstractSocketDenied"] and r["privateAbstractSocketPositive"],"invalid result")
                print(json.dumps({"role":role,"hostPositive":True,**r}),flush=True)
if __name__=="__main__":main()
