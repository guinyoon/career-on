#!/usr/bin/env python3
"""One-shot native WSL account boundary and independently released fixed synthetic pilot."""
import contextlib
import ipaddress
import json
import os
import pwd
import select
import shutil
import socket
import socketserver
import ssl
import subprocess
import sys
import tempfile
import threading
import stat
import time
import fcntl
import hashlib
import re

def strict_json(raw):
    def pairs(items):
        out = {}
        for k, v in items:
            if k in out:
                raise ValueError("duplicate JSON key")
            out[k] = v
        return out
    def constant(_):
        raise ValueError("nonfinite JSON constant")
    try:
        return json.loads(raw, object_pairs_hook=pairs, parse_constant=constant)
    except (ValueError, TypeError, UnicodeError) as e:
        raise RuntimeError("invalid strict JSON") from e

@contextlib.contextmanager
def exclusive_pilot_lock(base):
    s = os.lstat(base)
    if not stat.S_ISDIR(s.st_mode) or s.st_uid != os.geteuid() or s.st_mode & 0o022:
        raise RuntimeError("trusted operator directory required")
    fd = os.open(os.path.join(base, "pilot-execution.lock"),
                 os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
    try:
        s = os.fstat(fd)
        if not stat.S_ISREG(s.st_mode) or s.st_uid != os.geteuid() or stat.S_IMODE(s.st_mode) != 0o600 or s.st_nlink != 1:
            raise RuntimeError("invalid lock metadata")
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as e:
            raise RuntimeError("another pilot owns execution lock") from e
        yield
    finally:
        os.close(fd)

def consume_release_locked(base, wrapper_sha, now=None):
    raise RuntimeError("NO-GO: unsigned JSON release receipts are not accepted")

def verify_development_release(work, wrapper_sha, now=None):
    raise RuntimeError("NO-GO: unsigned reviewer attestations are not accepted")

BASE = "/opt/guinyoon-v1"
BIN = BASE + "/runtime/vendor/x86_64-unknown-linux-musl/bin/codex"
ALLOW = {"auth.openai.com:443", "chatgpt.com:443"}
PY = "/usr/bin/python3"
def pump(a,b):
    with a,b:
        a.settimeout(25); b.settimeout(25)
        end=time.monotonic()+120
        while time.monotonic()<end:
            ready,_,_=select.select([a,b],[],[],10)
            if not ready: continue
            for src in ready:
                data=src.recv(16384)
                if not data:return
                (b if src is a else a).sendall(data)
def read_head(s):
    data=b""
    while not data.endswith(b"\r\n\r\n"):
        c=s.recv(1)
        if not c or len(data)>=8192:raise ValueError("header limit")
        data+=c
    return data
def outer_handler(s):
    try:
        s.settimeout(8)
        first=read_head(s).split(b"\r\n",1)[0].decode("ascii").split(" ")
        if len(first)!=3 or first[0]!="CONNECT" or first[1] not in ALLOW or first[2] not in ("HTTP/1.0","HTTP/1.1"):
            s.sendall(b"HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");return
        host=first[1][:-4]
        ips=list(dict.fromkeys(x[4][0] for x in socket.getaddrinfo(host,443,socket.AF_INET,socket.SOCK_STREAM)))
        if not ips or not all(ipaddress.ip_address(x).is_global for x in ips):raise ValueError("nonpublic resolution")
        upstream=socket.create_connection((ips[0],443),timeout=8)
        s.sendall(b"HTTP/1.1 200 Connection Established\r\n\r\n")
        pump(s,upstream)
    except (OSError,ValueError):
        with contextlib.suppress(OSError):s.close()
class Limited(socketserver.ThreadingMixIn):
    daemon_threads=True
    slots=threading.BoundedSemaphore(8)
    def process_request(self,request,address):
        if not self.slots.acquire(False):
            self.shutdown_request(request);return
        try:super().process_request(request,address)
        except BaseException:self.slots.release();raise
    def process_request_thread(self,request,address):
        try:super().process_request_thread(request,address)
        finally:self.slots.release()
class Outer(Limited,socketserver.UnixStreamServer):pass
class Inner(Limited,socketserver.TCPServer):pass
class Handler(socketserver.BaseRequestHandler):
    def handle(self):outer_handler(self.request)
def outer(path):
    with Outer(path,Handler) as server:
        os.chmod(path,0o600)
        server.serve_forever(poll_interval=.25)
def inner_proxy(path):
    class Bridge(socketserver.BaseRequestHandler):
        def handle(self):
            try:
                u=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM)
                u.connect(path);pump(self.request,u)
            except OSError:pass
    return Inner(("127.0.0.1",0),Bridge)
