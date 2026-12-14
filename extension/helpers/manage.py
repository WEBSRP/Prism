"""User-confirmed operations. Credentials and CLI profiles stay with their owning tools."""
import fcntl
import json
import os
import re
import stat
import subprocess
import sys
from pathlib import Path


def plan(kind, resource, action, dependency=""):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,126}", resource):
        raise ValueError("Invalid resource")
    if kind == "docker" and action in ("start", "stop", "restart"):
        return [(["docker", action, resource], 90)]
    if kind == "ec2" and re.fullmatch("i-[0-9a-f]{8,17}", resource):
        flag = ["--instance-ids", resource]
        if action == "restart":
            return [(["aws", "ec2", "reboot-instances", *flag], 30)]
        if action not in ("start", "stop"):
            raise ValueError("Unsupported EC2 action")
        ec2 = (["aws", "ec2", action+"-instances", *flag], 30)
        if not dependency:
            return [ec2]
        rds = plan("rds", dependency, action)
        if action == "start":
            return rds + [(["aws","rds","wait","db-instance-available","--db-instance-identifier",dependency],900),ec2]
        return [ec2,(["aws","ec2","wait","instance-stopped",*flag],900)] + rds
    if kind == "rds" and re.fullmatch(r"[A-Za-z][A-Za-z0-9-]{0,62}",resource) and action in ("start","stop","restart"):
        verb = "reboot" if action=="restart" else action
        return [(["aws","rds",verb+"-db-instance","--db-instance-identifier",resource],30)]
    raise ValueError("Unsupported operation")


def execute(kind, resource, action, dependency=""):
    if kind=="script":
        path=Path(resource)
        if not path.is_absolute() or path.is_symlink() or action!="run":
            raise ValueError("Select an absolute path to an executable script")
        info=path.stat()
        if not stat.S_ISREG(info.st_mode) or info.st_uid!=os.getuid() or info.st_mode&0o022 or not os.access(path,os.X_OK):
            raise ValueError("Script must be executable, owned by you and writable only by its owner")
        steps=[([resource],120)]
    else:
        steps=plan(kind,resource,action,dependency)
    # Serialize management operations across preferences windows and dependent resources.
    lockdir=Path(os.environ.get("XDG_RUNTIME_DIR") or Path.home()/".cache")/"prism"
    lockdir.mkdir(parents=True,mode=0o700,exist_ok=True)
    with (lockdir/"management.lock").open("a") as lock:
        try: fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError: raise ValueError("Another management operation is running") from None
        for i,(argv,timeout) in enumerate(steps,1):
            try:
                subprocess.run(argv,check=True,timeout=timeout,stdin=subprocess.DEVNULL,
                               stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
                               env=dict(os.environ,AWS_PAGER="",AWS_CLI_AUTO_PROMPT="off"))
            except (OSError, subprocess.SubprocessError):
                raise ValueError(f"Step {i} of {len(steps)} failed. Check provider state before retrying.") from None


if __name__=="__main__":
    try:
        execute(*sys.argv[1:])
        print(json.dumps({"message":"Command completed. Refresh provider state to verify."}))
    except (ValueError,OSError) as exc:
        print(json.dumps({"message":str(exc)[:200]}))
