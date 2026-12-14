#!/usr/bin/python3
"""Local hook sink. Only redacted session metadata leaves this process."""
import fcntl
import hashlib
import json
import os
import sys
import tempfile
import time
from pathlib import Path

START, END = "Session started", "Session ended"
WORK, THINK, DONE = "Working", "Thinking", "Turn finished"
ASK, WAIT, FAIL = "Approval requested", "Waiting for input", "Turn failed"
COMMON = {"SessionStart": START, "SessionEnd": END, "UserPromptSubmit": WORK,
          "PermissionRequest": ASK, "Stop": DONE}
ADAPTERS = {
    "codex": {**COMMON, "agent-turn-complete": DONE, "Interrupt": "Interrupted"},
    "claude": {**COMMON, "StopFailure": FAIL},
    "gemini": {"SessionStart": START, "BeforeAgent": WORK, "AfterAgent": DONE, "SessionEnd": END},
    "cursor": {"sessionStart": START, "beforeSubmitPrompt": WORK, "stop": DONE, "sessionEnd": END},
    "antigravity": {"SessionStart": START, "PreInvocation": THINK, "PostInvocation": WORK, "Stop": DONE},
    "copilot": {"sessionStart": START, "userPromptSubmitted": WORK, "agentStop": DONE,
                "sessionEnd": END, "permissionRequest": ASK},
    "opencode": {"busy": WORK, "reasoning": THINK, "permission": ASK, "question": WAIT,
                 "error": FAIL, "idle": DONE, "deleted": END},
}


def codex_memory_path(cwd):
    """Match the Codex work area before reducing the path to a project label."""
    if not isinstance(cwd, str) or not cwd:
        return False
    path = Path(os.path.normpath(os.path.expanduser(cwd)))
    homes = {Path.home() / ".codex"}
    if os.environ.get("CODEX_HOME"):
        homes.add(Path(os.path.abspath(os.path.expanduser(os.environ["CODEX_HOME"]))))
    return any(path.is_relative_to(home / name) for home in homes
               for name in ("memories", "memories_v2"))


def legacy_memory(row):
    # Older snapshots retained only basenames. New hooks explicitly distinguish
    # user workspaces with this same name outside the Codex state directory.
    return (isinstance(row, dict) and row.get("agent") == "codex"
            and row.get("project") == "memories_v2" and row.get("workspace") is not True)


def write_snapshot(snapshot, items):
    with tempfile.NamedTemporaryFile(dir=snapshot.parent, delete=False, mode="w") as tmp:
        json.dump(items, tmp)
    os.replace(tmp.name, snapshot)


def clean_legacy(root):
    """Remove pre-upgrade memory activity without inventing a session-end event."""
    snapshot = root / "activity.json"
    if not snapshot.is_file():
        return
    with (root / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if snapshot.stat().st_size >= 131072:
            return
        rows = json.loads(snapshot.read_bytes())
        if isinstance(rows, list) and any(map(legacy_memory, rows)):
            write_snapshot(snapshot, [row for row in rows if not legacy_memory(row)])


def record(agent, data, root, supplied=None):
    if not isinstance(data, dict):
        return
    event = supplied or data.get("hook_event_name") or data.get("hookEventName") or data.get("type")
    state = ADAPTERS[agent].get(event)
    if event == "Notification" and agent in ("claude", "gemini"):
        state = {"ToolPermission": ASK, "permission_prompt": ASK,
                 "idle_prompt": WAIT}.get(data.get("notification_type"))
    if agent == "cursor" and event == "stop":
        state = {"error": FAIL, "aborted": "Interrupted"}.get(data.get("status"), DONE)
    session = (data.get("conversation_id") or data.get("conversationId") or
               data.get("session_id") or data.get("sessionId") or data.get("thread-id"))
    if not state or not isinstance(session, str) or not session or len(session) > 1024:
        return
    paths = data.get("workspace_roots") or data.get("workspacePaths")
    cwd = data.get("cwd") or (paths[0] if isinstance(paths, list) and paths else "")
    if agent == "codex" and codex_memory_path(cwd):
        # Ignore the full lifecycle, including stop / notify events.
        return
    project = Path(cwd).name[:96] if isinstance(cwd, str) else ""
    project = "".join(c for c in project if c.isprintable())
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    key = hashlib.sha256((agent + session).encode()).hexdigest()[:24]
    snapshot = root / "activity.json"
    with (root / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        try:
            items = json.loads(snapshot.read_bytes()) if snapshot.stat().st_size < 131072 else []
        except (ValueError, OSError):
            items = []
        now = int(time.time())
        items = [i for i in items if isinstance(i, dict) and isinstance(i.get("time"), int)
                 and i["time"] > now - 43200 and i.get("status") != END and not legacy_memory(i)
                 and not (i.get("agent") in ("antigravity", "opencode")
                          and i.get("status") in (DONE, FAIL) and i["time"] <= now - 6)] if isinstance(items, list) else []
        old = next((i for i in items if i.get("key") == key), {})
        items = [i for i in items if i.get("key") != key]
        if state != END:
            if agent == "opencode" and state == DONE and old.get("status") == FAIL:
                return
            row = {"key": key, "agent": agent, "status": state, "time": now,
                   "started": now if state == START else old.get("started"),
                   "project": project or old.get("project", "")}
            if agent == "codex" and row["project"] == "memories_v2":
                row["workspace"] = True
            items.insert(0, row)
        write_snapshot(snapshot, items[:32])


if __name__ == "__main__":
    os.umask(0o077)
    try:
        root = Path(os.environ.get("XDG_STATE_HOME") or Path.home()/".local/state")/"prism"
        if sys.argv[1:] == ["--clean-legacy-memory"]:
            clean_legacy(root)
            sys.exit(0)
        agent = sys.argv[1]
        explicit = sys.argv[2] if agent == "copilot" else None
        raw = sys.argv[2] if agent == "codex" and len(sys.argv) > 2 else sys.stdin.buffer.read(1048577)
        if len(raw) <= 1048576:
            record(agent, json.loads(raw), root, explicit)
    except (ValueError, TypeError, KeyError, IndexError, OSError, RecursionError):
        pass
    if len(sys.argv) > 1 and sys.argv[1] in ("gemini", "antigravity", "cursor", "copilot"):
        print("{}")
