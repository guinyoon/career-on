#!/usr/bin/env python3
"""Operator-only staging of fixed read-only account observation candidate."""
import os,subprocess,sys,tempfile,hashlib
from pathlib import Path
if len(sys.argv)!=1 or os.getuid()!=0:raise SystemExit("operator only")
names=("wsl-isolated-account-observation.py","wsl-native-contained-preflight.py","wsl-account-network.py")
with tempfile.TemporaryDirectory(prefix="guinyoon-isolated-review-",dir="/var/tmp") as d:
    root=Path(d);root.chmod(0o755)
    for name in names:
        data=Path(__file__).with_name(name).read_bytes()
        p=root/name;p.write_bytes(data);p.chmod(0o444)
        print(name+" "+hashlib.sha256(data).hexdigest(),file=sys.stderr,flush=True)
    result=subprocess.run(["/usr/bin/python3","-I","-B",str(root/names[0])],env={"PATH":"/usr/bin:/bin"},timeout=115)
    raise SystemExit(result.returncode)
