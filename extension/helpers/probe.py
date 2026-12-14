"""One bounded, read-only observation. All targets are explicitly selected locally."""
import json
import os
import re
import selectors
import signal
import shutil
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit


def command(args):
    import ctypes
    env = dict(os.environ, AWS_PAGER="", AWS_MAX_ATTEMPTS="1", AWS_CLI_AUTO_PROMPT="off")
    parent = os.getpid()

    def lifetime():
        # Linux PR_SET_PDEATHSIG prevents an SSH/AWS child from surviving a cancelled helper.
        if ctypes.CDLL(None).prctl(1, signal.SIGKILL, 0, 0, 0) or os.getppid() != parent:
            os._exit(1)

    with subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, env=env, preexec_fn=lifetime) as proc:
        data = bytearray()
        deadline = time.monotonic() + 8
        try:
            with selectors.DefaultSelector() as selector:
                selector.register(proc.stdout, selectors.EVENT_READ)
                while True:
                    if not selector.select(max(0, deadline - time.monotonic())) or time.monotonic() >= deadline:
                        raise TimeoutError("Command timed out")
                    block = os.read(proc.stdout.fileno(), 8192)
                    if not block:
                        break
                    data.extend(block)
                    if len(data) > 131072:
                        raise ValueError("Provider output too large")
            if proc.wait(timeout=max(0, deadline - time.monotonic())):
                raise ValueError("Command unavailable or access denied")
            return data.decode(errors="replace").strip()
        finally:
            if proc.poll() is None:
                proc.kill()



def local():
    mem = dict((a.rstrip(":"), int(b)) for a, b, *_ in
               (line.split() for line in Path("/proc/meminfo").read_text().splitlines()))
    disk = shutil.disk_usage("/")
    uptime = int(float(Path("/proc/uptime").read_text().split()[0]))
    cpu = list(map(int, Path("/proc/stat").read_text().splitlines()[0].split()[1:9]))
    net = [line.split(":")[1].split() for line in Path("/proc/net/dev").read_text().splitlines()[2:]
           if line.split(":")[0].strip() != "lo"]
    return {"status": "Available", "RAM": f"{100*(1-mem['MemAvailable']/mem['MemTotal']):.0f}%",
            "Disk": f"{100*disk.used/disk.total:.0f}%", "Uptime": f"{uptime//3600}h {(uptime//60)%60}m",
            "_cpu": [sum(cpu), cpu[3]+cpu[4]], "_bytes": sum(int(n[0])+int(n[8]) for n in net)}


def cloud_metrics(kind, target):
    from datetime import datetime, timedelta, timezone
    namespace = "AWS/" + kind.upper()
    dimension = "InstanceId" if kind == "ec2" else "DBInstanceIdentifier"
    metrics = [("CPUUtilization","CPU (%)","Average")]
    if kind=="ec2":
        metrics += [("NetworkIn","Received (bytes/5 min)","Sum"),("NetworkOut","Sent (bytes/5 min)","Sum")]
    else:
        metrics += [("FreeableMemory","Freeable RAM (bytes)","Average"),("FreeStorageSpace","Free disk (bytes)","Average")]
    end=datetime.now(timezone.utc)
    queries=[{"Id":"m"+str(i),"MetricStat":{"Metric":{"Namespace":namespace,"MetricName":metric,
              "Dimensions":[{"Name":dimension,"Value":target}]},"Period":300,"Stat":stat}}
             for i,(metric,title,stat) in enumerate(metrics)]
    raw=command(["aws","cloudwatch","get-metric-data","--metric-data-queries",json.dumps(queries),
                 "--start-time",(end-timedelta(minutes=20)).isoformat(),"--end-time",end.isoformat(),
                 "--scan-by","TimestampDescending","--no-paginate","--output","json"])
    result={}
    for row in json.loads(raw).get("MetricDataResults",[]):
        if row.get("Values") and row.get("Timestamps") and re.fullmatch(r"m[0-2]",row["Id"]):
            label=metrics[int(row["Id"][1:])][1]
            result[label]=f'{row["Values"][0]:,.1f} · {row["Timestamps"][0]}'
    return result or {"Metrics":"No samples in the last 20 minutes"}


