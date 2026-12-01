#!/usr/bin/env python3
"""Read-only account observation candidate with isolated relay. NO-GO."""
import contextlib,errno,hashlib,importlib.util,ipaddress,json,os,pwd,re,shutil,socket,socketserver,stat,subprocess,sys,tempfile,threading,time,uuid
from pathlib import Path
PY="/usr/bin/python3"
BASE=Path("/opt/guinyoon-v1")
HOSTS=("auth.openai.com","chatgpt.com")
RELAY="guinyoon-v1-relay"
BWRAP=BASE/"runtime/vendor/x86_64-unknown-linux-musl/codex-resources/bwrap"
BWRAP_SHA256="512b7d47b27de10e13e86525a03d43c1a85422021b013bb15dc6384ae51f6425"
def require(x,m):
    if not x:raise RuntimeError(m)
def native_path():
    for path in (BWRAP,*BWRAP.parents):
        z=path.lstat()
        require(z.st_uid==0 and not z.st_mode&0o022 and not path.is_symlink(),"untrusted bwrap path")
    z=BWRAP.lstat()
    require(stat.S_ISREG(z.st_mode) and z.st_nlink==1 and os.access(BWRAP,os.X_OK),"invalid bwrap executable")
    with BWRAP.open("rb") as f:require(hashlib.file_digest(f,"sha256").hexdigest()==BWRAP_SHA256,"bwrap digest mismatch")
    require({p.name for p in BWRAP.parent.iterdir()}=={"bwrap"},"unexpected resource directory entries")
    path=str(BWRAP.parent)+":/usr/bin:/bin"
    require(shutil.which("bwrap",path=path)==str(BWRAP),"bwrap path mismatch")
    return path
