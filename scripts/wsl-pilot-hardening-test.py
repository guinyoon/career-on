"""Credential-free synthetic tests; no installation or model calls."""
import importlib.util,json,os,sys,tempfile,time,unittest
from pathlib import Path
from multiprocessing import Process,Queue
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
spec=importlib.util.spec_from_file_location("candidate",HERE/"wsl-account-network.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
strict_json,exclusive_pilot_lock,consume_release_locked=m.strict_json,m.exclusive_pilot_lock,m.consume_release_locked
H="a"*64
def attempt(base,q):
    try:
        with exclusive_pilot_lock(base): q.put("unexpected")
    except RuntimeError:q.put("blocked")
class Hardening(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.base=self.tmp.name
        self.path=Path(self.base)/"pilot-release.json"
    def tearDown(self):self.tmp.cleanup()
    def receipt(self,**kw):
        r={"approvalId":"b"*32,"reviewer":"synthetic fixture","independentReview":True,"autoRechargeOff":True,"wrapperSha256":H,"expiresAt":int(time.time())+300,"scope":"one_synthetic_turn"}
        r.update(kw);self.path.write_text(json.dumps(r));self.path.chmod(0o400)
    def test_strict_json(self):
        self.assertEqual(strict_json('{"a":1}'),{"a":1})
        for raw in ['{"a":1,"a":2}','{"a":NaN}','{"a":Infinity}','[1,]']:
            with self.assertRaises(RuntimeError):strict_json(raw)
    def test_output_duplicate_keys(self):
        ev=[{"type":"thread.started"},{"type":"turn.started"},{"type":"item.completed","item":{"type":"agent_message","text":'{"draft":"GUINYOON_PILOT_OK","draft":"GUINYOON_PILOT_OK","uncertainties":[]}'}},{"type":"turn.completed"}]
        with self.assertRaises(RuntimeError):m.parse_pilot("\n".join(map(json.dumps,ev)).encode())
    def test_output_valid(self):
        ev=[{"type":"thread.started"},{"type":"turn.started"},{"type":"item.completed","item":{"type":"agent_message","text":'{"draft":"GUINYOON_PILOT_OK","uncertainties":[]}'}},{"type":"turn.completed"}]
        self.assertTrue(m.parse_pilot("\n".join(map(json.dumps,ev)).encode())["pilotResultVerified"])
    def test_multiprocess_lock(self):
        q=Queue()
        with exclusive_pilot_lock(self.base):
            p=Process(target=attempt,args=(self.base,q));p.start();p.join(5)
            self.assertEqual(p.exitcode,0);self.assertEqual(q.get(timeout=1),"blocked")
    def test_consumed_id_cannot_repeat(self):
        self.receipt()
        with exclusive_pilot_lock(self.base):
            self.assertEqual(consume_release_locked(self.base,H)["approvalId"],"b"*32)
            self.assertFalse(self.path.exists())
            self.receipt()
            with self.assertRaises(FileExistsError):consume_release_locked(self.base,H)
    def test_invalid_and_symlink(self):
        self.receipt(wrapperSha256="c"*64)
        with exclusive_pilot_lock(self.base):
            with self.assertRaises(RuntimeError):consume_release_locked(self.base,H)
        self.path.unlink();self.path.symlink_to("/dev/null")
        with exclusive_pilot_lock(self.base):
            with self.assertRaises(OSError):consume_release_locked(self.base,H)
    def test_no_go(self):
        with self.assertRaisesRegex(RuntimeError,"NO-GO"):m.run_pilot({})
        with self.assertRaisesRegex(RuntimeError,"NO-GO"):m.inner("/nonexistent","pilot","/nonexistent")
if __name__=="__main__":unittest.main(verbosity=2)
