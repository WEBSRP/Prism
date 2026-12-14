#!/usr/bin/python3
"""Measure short-lived helpers from the parent, including interpreter startup."""
import json
import os
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from PIL import Image

helpers=Path(__file__).resolve().parents[1]/"extension/helpers"


def measure(argv, env):
    start=time.monotonic_ns()
    p=subprocess.Popen([sys.executable,*argv],env=env,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
    peak=0
    while True:
        try:
            for line in Path(f"/proc/{p.pid}/smaps_rollup").read_text().splitlines():
                if line.startswith("Pss:"):
                    peak=max(peak,int(line.split()[1]));break
        except (FileNotFoundError,ProcessLookupError):
            pass
        done,status,usage=os.wait4(p.pid,os.WNOHANG)
        if done:break
        time.sleep(.002)
    p.returncode=os.waitstatus_to_exitcode(status)
    with p.stdout: output=json.load(p.stdout)
    if p.returncode or not output:raise RuntimeError("Helper returned no observation")
    return [(time.monotonic_ns()-start)/1e6,1000*(usage.ru_utime+usage.ru_stime),peak]


with tempfile.TemporaryDirectory() as tmp:
    env=dict(os.environ,XDG_CACHE_HOME=tmp)
    src=Path(tmp)/"cover.png"
    Image.new("RGB",(640,640),"#925e71").save(src)
    for label,argv in [("local-probe",[helpers/"probe.py","local",""]),
                       ("warm-artwork",[helpers/"artwork.py",src.as_uri(),"no","disc"])]:
        measure(argv,env)
        samples=[measure(argv,env) for _ in range(12)]
        elapsed,cpu,peak=map(statistics.median,zip(*samples))
        print(json.dumps({"helper":label,"samples":12,"median_wall_ms":round(elapsed,2),
                          "median_cpu_ms":round(cpu,2),"median_sampled_peak_pss_kib":peak}))
