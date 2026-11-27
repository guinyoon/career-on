import importlib.util,ssl,unittest
from pathlib import Path
p=Path(__file__).with_name("wsl-contained-account-observation.py")
spec=importlib.util.spec_from_file_location("observe",p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Fake:
    def __init__(self,b):self.b=b
    def recv(self,n):v=self.b[:n];self.b=self.b[n:];return v
def clienthello(host):
    i,o=ssl.MemoryBIO(),ssl.MemoryBIO();c=ssl.create_default_context().wrap_bio(i,o,server_hostname=host)
    try:c.do_handshake()
    except ssl.SSLWantReadError:pass
    return o.read()
class Test(unittest.TestCase):
    def test_match(self):
        raw=clienthello("chatgpt.com");self.assertEqual(m.hello(Fake(raw),"chatgpt.com"),raw)
    def test_mismatch(self):
        with self.assertRaises(ValueError):m.hello(Fake(clienthello("example.com")),"chatgpt.com")
    def test_truncated(self):
        with self.assertRaises(ValueError):m.hello(Fake(clienthello("chatgpt.com")[:15]),"chatgpt.com")
    def test_plain(self):
        with self.assertRaises(ValueError):m.hello(Fake(b"GET / HTTP/1.1\r\n"),"chatgpt.com")
if __name__=="__main__":unittest.main(verbosity=2)
