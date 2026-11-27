#!/usr/bin/env python3
"""Exercise the current relay launch and cgroup observer without credentials or provider access."""
import importlib.util,json,os,pwd,socket,subprocess,sys,tempfile,time,uuid
from pathlib import Path
PY="/usr/bin/python3"
NAMES=("wsl-isolated-account-observation.py","wsl-native-contained-preflight.py","wsl-account-network.py")
MODES=("controller_failure","relay_failure","timeout")
def load(root):
    spec=importlib.util.spec_from_file_location("candidate",root/NAMES[0])
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def require(ok,msg):
    if not ok:raise RuntimeError(msg)
def service(root,mode,port):
    m=load(root)
    require(os.getuid()==0 and "guinyoon-lifecycle-fixture-" in Path("/proc/self/cgroup").read_text(),"fixture cgroup required")
    u=pwd.getpwnam("guinyoon-v1");r=pwd.getpwnam("guinyoon-v1-relay")
    channel=root/"channel";channel.mkdir();os.chown(channel,r.pw_uid,u.pw_gid);channel.chmod(0o2750)
    # Reserved test-only values are not passed; the parser requires public-shaped
    # addresses, but this unit denies all IP traffic and sends no upstream request.
    ips=dict.fromkeys(m.HOSTS,"192.0.0.9")
    m.native_path()
    proc=subprocess.Popen(m.relay_command(root,channel,u.pw_uid,r.pw_uid,r.pw_gid,ips,port),env={"PATH":"/usr/bin:/bin"},stdin=subprocess.DEVNULL)
    for _ in range(70):
        if (channel/"socket").exists():break
        require(proc.poll() is None,"relay startup failed");time.sleep(.1)
    else:raise RuntimeError("relay startup timeout")
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as s:
        s.settimeout(2);s.connect(str(channel/"socket"))
        require(s.recv(16)==b"","root peer not rejected")
    print(json.dumps({"mode":mode,"relayStarted":True,"unauthorizedPeerDenied":True}),flush=True)
    if mode=="controller_failure":sys.exit(17)
    if mode=="relay_failure":
        proc.terminate();proc.wait(timeout=3);sys.exit(19)
    time.sleep(60)
def main():
    if len(sys.argv)==5 and sys.argv[1]=="service" and sys.argv[3] in MODES:return service(Path(sys.argv[2]),sys.argv[3],int(sys.argv[4]))
    require(len(sys.argv)==1 and os.getuid()==0,"operator only")
    for mode in MODES:
        with tempfile.TemporaryDirectory(prefix="guinyoon-lifecycle-",dir="/var/tmp") as d:
            root=Path(d);root.chmod(0o755)
            for name in (*NAMES,Path(__file__).name):
                p=root/name;p.write_bytes(Path(__file__).with_name(name).read_bytes());p.chmod(0o444)
            m=load(root)
            with socket.socket(socket.AF_INET,socket.SOCK_STREAM) as listener:
                listener.bind(("127.0.0.2",0));listener.listen(2);port=listener.getsockname()[1]
                with socket.create_connection(("127.0.0.2",port),timeout=2):pass
                with listener.accept()[0]:pass
                p,n=m.run_transient("guinyoon-lifecycle-fixture-"+uuid.uuid4().hex,["IPAddressDeny=any","RestrictAddressFamilies=AF_UNIX AF_INET AF_NETLINK","KillMode=control-group","TimeoutStopSec=2s","RuntimeMaxSec=5s","UMask=0077"],[PY,"-I","-B",str(root/Path(__file__).name),"service",d,mode,str(port)],15)
                expected={"controller_failure":17,"relay_failure":19,"timeout":1}[mode]
                require(p.returncode==expected,"unexpected fixture exit: "+str(p.returncode)+" "+p.stderr[:1000])
                result=json.loads(p.stdout);require(result=={"mode":mode,"relayStarted":True,"unauthorizedPeerDenied":True},"fixture result mismatch")
                listener.settimeout(.2)
                try:c,_=listener.accept()
                except TimeoutError:pass
                else:c.close();raise RuntimeError("denied listener connected")
                print(json.dumps({**result,"observedProcesses":n,"observedCgroupEmpty":True,"credentialFree":True,"providerAccess":False,"modelCalled":False,"executionAuthorized":False,"noGo":True}),flush=True)
if __name__=="__main__":main()
