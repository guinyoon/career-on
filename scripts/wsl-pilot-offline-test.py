#!/usr/bin/env python3
# Offline unit checks; run with a fresh unauthenticated HOME and isolated network.
import importlib.util,json,sys,time,subprocess
spec=importlib.util.spec_from_file_location("pilot",sys.argv[1]);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def fixture():
    return {"observedAt":int(time.time()*1000),"usageKnown":True,"ordinaryUsageAllowed":True,"zeroCreditVerified":True,"exhausted":False,"modelCalled":False,"executionAuthorized":False,"additionalSpendAuthorizedKrw":0,"windows":[{"usedPercent":0,"windowDurationMins":300,"resetsAt":int(time.time())+18000},{"usedPercent":7,"windowDurationMins":10080,"resetsAt":int(time.time())+604800}]}
u=fixture();assert m.pilot_usage_ok(u)
for k,v in [("zeroCreditVerified",False),("exhausted",True),("ordinaryUsageAllowed",False),("observedAt",0),("windows",[])]:
    assert not m.pilot_usage_ok({**u,k:v})
events=[{"type":"thread.started"},{"type":"turn.started"},{"type":"item.completed","item":{"type":"agent_message","text":json.dumps({"draft":"GUINYOON_PILOT_OK","uncertainties":[]})}},{"type":"turn.completed"}]
def encode(e):return "\n".join(json.dumps(x) for x in e).encode()
assert m.parse_pilot(encode(events))["pilotResultVerified"]
for e in [events[:-1],events+[events[-1]],events[:2]+[{"type":"item.started","item":{"type":"command_execution"}}]+events[2:],events[1:]]:
    try:m.parse_pilot(encode(e))
    except RuntimeError:pass
    else:raise AssertionError("unexpected events accepted")
# The actual binary may force features back on. Report this as an explicit blocker,
# not a passing live-pilot check.
import os
mismatched=m.pilot_feature_state(dict(os.environ))
print(json.dumps({"usageFixturePassed":True,"strictEventFixturesPassed":True,"nativeFeatureOverridesVerified":len(m.PILOT_FEATURES)-len(mismatched),"unverifiedFeatures":mismatched,"featureGatePassed":not mismatched,"modelCalled":False,"independentReleaseRecorded":False}))
if mismatched:sys.exit(2)
