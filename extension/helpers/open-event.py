"""Hand a locally generated event to the configured calendar importer."""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

root=Path(os.environ.get("XDG_CACHE_HOME") or Path.home()/".cache")/"prism/events"
root.mkdir(parents=True,exist_ok=True,mode=0o700)
with tempfile.NamedTemporaryFile(prefix="event-",suffix=".ics",dir=root,delete=False) as tmp:
    tmp.write(sys.argv[1][:8192].encode())
for p in sorted(root.glob("event-*.ics"),key=lambda p:p.stat().st_mtime,reverse=True)[16:]:
    p.unlink(missing_ok=True)
subprocess.run(["gio","open",tmp.name],timeout=8,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
print(json.dumps({"opened":True}))