def check_connect(port,authority,tls_check):
    with socket.create_connection(("127.0.0.1",port),timeout=8) as c:
        c.sendall(("CONNECT "+authority+" HTTP/1.1\r\nHost: "+authority+"\r\n\r\n").encode("ascii"))
        first=read_head(c).split(b"\r\n",1)[0]
        if not tls_check:return first.startswith(b"HTTP/1.1 403 ")
        if not first.startswith(b"HTTP/1.1 200 "):return False
        with ssl.create_default_context().wrap_socket(c,server_hostname=authority[:-4]) as t:
            return bool(t.getpeercert())
def sandbox_checks(env,path,port):
    def run(args):
        return subprocess.run([BIN,"sandbox","-P","guinyoon_v1","-C",BASE+"/work","--",*args],env=env,cwd=BASE+"/work",capture_output=True,text=True,timeout=8)
    a=run(["/bin/cat",BASE+"/work/canary.txt"])
    if a.returncode!=0 or a.stdout!="GUINYOON_RUNTIME_CANARY":raise RuntimeError("native sandbox positive control failed")
    r=run(["/bin/cat",BASE+"/profile/config.toml"])
    denied=r.returncode!=0 and "forced_login_method" not in r.stdout
    # The same proxy is reachable outside the native sandbox, but neither its
    # TCP listener nor Unix socket may be reached by the sandboxed command.
    code="import socket,sys\nfor family,addr in [(socket.AF_INET,('127.0.0.1',int(sys.argv[1]))),(socket.AF_UNIX,sys.argv[2])]:\n try:\n  with socket.socket(family,socket.SOCK_STREAM) as s:\n   s.settimeout(1);s.connect(addr)\n except OSError:pass\n else:sys.exit(2)\nprint('DENIED')"
    n=run([PY,"-c",code,str(port),path])
    if not denied or n.returncode!=0 or n.stdout.strip()!="DENIED":raise RuntimeError("nested sandbox boundary failed: profileDenied="+str(denied)+" networkExit="+str(n.returncode)+" networkMarker="+str(n.stdout.strip()=="DENIED")+" diagnostic="+n.stderr[:200])
    return {"nativeReadVerified":True,"nativeProfileDenied":True,"nativeRelayDenied":True}
