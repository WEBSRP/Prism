#!/usr/bin/python3
"""Sample an explicitly selected process. Does not change the desktop."""
import argparse
import json
import os
import statistics
import subprocess
import sys
import time
from pathlib import Path


def read(pid):
    p=Path("/proc")/str(pid)
    fields=(p/"stat").read_text().rsplit(")",1)[1].split()
    pss=next(int(line.split()[1]) for line in (p/"smaps_rollup").read_text().splitlines() if line.startswith("Pss:"))
    return int(fields[11])+int(fields[12]),pss,int(fields[19])


def sample(pid, seconds):
    ticks=os.sysconf("SC_CLK_TCK")
    cpu0,mem0,born=read(pid)
    start=time.monotonic()
    memory=[mem0]
    for _ in range(seconds):
        time.sleep(1)
        cpu,mem,birth=read(pid)
        if birth!=born: raise RuntimeError("Process restarted")
        memory.append(mem)
    elapsed=time.monotonic()-start
    return {"pid":pid,"birth_ticks":born,"seconds":round(elapsed,3),"cpu_pct_one_core":round(100*(cpu-cpu0)/ticks/elapsed,4),
            "pss_median_kib":statistics.median(memory),"pss_range_kib":[min(memory),max(memory)],"pss_end_kib":memory[-1]}


if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("label")
    p.add_argument("--seconds",type=int,default=120)
    p.add_argument("--pid",type=int)
    args=p.parse_args()
    if args.seconds<1:p.error("Use at least one second")
    if not args.pid:
        found=subprocess.run(["pgrep","-u",str(os.getuid()),"-x","gnome-shell"],capture_output=True,text=True).stdout.split()
        if len(found)!=1:p.error("Select the Shell PID using --pid")
        args.pid=int(found[0])
    try: print(json.dumps({"label":args.label,**sample(args.pid,args.seconds)}))
    except (OSError,RuntimeError) as e:sys.exit(str(e))
