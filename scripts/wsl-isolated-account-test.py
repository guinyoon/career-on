import importlib.util,socket,ssl,time,unittest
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
if __name__=="__main__":unittest.main(verbosity=2)