def usage(env,work=None):
    import math,re
    p=subprocess.Popen([BIN,"app-server","--listen","stdio://"],env=env,cwd=work or BASE+"/work",stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
    deadline=time.monotonic()+20
    buf=b"";total=0
    def send(v):
        p.stdin.write(json.dumps(v).encode()+b"\n");p.stdin.flush()
    def result(i):
        nonlocal buf,total
        while time.monotonic()<deadline:
            if b"\n" not in buf:
                if not select.select([p.stdout],[],[],max(0,deadline-time.monotonic()))[0]:break
                b=os.read(p.stdout.fileno(),8192)
                if not b:break
                total+=len(b);buf+=b
                if total>262144:raise RuntimeError("RPC output limit")
                continue
            line,buf=buf.split(b"\n",1)
            r=json.loads(line)
            if "id" not in r:continue
            if r.get("id")!=i or "error" in r or not isinstance(r.get("result"),dict):raise RuntimeError("unexpected RPC reply")
            return r["result"]
        raise RuntimeError("RPC timeout or closed")
    try:
        send({"id":1,"method":"initialize","params":{"clientInfo":{"name":"guinyoon-wsl-account","version":"0.1.0"},"capabilities":{"experimentalApi":False}}});result(1)
        send({"method":"initialized"})
        send({"id":2,"method":"account/read","params":{"refreshToken":False}})
        if (result(2).get("account") or {}).get("type")!="chatgpt":raise RuntimeError("ChatGPT login required")
        send({"id":3,"method":"account/rateLimits/read"});r=result(3)
        b=(r.get("rateLimitsByLimitId") or {}).get("codex") or r.get("rateLimits") or {}
        windows=[b[k] for k in ("primary","secondary") if b.get(k) is not None]
        valid=bool(windows) and all(type(w.get("usedPercent")) in (int,float) and math.isfinite(w["usedPercent"]) and 0<=w["usedPercent"]<=100 and type(w.get("windowDurationMins")) is int and w["windowDurationMins"]>0 for w in windows)
        c=b.get("credits") or {}
        zero=c.get("hasCredits") is False and c.get("unlimited") is False and isinstance(c.get("balance"),str) and re.fullmatch(r"0(?:\.0+)?",c["balance"]) is not None
        ordinary=r.get("ordinaryUsageAllowed")
        return {"observedAt":int(time.time()*1000),"usageKnown":valid,"windows":[{"usedPercent":w["usedPercent"],"windowDurationMins":w["windowDurationMins"],"resetsAt":w.get("resetsAt") if type(w.get("resetsAt")) is int else None} for w in windows] if valid else [],"ordinaryUsageAllowed":ordinary if type(ordinary) is bool else None,"zeroCreditVerified":zero,"exhausted":bool((valid and any(w["usedPercent"]>=100 for w in windows)) or b.get("rateLimitReachedType") or b.get("spendControlReached") is True or ordinary is False),"additionalSpendAuthorizedKrw":0,"executionAuthorized":False,"modelCalled":False}
    finally:
        p.terminate()
        try:p.wait(timeout=3)
        except subprocess.TimeoutExpired:p.kill();p.wait()

# Fixed first-model pilot; no arbitrary input, no project access.
PILOT_FEATURES=(
    "apps","auth_elicitation","browser_use","browser_use_external","browser_use_full_cdp_access",
    "code_mode","code_mode_host","code_mode_only","code_mode_tool_search","collaboration_modes",
    "computer_use","fast_mode","hooks","image_generation","in_app_browser","multi_agent",
    "multi_agent_v2","multi_agent_v2_dynamic_tools","plugin_sharing","plugins","remote_plugin",
    "request_permissions_tool","send_message_to_user_async","shell_tool","skill_mcp_dependency_install",
    "sleep_tool","ultrafast_mode","unified_exec","unified_exec_tty"
)
PILOT_PROMPT="Return exactly a JSON object with draft equal to GUINYOON_PILOT_OK and uncertainties equal to an empty array. Do not use tools or inspect files."
PILOT_SCHEMA={"type":"object","additionalProperties":False,"required":["draft","uncertainties"],"properties":{"draft":{"type":"string","const":"GUINYOON_PILOT_OK"},"uncertainties":{"type":"array","maxItems":0,"items":{"type":"string"}}}}
def pilot_flags():
    return [arg for name in PILOT_FEATURES for arg in ("--disable",name)]
def pilot_usage_ok(u):
    now=int(time.time()*1000);w=u.get("windows",[])
    return (u.get("usageKnown") is True and u.get("ordinaryUsageAllowed") is True and u.get("zeroCreditVerified") is True and u.get("exhausted") is False and u.get("modelCalled") is False and u.get("executionAuthorized") is False and u.get("additionalSpendAuthorizedKrw")==0 and type(u.get("observedAt")) is int and 0<=now-u["observedAt"]<=30000 and len(w)==2 and {x["windowDurationMins"] for x in w}=={300,10080} and all(0<=x["usedPercent"]<100 and type(x["resetsAt"]) is int and x["resetsAt"]*1000>now for x in w))
def parse_pilot(raw):
    if len(raw)>131072:raise RuntimeError("pilot output limit")
    lines=raw.splitlines()
    if not 1<=len(lines)<=256:raise RuntimeError("pilot event limit")
    state=0;message=None
    for line in lines:
        e=strict_json(line)
        if not isinstance(e,dict):raise RuntimeError("invalid pilot event")
        kind=e.get("type")
        if kind=="thread.started" and state==0:state=1
        elif kind=="turn.started" and state==1:state=2
        elif kind=="item.completed" and state==2 and e.get("item",{}).get("type")=="agent_message" and message is None:
            message=strict_json(e["item"]["text"])
        elif kind=="turn.completed" and state==2 and message is not None:state=3
        else:raise RuntimeError("unexpected pilot event; reconcile before retry")
    if state!=3 or message!={"draft":"GUINYOON_PILOT_OK","uncertainties":[]}:raise RuntimeError("pilot expectation not met")
    return {"pilotResultVerified":True,"modelCalled":True,"syntheticOnly":True,"productionAuthorized":False,"submissionAuthorized":False}
def pilot_feature_state(env,work=None):
    p=subprocess.run([BIN,*pilot_flags(),"features","list"],env=env,cwd=work or BASE+"/work",capture_output=True,text=True,timeout=10)
    if p.returncode!=0 or len(p.stdout)>65536:raise RuntimeError("feature observation failed")
    values={x.split()[0]:x.split()[-1] for x in p.stdout.splitlines() if len(x.split())>=3 and x.split()[-1] in ("true","false")}
    missing=[k for k in PILOT_FEATURES if values.get(k)!="false"]
    enabled=[k for k,v in values.items() if v=="true"]
    return sorted(set(missing+enabled))
def parse_model_visible_tool_inventory(raw):
    if isinstance(raw,str):raw=raw.encode("utf-8")
    if not isinstance(raw,bytes) or len(raw)>262144:raise RuntimeError("tool inventory size limit")
    entries=strict_json(raw)
    if not isinstance(entries,list) or len(entries)>256:raise RuntimeError("invalid prompt-input structure")
    names=[]
    for entry in entries:
        if not isinstance(entry,dict):raise RuntimeError("invalid prompt-input entry")
        if entry.get("type")!="additional_tools":continue
        groups=entry.get("tools")
        if not isinstance(groups,list) or len(groups)>64:raise RuntimeError("invalid additional tool namespaces")
        for group in groups:
            if not isinstance(group,dict) or not isinstance(group.get("name"),str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,64}",group["name"]) or not isinstance(group.get("tools"),list):
                raise RuntimeError("invalid additional tool namespace")
            for tool in group["tools"]:
                if not isinstance(tool,dict) or not isinstance(tool.get("name"),str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,96}",tool["name"]):
                    raise RuntimeError("invalid additional tool entry")
                names.append(group["name"]+"."+tool["name"])
    if len(names)!=len(set(names)):raise RuntimeError("duplicate model-visible tool")
    return sorted(names)

def model_visible_tool_inventory(env,work=None):
    p=subprocess.run([BIN,*pilot_flags(),"debug","prompt-input",PILOT_PROMPT],env=env,cwd=work or BASE+"/work",capture_output=True,text=True,timeout=15)
    if p.returncode!=0 or len(p.stdout.encode("utf-8"))>262144:
        raise RuntimeError("model-visible tool inventory unavailable")
    return parse_model_visible_tool_inventory(p.stdout)
def development_pilot_args(work):
    if not os.path.isabs(work) or not os.path.isdir(work) or os.path.realpath(work)!=work:
        raise RuntimeError("isolated synthetic work directory required")
    schema=os.path.join(work,"pilot-schema.json")
    s=os.lstat(schema)
    if not stat.S_ISREG(s.st_mode) or s.st_uid!=0 or stat.S_IMODE(s.st_mode)!=0o444 or s.st_nlink!=1 or s.st_size>4096:
        raise RuntimeError("synthetic schema metadata mismatch")
    if json.load(open(schema))!=PILOT_SCHEMA:raise RuntimeError("synthetic schema mismatch")
    return [BIN,*pilot_flags(),"exec","--json","--color","never","--sandbox","read-only","--ephemeral","--skip-git-repo-check","--output-schema",schema,"--model","gpt-6.2-sol",PILOT_PROMPT]

def run_development_pilot(env,work,usage_before,read_usage):
    # A prompt-input inspection found host-injected functions/clock/collaboration tools.
    # CLI feature flags and an empty MCP list cannot remove this host tool surface.
    visible=model_visible_tool_inventory(env,work)
    if visible:raise RuntimeError("NO-GO: model-visible host tools remain: "+",".join(visible))
    raise RuntimeError("NO-GO: signed independent release and billing evidence are not verified")
def run_pilot(env):
    raise RuntimeError("NO-GO: independent review failed; inference disabled in this candidate")

MANAGED_REQUIREMENTS=b"[features]\nunified_exec = false\nshell_tool = false\n"
def mount_managed_policy(directory):
    # Caller is already in a fresh private mount namespace. Do not touch host /etc.
    if subprocess.check_output(["/usr/bin/findmnt","-n","-o","PROPAGATION","/"],text=True).strip()!="private":raise RuntimeError("private mount namespace required")
    if os.path.lexists("/etc/codex"):raise RuntimeError("existing managed policy; do not replace")
    os.mkdir(directory+"/upper",0o755);os.mkdir(directory+"/ovwork",0o700)
    subprocess.run(["/usr/bin/mount","-t","overlay","overlay","-o","lowerdir=/etc,upperdir="+directory+"/upper,workdir="+directory+"/ovwork","/etc"],check=True)
    os.mkdir("/etc/codex",0o755)
    fd=os.open("/etc/codex/requirements.toml",os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o444)
    with os.fdopen(fd,"wb") as f:f.write(MANAGED_REQUIREMENTS)
def verify_pilot_schema():
    p=BASE+"/work/pilot-schema.json"
    s=os.lstat(p)
    if not stat.S_ISREG(s.st_mode) or s.st_uid!=0 or stat.S_IMODE(s.st_mode)!=0o444 or s.st_nlink!=1 or s.st_size>4096:raise RuntimeError("pilot schema metadata mismatch")
    if json.load(open(p))!=PILOT_SCHEMA:raise RuntimeError("pilot schema changed")
    return p

def inner(path,mode,managed_dir=None):
    if mode=="pilot":raise RuntimeError("NO-GO: inference disabled in this candidate")
    if os.getuid()!=0:raise RuntimeError("namespace setup requires operator")
    if mode in ("pilot","pilot-check"):
        if not managed_dir:raise RuntimeError("managed policy directory required")
        mount_managed_policy(managed_dir)
    subprocess.run(["/usr/sbin/ip","link","set","lo","up"],check=True)
    if open("/proc/net/route").read().strip().splitlines()[1:]:raise RuntimeError("unexpected IPv4 route")
    if {x["ifname"] for x in json.loads(subprocess.check_output(["/usr/sbin/ip","-j","link","show"]))}!={"lo"}:raise RuntimeError("unexpected network interface")
    u=pwd.getpwnam("guinyoon-v1")
    os.setgroups([]);os.setgid(u.pw_gid);os.setuid(u.pw_uid)
    if os.getuid()==0:raise RuntimeError("uid drop")
    os.umask(0o077)
    with inner_proxy(path) as p:
        threading.Thread(target=p.serve_forever,daemon=True).start()
        port=p.server_address[1]
        direct=False
        try:
            with socket.create_connection(("1.1.1.1",443),timeout=1):pass
        except OSError:direct=True
        r={"directDenied":direct,"unlistedDenied":check_connect(port,"example.com:443",False),"apiDenied":check_connect(port,"api.openai.com:443",False),"authTls":check_connect(port,"auth.openai.com:443",True),"chatgptTls":check_connect(port,"chatgpt.com:443",True)}
        if not all(r.values()):raise RuntimeError("network checks failed")
        env={"PATH":"/usr/bin:/bin","HOME":BASE+"/home","CODEX_HOME":BASE+"/profile","SSL_CERT_FILE":"/etc/ssl/certs/ca-certificates.crt"}
        for k in ("HTTPS_PROXY","HTTP_PROXY","ALL_PROXY","https_proxy","http_proxy","all_proxy"):env[k]="http://127.0.0.1:"+str(port)
        r.update(sandbox_checks(env,path,port))
        if mode=="probe":
            p=subprocess.run([BIN,"doctor","--network-only","--json"],env=env,cwd=BASE+"/work",capture_output=True,text=True,timeout=30)
            checks=json.loads(p.stdout).get("checks",{}) if p.returncode==0 and len(p.stdout)<65536 else {}
            reachable=checks.get("network.provider_reachability",{}).get("status")=="ok"
            if not reachable:raise RuntimeError("native HTTPS reachability unverified")
            print(json.dumps({**r,"nativeHttpsReachable":True,"onlyLoopbackInterface":True,"nonRoot":True,"modelCalled":False,"executionAuthorized":False}),flush=True)
        elif mode=="status":
            p=subprocess.run([BIN,"login","status"],env=env,cwd=BASE+"/work",capture_output=True,text=True,timeout=8)
            print(json.dumps({"profilePrepared":True,"chatgptLogin":p.returncode==0 and "logged in using chatgpt" in (p.stdout+p.stderr).lower(),"credentialsPrinted":False,"modelCalled":False,"executionAuthorized":False}),flush=True)
        elif mode=="usage":
            print(json.dumps(usage(env)),flush=True)
        elif mode=="pilot-check":
            verify_pilot_schema()
            missing=pilot_feature_state(env)
            if missing:raise RuntimeError("managed features still enabled")
            u=usage(env)
            if not pilot_usage_ok(u):raise RuntimeError("included quota or billing not verified")
            print(json.dumps({**r,"managedFeaturesVerified":len(PILOT_FEATURES),"usageEligible":True,"schemaVerified":True,"managedPolicyPresent":True,"modelCalled":False,"executionAuthorized":False,"independentReleaseRecorded":False}),flush=True)
        elif mode=="pilot":
            print(json.dumps(run_pilot(env)),flush=True)
        elif mode=="login":
            subprocess.run([BIN,"login","--device-auth"],env=env,cwd=BASE+"/work",check=True,timeout=540)
        else:raise RuntimeError("unsupported mode")
def main():
    if len(sys.argv)==3 and sys.argv[1]=="outer":return outer(sys.argv[2])
    if len(sys.argv)==4 and sys.argv[1]=="inner" and sys.argv[3] in ("probe","login","usage","status"):return inner(sys.argv[2],sys.argv[3])
    if len(sys.argv)==5 and sys.argv[1]=="inner" and sys.argv[3] in ("pilot","pilot-check"):return inner(sys.argv[2],sys.argv[3],sys.argv[4])
    if len(sys.argv)!=2 or sys.argv[1] not in ("probe","login","usage","status","pilot","pilot-check") or os.getuid()!=0:raise RuntimeError("explicit operator mode")
    mode=sys.argv[1]
    if mode=="login" and not sys.stdin.isatty():raise RuntimeError("interactive login only")
    if open(BASE+"/GUINYOON_RUNTIME").read().strip()!="guinyoon-wsl-runtime-v1":raise RuntimeError("dedicated runtime missing")
    u=pwd.getpwnam("guinyoon-v1")
    cfg=BASE+"/profile/config.toml"
    s=os.lstat(cfg)
    if not stat.S_ISREG(s.st_mode) or s.st_uid!=0 or s.st_gid!=u.pw_gid or stat.S_IMODE(s.st_mode)!=0o440 or s.st_nlink!=1:raise RuntimeError("profile configuration ownership mismatch")
    expected='forced_login_method = "chatgpt"\ncli_auth_credentials_store = "file"\napproval_policy = "never"\nweb_search = "disabled"\ndefault_permissions = "guinyoon_v1"\n[permissions.guinyoon_v1.filesystem]\n":minimal" = "read"\n"/opt/guinyoon-v1/runtime" = "read"\n"/opt/guinyoon-v1/work" = "read"\n"/opt/guinyoon-v1/profile" = "deny"\n"/opt/guinyoon-v1/home" = "deny"\n"/mnt" = "deny"\n[permissions.guinyoon_v1.network]\nenabled = false\n'
    if open(cfg).read()!=expected:raise RuntimeError("profile configuration changed")
    auth=BASE+"/profile/auth.json"
    if os.path.lexists(auth):
        a=os.lstat(auth)
        if not stat.S_ISREG(a.st_mode) or a.st_uid!=u.pw_uid or a.st_nlink!=1 or stat.S_IMODE(a.st_mode)&0o077:raise RuntimeError("credential metadata invalid")
    if mode=="pilot":raise RuntimeError("NO-GO: inference disabled in this candidate")
    root=tempfile.mkdtemp(prefix="guinyoon-egress-",dir="/run")
    relay=None
    managed=None
    try:
        # Private ephemeral socket path; unprivileged relay, no persistent network change.
        os.chown(root,u.pw_uid,u.pw_gid);os.chmod(root,0o700)
        path=root+"/relay.sock"; script=os.path.realpath(__file__)
        relay=subprocess.Popen(["/usr/bin/setpriv","--reuid="+str(u.pw_uid),"--regid="+str(u.pw_gid),"--clear-groups","--no-new-privs",PY,"-I","-B",script,"outer",path],env={"PATH":"/usr/bin:/bin"},stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        for _ in range(50):
            if os.path.exists(path):break
            if relay.poll() is not None:raise RuntimeError("relay failed")
            time.sleep(.1)
        if not os.path.exists(path):raise RuntimeError("relay unavailable")
        args=["/usr/bin/unshare","--net","--fork","--kill-child"]
        suffix=[]
        if mode in ("pilot","pilot-check"):
            managed=tempfile.mkdtemp(prefix="guinyoon-managed-run-",dir="/var/tmp")
            args+=["--mount","--propagation","private"]
            suffix=[managed]
        subprocess.run([*args,PY,"-I","-B",script,"inner",path,mode,*suffix],env={"PATH":"/usr/sbin:/usr/bin:/bin"},check=True,timeout=600 if mode=="login" else 110)
    finally:
        if relay:
            relay.terminate()
            try:relay.wait(timeout=3)
            except subprocess.TimeoutExpired:relay.kill();relay.wait()
        shutil.rmtree(root)
        if managed:shutil.rmtree(managed)
if __name__=="__main__":
    try:main()
    except Exception as e:
        print("WSL account network operation stopped: "+(str(e) if type(e) is RuntimeError else type(e).__name__),file=sys.stderr)
        sys.exit(1)