def ssh_metrics(prefix):
    # Fixed remote commands only. The host alias is a separate validated argument.
    raw=command(prefix+["head -n 1 /proc/stat; cat /proc/uptime; cat /proc/meminfo; df -Pk /; cat /proc/net/dev"])
    lines=raw.splitlines()
    cpu=list(map(int,lines[0].split()[1:9]))
    memory={m[1]:int(m[2]) for m in re.finditer(r"^(MemTotal|MemAvailable):\s+(\d+)",raw,re.M)}
    disk=next((m[1] for m in re.finditer(r"\s(\d+%)\s+/$",raw,re.M)),None)
    net=[line.split(":",1)[1].split() for line in lines if re.match(r"^\s*[^ :]+:\s*\d+\s",line)
         and not line.lstrip().startswith("lo:") and len(line.split(":",1)[1].split())>=16]
    return {"_cpu":[sum(cpu),cpu[3]+cpu[4]],"_bytes":sum(int(n[0])+int(n[8]) for n in net),
            "RAM":f"{100*(1-memory['MemAvailable']/memory['MemTotal']):.0f}%","Disk":disk or "Unavailable",
            "Uptime":f"{int(float(lines[1].split()[0]))//3600}h"}


def probe(kind, target, detailed=False):
    if kind == "local":
        return local()
    if kind == "http":
        import http.client
        url = urlsplit(target)
        if url.scheme not in ("http", "https") or not url.hostname or url.username or url.password or url.fragment or url.query:
            raise ValueError("Use a credential-free HTTP(S) health URL")
        cls = http.client.HTTPSConnection if url.scheme == "https" else http.client.HTTPConnection
        conn = cls(url.hostname, url.port, timeout=5)
        try:
            conn.request("GET", url.path or "/", headers={"User-Agent": "Prism/1"})
            code = conn.getresponse().status
            return {"status": "Available" if 200 <= code < 400 else "Unhealthy", "HTTP": str(code)}
        except http.client.HTTPException as exc:
            raise ValueError("Invalid HTTP response") from exc
        finally:
            conn.close()
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]{0,126}", target):
        raise ValueError("Invalid resource name")
    if kind == "ssh":
        prefix=["ssh","-oBatchMode=yes","-oStrictHostKeyChecking=yes","-oConnectTimeout=4","-oClearAllForwardings=yes","-T",target]
        if detailed:
            return {"status":"Available",**ssh_metrics(prefix)}
        command(prefix+["true"])
        return {"status":"Available"}
    if kind == "docker":
        status=command(["docker","inspect","--type","container","--format","{{.State.Status}}",target])
        if detailed and status=="running":
            row=json.loads(command(["docker","stats","--no-stream","--format","{{json .}}",target]))
            return {"status":status,"CPU":row["CPUPerc"],"RAM":row["MemUsage"],"Network I/O":row["NetIO"]}
        return {"status":status}
    if kind == "wireguard":
        data=command(["wg","show",target,"latest-handshakes"])
        stamps=[int(s.split()[-1]) for s in data.splitlines() if s.strip()]
        return {"status":"Interface present","Latest handshake": time.strftime("%H:%M",time.localtime(max(stamps))) if any(stamps) else "Unavailable"}
    if kind == "ec2":
        return {"status":command(["aws","ec2","describe-instances","--instance-ids",target,"--query","Reservations[0].Instances[0].State.Name","--output","text"])}
    if kind == "rds":
        return {"status":command(["aws","rds","describe-db-instances","--db-instance-identifier",target,"--query","DBInstances[0].DBInstanceStatus","--output","text"])}
    raise ValueError("Unsupported provider")


def main():
    def timeout(_signal, _frame):
        raise TimeoutError("Probe timed out")
    signal.signal(signal.SIGALRM,timeout)
    signal.alarm(10)
    started = time.monotonic()
    try:
        result=probe(*sys.argv[1:3],detailed=sys.argv[3:4]==["metrics"])
        if sys.argv[3:4]==["metrics"] and sys.argv[1] in ("ec2","rds"):
            try: result.update(cloud_metrics(sys.argv[1],sys.argv[2]))
            except (OSError,ValueError,subprocess.SubprocessError): result["Metrics"]="Unavailable"
        result["Check time"]=f"{(time.monotonic()-started)*1000:.0f} ms"
    except (OSError, ValueError, KeyError, IndexError, ZeroDivisionError, subprocess.SubprocessError) as exc:
        result={"status":"Check failed","error": str(exc)[:180] if isinstance(exc,ValueError) else type(exc).__name__}
    result["checked"]=int(time.time())
    print(json.dumps(result))


if __name__ == "__main__":
    main()