def load(name):
    p=Path(__file__).with_name(name+".py");s=p.lstat()
    require(stat.S_ISREG(s.st_mode) and s.st_uid==0 and not s.st_mode&0o022 and s.st_nlink==1,"untrusted module")
    spec=importlib.util.spec_from_file_location(name,p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
CONNECT_LIMIT=8192
HANDSHAKE_LIMIT=65536
HEADER_SECONDS=5
TLS_SECONDS=5
def remaining(deadline):
    left=deadline-time.monotonic()
    if left<=0:raise TimeoutError("request deadline")
    return left
def exact_read(s,n,deadline):
    out=bytearray()
    while len(out)<n:
        s.settimeout(remaining(deadline))
        b=s.recv(n-len(out))
        if not b:raise ValueError("short request")
        out.extend(b)
    return bytes(out)
def connect_host(s,deadline):
    # Read only through the header boundary; never consume ClientHello bytes.
    raw=bytearray()
    while not raw.endswith(b"\r\n\r\n"):
        if len(raw)>=CONNECT_LIMIT:raise ValueError("header limit")
        raw.extend(exact_read(s,1,deadline))
    lines=bytes(raw[:-4]).split(b"\r\n")
    first=lines[0].split(b" ")
    allowed={h.encode()+b":443":h for h in HOSTS}
    if len(first)!=3 or first[0]!=b"CONNECT" or first[1] not in allowed or first[2] not in (b"HTTP/1.0",b"HTTP/1.1"):
        raise ValueError("authority denied")
    headers={}
    for line in lines[1:]:
        name,sep,value=line.partition(b":")
        if not sep or not re.fullmatch(rb"[A-Za-z0-9!#$%&'*+.^_`|~-]+",name):raise ValueError("invalid header")
        key=name.lower()
        if key in headers or any(c<32 or c>=127 for c in value):raise ValueError("duplicate or invalid header")
        if key not in (b"host",b"user-agent",b"proxy-connection",b"connection"):raise ValueError("unsupported header")
        headers[key]=value.strip(b" ")
    if headers.get(b"host")!=first[1]:raise ValueError("host mismatch")
    for key in (b"connection",b"proxy-connection"):
        if key in headers and headers[key].lower() not in (b"close",b"keep-alive"):raise ValueError("unsupported connection option")
    return allowed[first[1]]
def hello(s,host,deadline=None):
    """Bounded clear ClientHello SNI check. No TLS termination or HTTP inspection."""
    deadline=time.monotonic()+TLS_SECONDS if deadline is None else deadline
    raw=bytearray();payload=bytearray()
    while len(payload)<4 or len(payload)<4+int.from_bytes(payload[1:4],"big"):
        head=exact_read(s,5,deadline);n=int.from_bytes(head[3:5],"big")
        if head[0]!=22 or head[1]!=3 or not 1<=n<=16384 or len(raw)+5+n>HANDSHAKE_LIMIT:raise ValueError("TLS record denied")
        b=exact_read(s,n,deadline);raw.extend(head+b);payload.extend(b)
        if payload[0]!=1:raise ValueError("ClientHello required")
    size=int.from_bytes(payload[1:4],"big")
    if len(payload)!=size+4:raise ValueError("extra handshake data")
    b=bytes(payload[4:]);pos=34
    def take(n):
        nonlocal pos
        if n<0 or pos+n>len(b):raise ValueError("truncated ClientHello")
        x=b[pos:pos+n];pos+=n;return x
    def number(n):return int.from_bytes(take(n),"big")
    take(number(1));take(number(2));take(number(1))
    end=pos+2;length=number(2)
    if pos!=end or pos+length!=len(b):raise ValueError("invalid extensions")
    names=[];seen=set()
    while pos<len(b):
        kind=number(2);data=take(number(2))
        if kind in seen or kind==0xfe0d:raise ValueError("duplicate/ECH extension")
        seen.add(kind)
        if kind==0:
            if len(data)<5 or int.from_bytes(data[:2],"big")!=len(data)-2 or data[2]!=0 or int.from_bytes(data[3:5],"big")!=len(data)-5:raise ValueError("invalid SNI")
            names.append(data[5:].decode("ascii"))
    if names!=[host]:raise ValueError("SNI mismatch")
    return bytes(raw)
def validated_ips(raw):
    ips=json.loads(raw)
    require(isinstance(ips,dict) and set(ips)==set(HOSTS) and all(isinstance(x,str) and ipaddress.IPv4Address(x).is_global for x in ips.values()),"invalid pinned addresses")
    return ips
def resolve_ips():
    ips={}
    for host in HOSTS:
        addresses=list(dict.fromkeys(x[4][0] for x in socket.getaddrinfo(host,443,socket.AF_INET,socket.SOCK_STREAM)))
        require(addresses and all(ipaddress.IPv4Address(x).is_global for x in addresses),"DNS not public")
        ips[host]=addresses[0]
    return ips
def relay(path,worker_uid,raw_ips,probe_port):
    n=load("wsl-native-contained-preflight");m=load("wsl-account-network")
    require(n.flags() and not os.access(BASE/"profile/auth.json",os.R_OK),"relay privileges/profile")
    require(os.getuid()!=worker_uid and os.getuid()!=0,"relay UID")
    for p in ("/mnt","/run/WSL","/init","/opt","/home","/root","/var","/etc/passwd"):
        require(not Path(p).exists(),"relay host path visible: "+p)
    require(not os.access(__file__,os.W_OK) and not os.access(PY,os.W_OK),"writable relay runtime")
    ips=validated_ips(raw_ips)
    # The controller keeps a synthetic loopback listener open outside the
    # restricted cgroup. Prove this actual relay cannot reach it before serving.
    with socket.socket(socket.AF_INET,socket.SOCK_STREAM) as probe:
        probe.settimeout(1)
        try:probe.connect(("127.0.0.2",probe_port))
        except OSError as e:
            require(isinstance(e,TimeoutError) or e.errno in (errno.EACCES,errno.EPERM),"unexpected egress probe failure")
        else:raise RuntimeError("egress policy not enforced")
    class Handler(socketserver.BaseRequestHandler):
        def handle(self):
            s=self.request
            try:
                s.settimeout(5)
                require(n.peer(s)==worker_uid,"peer denied")
                try:h=connect_host(s,time.monotonic()+HEADER_SECONDS)
                except (ValueError,UnicodeError):
                    s.sendall(b"HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");return
                s.sendall(b"HTTP/1.1 200 Connection Established\r\n\r\n")
                initial=hello(s,h)
                with socket.create_connection((ips[h],443),timeout=5) as u:
                    u.sendall(initial);m.pump(s,u)
            except (OSError,ValueError,RuntimeError,UnicodeError):pass
    with m.Outer(path,Handler) as server:
        os.chmod(path,0o660);server.serve_forever(poll_interval=.25)
def read_only_account_rpc(send,receive,strict_json):
    """Fixed local JSON-RPC conversation. No server request is answered."""
    allowed_notifications={"account/updated","account/rateLimits/updated"}
    notifications=0
    def result(i):
        nonlocal notifications
        while True:
            r=strict_json(receive())
            require(isinstance(r,dict) and ("jsonrpc" not in r or r["jsonrpc"]=="2.0"),"invalid RPC envelope")
            if "id" not in r:
                # Diagnostics contain only a fixed known label, never server payload.
                known_labels=allowed_notifications|{"app/list/updated","remoteControl/status/changed","skills/changed","warning","configWarning","deprecationNotice","mcpServer/startupStatus/updated","modelProvider/authRecoveryStarted","modelProvider/authRecoveryCompleted","account/login/completed","account/gatewayOAuth/changed","error","guardianWarning"}
                label=next((k for k in known_labels if r.get("method")==k),"other")
                params=r.get("params")
                require(set(r)<= {"jsonrpc","method","params","emittedAtMs"} and isinstance(params,dict),"invalid RPC notification envelope: "+label)
                require("emittedAtMs" not in r or type(r["emittedAtMs"]) is int and 0<=r["emittedAtMs"]<=9007199254740991,"invalid notification timestamp")
                if label=="remoteControl/status/changed":
                    require(set(params)<= {"status","installationId","serverName","environmentId"} and params.get("status")=="disabled" and isinstance(params.get("installationId"),str) and isinstance(params.get("serverName"),str) and params.get("environmentId") is None,"remote control not disabled")
                else:require(label in allowed_notifications,"unexpected RPC notification: "+label)
                notifications+=1
                require(notifications<=32,"notification limit")
                continue
            require(set(r)<= {"jsonrpc","id","result"} and type(r["id"]) is int and r["id"]==i and isinstance(r.get("result"),dict),"unexpected RPC reply or server request")
            return r["result"]
    send({"id":1,"method":"initialize","params":{"clientInfo":{"name":"guinyoon-wsl-account","version":"0.1.0"},"capabilities":{"experimentalApi":False}}})
    result(1)
    send({"method":"initialized"})
    send({"id":2,"method":"account/read","params":{"refreshToken":False}})
    account=result(2).get("account")
    require(isinstance(account,dict) and account.get("type")=="chatgpt","ChatGPT login required")
    send({"id":3,"method":"account/rateLimits/read"})
    return result(3)
def project_usage(r,now_ms):
    import math
    limits=r.get("rateLimitsByLimitId")
    require(limits is None or isinstance(limits,dict),"invalid limits map")
    b=(limits or {}).get("codex") or r.get("rateLimits") or {}
    require(isinstance(b,dict),"invalid limits")
    windows=[b[k] for k in ("primary","secondary") if b.get(k) is not None]
    valid=len(windows)==2 and all(isinstance(w,dict) and type(w.get("usedPercent")) in (int,float) and math.isfinite(w["usedPercent"]) and 0<=w["usedPercent"]<=100 and type(w.get("windowDurationMins")) is int and type(w.get("resetsAt")) is int and w["resetsAt"]*1000>now_ms for w in windows)
    valid=valid and {w["windowDurationMins"] for w in windows}=={300,10080}
    c=b.get("credits") or {}
    require(isinstance(c,dict),"invalid credits")
    zero=c.get("hasCredits") is False and c.get("unlimited") is False and isinstance(c.get("balance"),str) and re.fullmatch(r"0(?:\.0+)?",c["balance"]) is not None
    ordinary=r.get("ordinaryUsageAllowed")
    return {"observedAt":now_ms,"usageKnown":valid,"windows":[{"usedPercent":w["usedPercent"],"windowDurationMins":w["windowDurationMins"],"resetsAt":w["resetsAt"]} for w in windows] if valid else [],"ordinaryUsageAllowed":ordinary if type(ordinary) is bool else None,"zeroCreditVerified":zero,"exhausted":bool((valid and any(w["usedPercent"]>=100 for w in windows)) or b.get("rateLimitReachedType") or b.get("spendControlReached") is True or ordinary is False),"additionalSpendAuthorizedKrw":0,"executionAuthorized":False,"modelCalled":False}
def observe_usage(env,m,work=None):
    import select
    p=subprocess.Popen([m.BIN,*m.pilot_flags(),"app-server","--listen","stdio://"],env=env,cwd=str(work or BASE/"work"),stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
    deadline=time.monotonic()+20
    buf=b"";total=0
    def send(v):
        remaining(deadline)
        p.stdin.write(json.dumps(v).encode()+b"\n");p.stdin.flush()
    def receive():
        nonlocal buf,total
        while True:
            remaining(deadline)
            if b"\n" in buf:
                line,buf=buf.split(b"\n",1)
                require(0<len(line)<=65536,"RPC line limit")
                return line
            require(len(buf)<=65536,"RPC line limit")
            if not select.select([p.stdout],[],[],remaining(deadline))[0]:raise TimeoutError("RPC deadline")
            data=os.read(p.stdout.fileno(),8192)
            require(bool(data),"RPC closed")
            total+=len(data);require(total<=262144,"RPC output limit")
            buf+=data
    try:
        r=read_only_account_rpc(send,receive,m.strict_json)
        return project_usage(r,int(time.time()*1000))
    finally:
        p.terminate()
        try:p.wait(timeout=3)
        except subprocess.TimeoutExpired:p.kill();p.wait()

def worker(root,r_uid,host_pid,host_ipc,mode='observe'):
    require(mode!="development-pilot","NO-GO: model execution is disabled pending host-tool isolation and independent release verification")
    n=load("wsl-native-contained-preflight");m=load("wsl-account-network")
    require(n.flags() and not Path("/mnt/c").exists() and not Path("/run/WSL").exists() and not Path("/proc/"+host_pid).exists(),"worker boundary")
    require(os.readlink("/proc/self/ns/ipc")!=host_ipc and not (BASE/"profile/auth.json").exists(),"host profile or IPC visible")
    auth=Path(root+"/profile/auth.json");require(auth.is_file() and not os.access(auth,os.W_OK),"auth read-only required")
    require(Path("/init").is_file() and Path("/init").stat().st_size==0 and not os.access("/init",os.X_OK) and not os.access("/init",os.W_OK),"interop entry mask missing")
    binfmt=Path("/proc/sys/fs/binfmt_misc")
    require(binfmt.is_dir() and not any(binfmt.iterdir()) and not (binfmt/"WSLInterop").exists(),"WSL interop binfmt handler visible")
    require(not os.environ.get("WSL_INTEROP") and not os.environ.get("WSLENV"),"WSL interop environment inherited")
    require(all(shutil.which(x,path="/usr/bin:/bin") is None for x in ("cmd.exe","powershell.exe","wsl.exe")),"Windows executable exposed")
    require(not any(Path("/mnt").iterdir()),"Windows drive mount visible")
    # No inherited external sockets: only stdio plus transient proc directory entries.
    for fd in Path("/proc/self/fd").iterdir():
        try:target=os.readlink(fd)
        except FileNotFoundError:continue
        require(not target.startswith("socket:"),"inherited socket")
    path=root+"/relay/socket"
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as c:
        c.settimeout(3);c.connect(path);require(n.peer(c)==r_uid and r_uid!=os.getuid(),"wrong relay")
    with m.inner_proxy(path) as proxy:
        threading.Thread(target=proxy.serve_forever,daemon=True).start()
        port=proxy.server_address[1]
        require(m.check_connect(port,"example.com:443",False) and m.check_connect(port,"api.openai.com:443",False),"authority deny failed")
        # Invalid CONNECT requests must be rejected through the actual local bridge
        # before a TLS handshake or upstream connection is attempted.
        invalid_headers=(b"Host: example.com:443",b"Host: chatgpt.com:443\r\nHost: chatgpt.com:443",b"Host: chatgpt.com:443\r\nContent-Length: 0",b"Host: chatgpt.com:443\r\nTransfer-Encoding: chunked")
        for header in invalid_headers:
            with socket.create_connection(("127.0.0.1",port),timeout=5) as c:
                c.sendall(b"CONNECT chatgpt.com:443 HTTP/1.1\r\n"+header+b"\r\n\r\n")
                require(m.read_head(c).startswith(b"HTTP/1.1 403 "),"invalid header accepted")
        require(m.check_connect(port,"auth.openai.com:443",True) and m.check_connect(port,"chatgpt.com:443",True),"TLS failed")
        # Deliberately wrong SNI to permitted authority; never sent upstream.
        import ssl
        with socket.create_connection(("127.0.0.1",port),timeout=5) as c:
            c.sendall(b"CONNECT chatgpt.com:443 HTTP/1.1\r\nHost: chatgpt.com:443\r\n\r\n")
            require(m.read_head(c).startswith(b"HTTP/1.1 200"),"negative control setup")
            try:
                with ssl.create_default_context().wrap_socket(c,server_hostname="example.com"):pass
            except (OSError,ssl.SSLError):pass
            else:raise RuntimeError("mismatched SNI accepted")
        env={"PATH":native_path(),"HOME":root+"/home","CODEX_HOME":root+"/profile","SSL_CERT_FILE":"/etc/ssl/certs/ca-certificates.crt"}
        for k in ("HTTP_PROXY","HTTPS_PROXY","ALL_PROXY","http_proxy","https_proxy","all_proxy"):env[k]="http://127.0.0.1:"+str(port)
        work=Path(root)/"work"
        expected=set()
        if mode in ("development-preflight","development-pilot"):expected.add("pilot-schema.json")
        if mode=="development-pilot":expected.add("pilot-release.json")
        require(work.is_dir() and {x.name for x in work.iterdir()}==expected,"non-synthetic work files visible")
        if mode in ("development-preflight","development-pilot"):
            schema=work/"pilot-schema.json";z=schema.lstat()
            require(stat.S_ISREG(z.st_mode) and z.st_uid==0 and stat.S_IMODE(z.st_mode)==0o444 and z.st_nlink==1,"synthetic schema not immutable")
        if mode=="development-pilot":
            release=work/"pilot-release.json";z=release.lstat()
            require(stat.S_ISREG(z.st_mode) and z.st_uid==0 and stat.S_IMODE(z.st_mode)==0o444 and z.st_nlink==1 and z.st_size<=2048,"independent release not immutable")
        status=n.run_native(["login","status"],env,str(work))
        require(status.returncode==0 and "logged in using chatgpt" in (status.stdout+status.stderr).lower(),"login status unverified")
        f=n.run_native([*m.pilot_flags(),"features","list"],env,str(work))
        require(f.returncode==0,"feature inspection failed")
        values={x.split()[0]:x.split()[-1] for x in f.stdout.splitlines() if len(x.split())>=3}
        if mode=="development-pilot":
            require(all(values.get(k)=="false" for k in m.PILOT_FEATURES),"feature mismatch")
        p=n.run_native(["mcp","list","--json"],env,str(work))
        require(p.returncode==0 and json.loads(p.stdout)==[],"MCP config not empty")
        u=observe_usage(env,m,work)
        features=m.pilot_feature_state(env,work)
        visible_tools=m.model_visible_tool_inventory(env,work) if mode in ("development-preflight","development-pilot") else []
        if mode=="development-pilot":
            require(not features,"model feature gates are not disabled: "+",".join(features))
            require(not visible_tools,"model-visible host tools remain: "+",".join(visible_tools))
            result=m.run_development_pilot(env,str(work),u,lambda:observe_usage(env,m,work))
            print(json.dumps({"accountLoginVerified":True,"usageEligible":True,"fixedReadOnlyRpcCompleted":True,"workerInitPathMasked":True,"workerInheritedSocketCheckPassed":True,"windowsInteropVerified":True,"emptyBinfmtNamespace":True,"windowsDriveMountAbsent":True,"windowsExecutablesUnavailable":True,"managedFeaturesVerified":len(m.PILOT_FEATURES),"configuredMcpServers":0,"authReadOnly":True,"distinctRelayUID":True,"relaySelectedMountChecksPassed":True,"modelCalled":True,"providerHttpRouteVerified":True,"pilotFeatureGatesVerified":True,"syntheticOnly":True,"modelCompetenceVerified":False,"externalAuthorized":False,"additionalSpendAuthorizedKrw":0,"executionAuthorized":False,"productionAuthorized":False,"billingVerified":False,"providerBillingEnforced":False,"noGo":True,**result}),flush=True)
        elif mode=="development-preflight":
            print(json.dumps({"accountLoginVerified":True,"usage":u,"usageEligible":m.pilot_usage_ok(u),"fixedReadOnlyRpcCompleted":True,"workerInitPathMasked":True,"workerInheritedSocketCheckPassed":True,"windowsInteropVerified":True,"emptyBinfmtNamespace":True,"windowsDriveMountAbsent":True,"windowsExecutablesUnavailable":True,"managedFeaturesVerified":len(m.PILOT_FEATURES)-len(set(features).intersection(m.PILOT_FEATURES)),"unverifiedFeatures":features,"featureGatePassed":not features,"configuredMcpServers":0,"modelVisibleTools":visible_tools,"modelVisibleToolCount":len(visible_tools),"modelVisibleToolInventorySha256":hashlib.sha256(json.dumps(visible_tools,separators=(",",":")).encode()).hexdigest(),"additionalPromptToolsAbsent":not visible_tools,"toolInventoryVerified":False,"authReadOnly":True,"distinctRelayUID":True,"relaySelectedMountChecksPassed":True,"sniMismatchDenied":True,"allowedTlsVerified":True,"invalidConnectHeadersDenied":len(invalid_headers),"modelCalled":False,"executionAuthorized":False,"autoRechargeOffVerified":False,"billingVerified":False,"productionAuthorized":False,"noGo":True}),flush=True)
        else:
            require(mode=="observe","unsupported worker mode")
            print(json.dumps({"accountLoginVerified":True,"usage":u,"usageEligible":m.pilot_usage_ok(u),"fixedReadOnlyRpcCompleted":True,"workerInitPathMasked":True,"workerInheritedSocketCheckPassed":True,"windowsInteropVerified":True,"emptyBinfmtNamespace":True,"windowsDriveMountAbsent":True,"windowsExecutablesUnavailable":True,"managedFeaturesVerified":len(m.PILOT_FEATURES)-len(set(features).intersection(m.PILOT_FEATURES)),"unverifiedFeatures":features,"featureGatePassed":not features,"configuredMcpServers":0,"authReadOnly":True,"distinctRelayUID":True,"relaySelectedMountChecksPassed":True,"sniMismatchDenied":True,"allowedTlsVerified":True,"invalidConnectHeadersDenied":len(invalid_headers),"modelCalled":False,"executionAuthorized":False,"billingVerified":False,"httpRouteVerified":False,"noGo":True}),flush=True)

def inner(root,uid,gid,r_uid,host_pid,host_ipc,mode='observe'):
    require(mode!="development-pilot","NO-GO: model execution is disabled")
    require(os.getpid()==1,"PID namespace required")
    n=load("wsl-native-contained-preflight");m=load("wsl-account-network")
    auth=str(BASE/"profile/auth.json");dest=root+"/profile/auth.json"
    subprocess.run(["/usr/bin/mount","--bind",auth,dest],check=True)
    subprocess.run(["/usr/bin/mount","-o","remount,bind,ro,nosuid,nodev,noexec",dest],check=True)
    os.chmod(root+"/managed",0o755);old=os.umask(0o022)
    if mode in ("development-preflight","development-pilot"):
        try:m.mount_managed_policy(root+"/managed")
        finally:os.umask(old)
    else:os.umask(old)
    for p in ("/mnt","/run","/tmp","/home","/root",str(BASE/"profile"),str(BASE/"home")):
        subprocess.run(["/usr/bin/mount","-t","tmpfs","-o","size=8m,nosuid,nodev,noexec","tmpfs",p],check=True)
    subprocess.run(["/usr/bin/mount","-t","tmpfs","-o","size=1m,nosuid,nodev,noexec","tmpfs","/proc/sys/fs/binfmt_misc"],check=True)
    mask=Path(root)/"interop-mask"
    require(mask.is_file() and mask.stat().st_uid==0 and mask.stat().st_size==0,"invalid interop mask")
    subprocess.run(["/usr/bin/mount","--bind",str(mask),"/init"],check=True)
    subprocess.run(["/usr/bin/mount","-o","remount,bind,ro,nosuid,nodev,noexec","/init"],check=True)
    subprocess.run(["/usr/sbin/ip","link","set","lo","up"],check=True)
    require(not Path("/proc/net/route").read_text().strip().splitlines()[1:],"unexpected route")
    subprocess.run([*n.priv(uid,gid),PY,"-I","-B",__file__,"worker",root,str(r_uid),host_pid,host_ipc,mode],env={"PATH":"/usr/bin:/bin"},check=True,timeout=140 if mode=="development-pilot" else 65)
def relay_command(review,channel,worker_uid,relay_uid,relay_gid,ips,probe_port):
    return [str(BWRAP),"--unshare-pid","--unshare-ipc","--unshare-uts","--die-with-parent",
            "--cap-drop","ALL","--cap-add","CAP_SETUID","--cap-add","CAP_SETGID","--cap-add","CAP_SETPCAP",
            "--ro-bind","/usr","/usr","--symlink","usr/lib","/lib","--symlink","usr/lib64","/lib64","--symlink","usr/bin","/bin",
            "--proc","/proc","--dev","/dev","--tmpfs","/tmp","--dir","/etc","--ro-bind",str(review),"/review",
            "--bind",str(channel),"/channel","--chdir","/","--clearenv","--setenv","PATH","/usr/bin:/bin",
            *load("wsl-native-contained-preflight").priv(relay_uid,relay_gid),PY,"-I","-B","/review/"+Path(__file__).name,"relay","/channel/socket",str(worker_uid),json.dumps(ips),str(probe_port)]

def service(raw_ips,probe_port,mode="observe"):
    ips=validated_ips(raw_ips)
    prefixes={"observe":"guinyoon-account-review-","development-preflight":"guinyoon-account-development-preflight-","development-pilot":"guinyoon-account-development-pilot-"}
    require(mode in prefixes,"unsupported account mode")
    require(mode!="development-pilot","NO-GO: host-injected tools remain visible; no model call is permitted")
    prefix=prefixes[mode]
    require(mode in ("observe","development-preflight","development-pilot") and os.getuid()==0 and prefix in Path("/proc/self/cgroup").read_text(),"transient cgroup required")
    n=load("wsl-native-contained-preflight");n.verify_binary()
    m=load("wsl-account-network")
    u=pwd.getpwnam("guinyoon-v1");r=pwd.getpwnam(RELAY)
    require(r.pw_uid not in (0,u.pw_uid) and r.pw_shell=="/usr/sbin/nologin" and r.pw_dir=="/nonexistent","dedicated relay account required")
    cfg=BASE/"profile/config.toml";a=BASE/"profile/auth.json"
    require(n.digest(cfg)=="7e90424607b876844394f9b1f349ef2742eab2b3def24605a8dd19477f946566","configuration mismatch")
    s=a.lstat();require(stat.S_ISREG(s.st_mode) and s.st_uid==u.pw_uid and s.st_nlink==1 and not s.st_mode&0o077,"auth metadata")
    release=None
    if mode=="development-pilot":
        wrapper_sha=hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
        with m.exclusive_pilot_lock(str(BASE)):
            release=m.consume_release_locked(str(BASE),wrapper_sha)
    with tempfile.TemporaryDirectory(prefix="guinyoon-account-"+mode+"-",dir="/var/tmp") as root:
        os.chmod(root,0o711)
        for p in ("profile","home","managed","relay","work"):os.mkdir(root+"/"+p,0o700)
        for p in ("profile","home"):os.chown(root+"/"+p,u.pw_uid,u.pw_gid)
        if mode in ("development-preflight","development-pilot"):
            m=load("wsl-account-network");schema=m.verify_pilot_schema()
            shutil.copyfile(schema,root+"/work/pilot-schema.json")
            os.chown(root+"/work/pilot-schema.json",0,0);os.chmod(root+"/work/pilot-schema.json",0o444)
        if mode=="development-pilot":
            consumed=Path(BASE)/("pilot-release-consumed-"+release["approvalId"]+".json")
            z=consumed.lstat()
            require(stat.S_ISREG(z.st_mode) and z.st_uid==0 and stat.S_IMODE(z.st_mode)==0o400 and z.st_nlink==1 and z.st_size<=2048,"consumed approval receipt metadata mismatch")
            shutil.copyfile(consumed,root+"/work/pilot-release.json")
            os.chown(root+"/work/pilot-release.json",0,0);os.chmod(root+"/work/pilot-release.json",0o444)
        os.chown(root+"/work",0,0);os.chmod(root+"/work",0o555)
        config=cfg.read_text().replace(str(BASE)+"/profile",root+"/profile").replace(str(BASE)+"/home",root+"/home").replace(str(BASE)+"/work",root+"/work")
        p=Path(root+"/profile/config.toml");p.write_text(config);os.chown(p,0,u.pw_gid);os.chmod(p,0o440)
        p=Path(root+"/profile/auth.json");p.touch(mode=0o400)
        mask=Path(root)/"interop-mask";mask.touch(mode=0o444)
        os.chown(root+"/relay",r.pw_uid,u.pw_gid);os.chmod(root+"/relay",0o2750)
        path=root+"/relay/socket"
        # Resolve only the fixed allowlist outside the relay; the isolated relay
        # receives numeric destinations, never the host resolver or profile mounts.
        native_path()
        review=Path(root)/"review";review.mkdir(mode=0o755);review.chmod(0o755)
        for name in (Path(__file__).name,"wsl-native-contained-preflight.py","wsl-account-network.py"):
            source=Path(__file__).with_name(name)
            z=source.lstat()
            require(stat.S_ISREG(z.st_mode) and z.st_uid==0 and not z.st_mode&0o022 and z.st_nlink==1,"untrusted review input")
            dest=review/name;dest.write_bytes(source.read_bytes());dest.chmod(0o444)
        proc=subprocess.Popen(relay_command(review,root+"/relay",u.pw_uid,r.pw_uid,r.pw_gid,ips,probe_port),env={"PATH":"/usr/bin:/bin"},stdin=subprocess.DEVNULL)
        try:
            for _ in range(80):
                if os.path.exists(path):break
                require(proc.poll() is None,"relay stopped");time.sleep(.1)
            require(os.path.exists(path),"relay unavailable")
            subprocess.run(["/usr/bin/unshare","--pid","--ipc","--mount","--mount-proc","--net","--fork","--kill-child","--propagation","private",PY,"-I","-B",__file__,"inner",root,str(u.pw_uid),str(u.pw_gid),str(r.pw_uid),str(os.getpid()),os.readlink("/proc/self/ns/ipc"),mode],env={"PATH":"/usr/sbin:/usr/bin:/bin"},check=True,timeout=150 if mode=="development-pilot" else 75)
        finally:
            if proc.poll() is None:proc.terminate()
            try:proc.wait(timeout=3)
            except subprocess.TimeoutExpired:proc.kill();proc.wait()
def process_identity(pid):
    try:
        fields=Path("/proc",str(pid),"stat").read_text().rsplit(")",1)[1].split()
        return fields[19],fields[0]
    except (FileNotFoundError,ProcessLookupError):return None
def run_transient(unit,properties,args,timeout):
    require(re.fullmatch(r"guinyoon-(?:account-review|account-development-preflight|account-development-pilot|lifecycle-fixture)-[a-f0-9]{32}",unit) is not None,"invalid unit")
    cg=Path("/sys/fs/cgroup/system.slice")/(unit+".service")
    require(not cg.exists(),"unit already exists")
    seen={}
    cmd=["/usr/bin/systemd-run","--quiet","--wait","--pipe","--collect","--unit="+unit,*["--property="+x for x in properties],*args]
    with tempfile.TemporaryFile() as out,tempfile.TemporaryFile() as err:
        p=subprocess.Popen(cmd,stdin=subprocess.DEVNULL,stdout=out,stderr=err)
        end=time.monotonic()+timeout
        try:
            while p.poll() is None:
                try:pids=(cg/"cgroup.procs").read_text().split()
                except FileNotFoundError:pids=[]
                for pid in pids:
                    identity=process_identity(pid)
                    if identity:seen[pid]=identity[0]
                if time.monotonic()>=end:raise TimeoutError("transient controller deadline")
                time.sleep(.05)
        finally:
            if p.poll() is None:
                # Only the unique unit created by this call, never a shared service.
                subprocess.run(["/usr/bin/systemctl","stop",unit+".service"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=8,check=True)
                try:p.wait(timeout=5)
                except subprocess.TimeoutExpired:p.kill();p.wait()
            for _ in range(40):
                try:residual=(cg/"cgroup.procs").read_text().strip()
                except FileNotFoundError:residual=""
                alive=[pid for pid,start in seen.items() if (i:=process_identity(pid)) and i[0]==start and i[1]!="Z"]
                if not alive and not residual:break
                time.sleep(.1)
            else:raise RuntimeError("transient cgroup residual")
        require(len(seen)>=2,"insufficient process observation")
        out.seek(0);err.seek(0)
        stdout=out.read(65537);stderr=err.read(65537)
        require(len(stdout)<=65536 and len(stderr)<=65536,"service output limit")
        return subprocess.CompletedProcess(cmd,p.returncode,stdout.decode(),stderr.decode()),len(seen)
def main():
    allowed=("development-preflight","development-pilot")
    if len(sys.argv)==1 or len(sys.argv)==2 and sys.argv[1] in allowed:
        require(os.getuid()==0,"operator only")
        mode="observe" if len(sys.argv)==1 else sys.argv[1]
        require(mode!="development-pilot","NO-GO: model-visible host tools remain and signed independent release is absent")
        prefixes={"observe":"guinyoon-account-review-","development-preflight":"guinyoon-account-development-preflight-","development-pilot":"guinyoon-account-development-pilot-"}
        unit=prefixes[mode]+uuid.uuid4().hex
        ips=resolve_ips()
        with socket.socket(socket.AF_INET,socket.SOCK_STREAM) as listener:
            listener.bind(("127.0.0.2",0));listener.listen(2);probe_port=listener.getsockname()[1]
            with socket.create_connection(("127.0.0.2",probe_port),timeout=2):pass
            with listener.accept()[0]:pass
            runtime=180 if mode=="development-pilot" else 90
            timeout=195 if mode=="development-pilot" else 105
            p,observed=run_transient(unit,["IPAddressDeny=any","IPAddressAllow=127.0.0.1/32 "+" ".join(ip+"/32" for ip in sorted(set(ips.values()))),"RestrictAddressFamilies=AF_UNIX AF_INET AF_NETLINK","KillMode=control-group","TimeoutStopSec=3s","RuntimeMaxSec="+str(runtime)+"s","UMask=0077"],[PY,"-I","-B",__file__,"service",json.dumps(ips),str(probe_port),mode],timeout)
            listener.settimeout(.2)
            try:conn,_=listener.accept()
            except TimeoutError:pass
            else:conn.close();raise RuntimeError("denied listener received connection")
        require(p.returncode==0,"isolated account operation failed; inspect sanitized diagnostics: "+p.stderr[:2500])
        result=json.loads(p.stdout.strip())
        if mode=="observe":require(result.get("modelCalled") is False and result.get("executionAuthorized") is False,"invalid observation report")
        elif mode=="development-preflight":require(result.get("modelCalled") is False and result.get("executionAuthorized") is False and result.get("productionAuthorized") is False,"invalid development preflight report")
        else:require(result.get("modelCalled") is True and result.get("syntheticOnly") is True and result.get("productionAuthorized") is False and result.get("additionalSpendAuthorizedKrw")==0,"invalid development pilot report")
        print(json.dumps({**result,"systemdServiceExited":True,"observedProcesses":observed,"observedCgroupEmpty":True,"serviceIpPolicyRequested":True,"relaySyntheticEgressDenied":True,"productionEgressVerified":False,"providerBillingEnforced":False}),flush=True);return
    mode=sys.argv[1];a=sys.argv[2:]
    if mode=="service" and len(a)==3:return service(a[0],int(a[1]),a[2])
    if mode=="relay" and len(a)==4:return relay(a[0],int(a[1]),a[2],int(a[3]))
    if mode=="inner" and len(a)==7:return inner(a[0],int(a[1]),int(a[2]),int(a[3]),a[4],a[5],a[6])
    if mode=="worker" and len(a)==5:return worker(a[0],int(a[1]),a[2],a[3],a[4])
    raise RuntimeError("account observation, development preflight, and one-turn development pilot only")
if __name__=="__main__":main()
