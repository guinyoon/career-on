"""Credential-free synthetic tests; no installation or model calls."""
import importlib.util,json,os,sys,tempfile,time,unittest
from types import SimpleNamespace
from unittest.mock import patch
from pathlib import Path
from multiprocessing import Process,Queue
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
spec=importlib.util.spec_from_file_location("candidate",HERE/"wsl-account-network.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
isolated_spec=importlib.util.spec_from_file_location("isolated_candidate",HERE/"wsl-isolated-account-observation.py")
isolated=importlib.util.module_from_spec(isolated_spec);isolated_spec.loader.exec_module(isolated)
strict_json,exclusive_pilot_lock,consume_release_locked=m.strict_json,m.exclusive_pilot_lock,m.consume_release_locked
verify_development_release=m.verify_development_release
parse_model_visible_tool_inventory=m.parse_model_visible_tool_inventory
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
    def test_unsigned_release_is_never_consumed(self):
        self.receipt()
        with exclusive_pilot_lock(self.base):
            with self.assertRaisesRegex(RuntimeError,"unsigned JSON"):
                consume_release_locked(self.base,H)
        self.assertTrue(self.path.exists(),"rejected approval must remain untouched")
    def test_legacy_boolean_development_release_is_rejected(self):
        self.receipt()
        with self.assertRaisesRegex(RuntimeError,"unsigned reviewer"):
            verify_development_release(self.base,H)
        self.assertTrue(self.path.exists())
    def test_feature_blocklist_detects_unreviewed_enabled_flags(self):
        self.assertEqual(len(m.PILOT_FEATURES),29)
        self.assertTrue({"collaboration_modes","sleep_tool","code_mode_only","send_message_to_user_async","unified_exec_tty"}.issubset(set(m.PILOT_FEATURES)))
        output="\n".join(name+" stable false" for name in m.PILOT_FEATURES)+"\nfuture_host_tool stable true\n"
        with patch.object(m.subprocess,"run",return_value=SimpleNamespace(returncode=0,stdout=output)):
            self.assertEqual(m.pilot_feature_state({},self.base),["future_host_tool"])
    def test_model_visible_tool_inventory(self):
        raw=json.dumps([
            {"type":"message","role":"developer"},
            {"type":"additional_tools","tools":[
                {"name":"functions","tools":[{"name":"exec"},{"name":"wait"}]},
                {"name":"collaboration","tools":[{"name":"spawn_agent"},{"name":"send_message"}]},
                {"name":"clock","tools":[{"name":"sleep"}]}
            ]}
        ])
        self.assertEqual(parse_model_visible_tool_inventory(raw),[
            "clock.sleep","collaboration.send_message","collaboration.spawn_agent","functions.exec","functions.wait"
        ])
        self.assertEqual(parse_model_visible_tool_inventory('[{"type":"message","role":"user"}]'),[])
        with self.assertRaisesRegex(RuntimeError,"duplicate"):
            parse_model_visible_tool_inventory('[{"type":"additional_tools","tools":[{"name":"functions","tools":[{"name":"exec"},{"name":"exec"}]}]}]')
        with self.assertRaisesRegex(RuntimeError,"invalid"):
            parse_model_visible_tool_inventory('[{"type":"additional_tools","tools":"not-an-array"}]')
    def test_development_pilot_stays_blocked_for_host_tools_and_unsigned_release(self):
        with patch.object(m,"model_visible_tool_inventory",return_value=["functions.exec","collaboration.spawn_agent"]):
            with self.assertRaisesRegex(RuntimeError,"host tools remain"):
                m.run_development_pilot({},self.base,{},lambda:{})
        with patch.object(m,"model_visible_tool_inventory",return_value=[]):
            with self.assertRaisesRegex(RuntimeError,"signed independent release"):
                m.run_development_pilot({},self.base,{},lambda:{})
    def test_all_direct_pilot_entrypoints_fail_before_environment_or_network_setup(self):
        ips=json.dumps({"auth.openai.com":"1.1.1.1","chatgpt.com":"1.1.1.1"})
        with self.assertRaisesRegex(RuntimeError,"NO-GO"):
            m.inner("/nonexistent","pilot")
        with self.assertRaisesRegex(RuntimeError,"NO-GO"):
            m.run_pilot({})
        with self.assertRaisesRegex(RuntimeError,"NO-GO"):
            isolated.service(ips,12345,"development-pilot")
        with self.assertRaisesRegex(RuntimeError,"NO-GO"):
            isolated.worker("/nonexistent",1,"1","1","development-pilot")
        with self.assertRaisesRegex(RuntimeError,"NO-GO"):
            isolated.inner("/nonexistent",1,1,1,"1","1","development-pilot")
        with self.assertRaisesRegex(RuntimeError,"NO-GO"):
            m.inner("/nonexistent","pilot")
    def test_no_go(self):
        with self.assertRaisesRegex(RuntimeError,"NO-GO"):m.run_pilot({})
        with self.assertRaisesRegex(RuntimeError,"NO-GO"):m.inner("/nonexistent","pilot","/nonexistent")
if __name__=="__main__":unittest.main(verbosity=2)
