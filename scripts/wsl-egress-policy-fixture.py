#!/usr/bin/env python3
"""Synthetic cgroup network policy test. No provider connection, no host policy change."""
import errno,json,os,pwd,socket,subprocess,sys,tempfile,time,uuid
from pathlib import Path
PY="/usr/bin/python3"
def require(ok,m):
    if not ok:raise RuntimeError(m)
def probe(port,deny):
    with socket.socket(socket.AF_INET,socket.SOCK_STREAM) as s:
        s.settimeout(2)
        try:s.connect(("127.0.0.2" if deny else "127.0.0.1",port))
        except OSError as e:
            if deny and (isinstance(e,TimeoutError) or e.errno in (errno.EACCES,errno.EPERM)):return
            raise
        if deny:raise RuntimeError("disallowed endpoint reachable")
def child(port):
    probe(port,False);probe(port,True)
    for family in (socket.AF_INET6,socket.AF_PACKET,socket.AF_VSOCK):
        try:
            with socket.socket(family,socket.SOCK_STREAM):pass
        except OSError as e:require(e.errno in (errno.EAFNOSUPPORT,errno.EPERM,errno.EACCES,errno.EPROTONOSUPPORT),"unexpected family denial")
        else:raise RuntimeError("unexpected address family")
    print(json.dumps({"allowedEndpointReached":True,"deniedEndpointBlocked":True,"selectedFamiliesDenied":True}),flush=True)
def main():
    if len(sys.argv)==3 and sys.argv[1]=="child":return child(int(sys.argv[2]))
    require(len(sys.argv)==1 and os.getuid()==0,"operator only")
    u=pwd.getpwnam("guinyoon-v1-relay")
    with tempfile.TemporaryDirectory(prefix="guinyoon-egress-fixture-",dir="/run") as d:
        root=Path(d);root.chmod(0o755)
        script=root/"fixture.py";script.write_bytes(Path(__file__).read_bytes());script.chmod(0o444)
        with socket.socket() as a,socket.socket() as b:
            a.bind(("127.0.0.1",0));port=a.getsockname()[1];a.listen(4)
            b.bind(("127.0.0.2",port));b.listen(4)
            a.settimeout(3);b.settimeout(3)
            for host,listener in (("127.0.0.1",a),("127.0.0.2",b)):
                p=subprocess.run(["/usr/bin/setpriv","--reuid="+str(u.pw_uid),"--regid="+str(u.pw_gid),"--clear-groups",PY,"-I","-B","-c","import socket,sys;s=socket.create_connection((sys.argv[1],int(sys.argv[2])),2);s.close()",host,str(port)],capture_output=True,text=True,timeout=5)
                require(p.returncode==0,"positive control failed")
                with listener.accept()[0]:pass
            unit="guinyoon-egress-fixture-"+uuid.uuid4().hex
            p=subprocess.run(["/usr/bin/systemd-run","--wait","--pipe","--collect","--unit="+unit,"--property=User="+u.pw_name,"--property=NoNewPrivileges=yes","--property=CapabilityBoundingSet=","--property=IPAddressDeny=any","--property=IPAddressAllow=127.0.0.1/32","--property=RestrictAddressFamilies=AF_UNIX AF_INET","--property=KillMode=control-group","--property=RuntimeMaxSec=8s",PY,"-I","-B",str(script),"child",str(port)],capture_output=True,text=True,timeout=15)
            if p.returncode!=0:
                print(json.dumps({"fixturePassed":False,"diagnostic":p.stderr[-1500:],"osEgressVerified":False,"modelCalled":False,"noGo":True}),flush=True)
                sys.exit(1)
            report=json.loads(p.stdout)
            require(all(report.get(k) is True for k in ("allowedEndpointReached","deniedEndpointBlocked","selectedFamiliesDenied")),"invalid report")
            with a.accept()[0]:pass
            b.settimeout(.2)
            try:c,_=b.accept()
            except TimeoutError:pass
            else:c.close();raise RuntimeError("denied listener received connection")
            print(json.dumps({**report,"fixturePassed":True,"hostPositiveControls":True,"productionEgressVerified":False,"modelCalled":False,"executionAuthorized":False,"noGo":True}),flush=True)
if __name__=="__main__":main()
