import importlib.util,json,socket,ssl,time,unittest
from pathlib import Path
from unittest.mock import patch
spec=importlib.util.spec_from_file_location("observe",Path(__file__).with_name("wsl-isolated-account-observation.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Fake:
    def __init__(self,b):self.b=b
    def settimeout(self,t):self.timeout=t
    def recv(self,n):v=self.b[:n];self.b=self.b[n:];return v
def header(authority=b"chatgpt.com:443",extra=b"",method=b"CONNECT",host=None):
    return method+b" "+authority+b" HTTP/1.1\r\nHost: "+(authority if host is None else host)+b"\r\n"+extra+b"\r\n"
def clienthello(host):
    i,o=ssl.MemoryBIO(),ssl.MemoryBIO()
    c=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT).wrap_bio(i,o,server_hostname=host)
    try:c.do_handshake()
    except ssl.SSLWantReadError:pass
    return o.read()
class Test(unittest.TestCase):
    def parse(self,b):return m.connect_host(Fake(b),time.monotonic()+5)
    def test_allowed(self):
        for h in m.HOSTS:
            f=Fake(header(h.encode()+b":443",b"User-Agent: fixture\r\nProxy-Connection: Keep-Alive\r\n")+b"TLS")
            self.assertEqual(m.connect_host(f,time.monotonic()+5),h)
            self.assertEqual(f.b,b"TLS")
    def test_invalid(self):
        for b in (header(b"api.openai.com:443"),header(b"chatgpt.com:80"),header(method=b"GET"),header(host=b"example.com:443"),
                  header(extra=b"Host: chatgpt.com:443\r\n"),header(extra=b"Content-Length: 0\r\n"),
                  header(extra=b"Transfer-Encoding: chunked\r\n"),header(extra=b"Proxy-Authorization: synthetic\r\n"),
                  header(extra=b" Connection: close\r\n"),header(extra=b"Connection: upgrade\r\n"),
                  header(extra=b"User-Agent: bad\x00value\r\n"),header(extra=b"User-Agent: "+b"x"*8192+b"\r\n"),
                  b"CONNECT chatgpt.com:443 HTTP/1.1\r\n\r\n",header()[:-1]):
            with self.subTest(prefix=b[:70]),self.assertRaises(ValueError):self.parse(b)
    def test_deadline(self):
        with patch.object(m.time,"monotonic",side_effect=[0,0.5,1.1]):
            with self.assertRaises(TimeoutError):m.connect_host(Fake(header()),1)
    def test_tls(self):
        raw=clienthello("chatgpt.com")
        self.assertEqual(m.hello(Fake(raw),"chatgpt.com"),raw)
        for invalid in (clienthello("example.com"),raw[:15],b"GET / HTTP/1.1\r\n"):
            with self.assertRaises(ValueError):m.hello(Fake(invalid),"chatgpt.com")
        with self.assertRaises(TimeoutError):m.hello(Fake(raw),"chatgpt.com",deadline=time.monotonic()-1)

class RpcTest(unittest.TestCase):
    def exchange(self,events):
        sent=[]
        stream=iter(events)
        def receive():
            return next(stream)
        result=m.read_only_account_rpc(sent.append,receive,self.strict)
        return sent,result
    @staticmethod
    def strict(raw):
        def pairs(items):
            out={}
            for k,v in items:
                if k in out:raise RuntimeError("duplicate key")
                out[k]=v
            return out
        return json.loads(raw,object_pairs_hook=pairs)
    def events(self):
        return [b'{"id":1,"result":{}}',b'{"method":"account/updated","params":{}}',b'{"id":2,"result":{"account":{"type":"chatgpt"}}}',b'{"id":3,"result":{}}']
    def test_fixed_sequence(self):
        sent,result=self.exchange(self.events())
        self.assertEqual([x["method"] for x in sent],["initialize","initialized","account/read","account/rateLimits/read"])
        self.assertIs(sent[2]["params"]["refreshToken"],False)
        self.assertEqual(result,{})
    def test_reject_unexpected(self):
        for invalid in (b'{"id":true,"result":{}}',b'{"id":2,"result":{}}',b'{"id":1,"result":{},"method":"tool/call"}',b'{"id":1,"error":{}}',b'{"method":"turn/started","params":{}}',b'{"method":"configWarning","params":{"summary":"synthetic warning"}}',b'{"id":1,"method":"account/updated","params":{}}',b'{"id":1,"id":1,"result":{}}'):
            with self.subTest(raw=invalid),self.assertRaises(RuntimeError):
                self.exchange([invalid]+self.events())
    def test_disabled_remote_control_only(self):
        def event(status,**extra):
            return json.dumps({"method":"remoteControl/status/changed","params":{"installationId":"fixture","serverName":"fixture","status":status,**extra}}).encode()
        self.exchange([event("disabled")]+self.events())
        stamped=json.loads(event("disabled"));stamped["emittedAtMs"]=123456
        self.exchange([json.dumps(stamped).encode()]+self.events())
        for bad in (True,-1,"123"):
            stamped["emittedAtMs"]=bad
            with self.assertRaises(RuntimeError):self.exchange([json.dumps(stamped).encode()]+self.events())
        for invalid in (event("connected"),event("connecting"),event("errored"),event("disabled",environmentId="fixture"),event("disabled",unknown=True)):
            with self.assertRaises(RuntimeError):self.exchange([invalid]+self.events())
    def test_notification_cap(self):
        with self.assertRaises(RuntimeError):
            self.exchange([b'{"method":"account/updated","params":{}}']*33+self.events())
    def test_wrong_account(self):
        with self.assertRaises(RuntimeError):
            self.exchange([b'{"id":1,"result":{}}',b'{"id":2,"result":{"account":{"type":"apiKey"}}}'])
    def test_usage_projection(self):
        now=1000000
        primary={"usedPercent":0,"windowDurationMins":300,"resetsAt":2000}
        secondary={"usedPercent":7,"windowDurationMins":10080,"resetsAt":3000}
        credits={"hasCredits":False,"unlimited":False,"balance":"0.00"}
        def report(**changes):
            return m.project_usage({"ordinaryUsageAllowed":True,"rateLimits":{"primary":primary,"secondary":secondary,"credits":credits,**changes}},now)
        self.assertTrue(report()["usageKnown"]);self.assertTrue(report()["zeroCreditVerified"])
        self.assertFalse(report(secondary={**secondary,"resetsAt":1000})["usageKnown"])
        self.assertFalse(report(secondary={**secondary,"usedPercent":True})["usageKnown"])
        self.assertFalse(report(secondary={**secondary,"windowDurationMins":300})["usageKnown"])
        self.assertFalse(report(credits={**credits,"balance":"1"})["zeroCreditVerified"])
        self.assertTrue(report(primary={**primary,"usedPercent":100})["exhausted"])
        self.assertTrue(report(spendControlReached=True)["exhausted"])
        self.assertFalse(report()["executionAuthorized"])

if __name__=="__main__":unittest.main(verbosity=2)
