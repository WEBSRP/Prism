#!/usr/bin/python3
"""Opt-in per-user integrations. Never run as part of installation."""
import argparse
import json
import os
from pathlib import Path
import shlex
import tempfile

home = Path.home()
data = Path(os.environ.get("XDG_DATA_HOME") or home / ".local/share")
config = Path(os.environ.get("XDG_CONFIG_HOME") or home / ".config")
state = Path(os.environ.get("XDG_STATE_HOME") or home / ".local/state")
helpers = data / "gnome-shell/extensions/prism@local.widgetkit/helpers"
sink = helpers / "agent-event.py"
paths = {
    "antigravity": home / ".gemini/config/hooks.json",
    "cursor": home / ".cursor/hooks.json",
    "copilot": Path(os.environ.get("COPILOT_HOME") or home / ".copilot") / "hooks/prism.json",
    "opencode": config / "opencode/plugins/prism.js",
}


def render(agent, old, remove):
    cmd = shlex.quote(str(sink)) + " " + agent
    if agent == "opencode":
        if old and not old.startswith("// Prism OpenCode plugin."):
            raise ValueError("Unrelated OpenCode plugin at destination")
        return "" if remove else (helpers / "opencode.js").read_text().replace(
            "'__PRISM_SINK__'", json.dumps(str(sink)))
    obj = json.loads(old) if old else {}
    if agent == "antigravity":
        key = "prism-activity"
        if key in obj and cmd not in str(obj[key]):
            raise ValueError("Unrelated Antigravity entry at destination")
        if remove:
            obj.pop(key, None)
        else:
            obj[key] = {event: [{"type": "command", "command": cmd, "timeout": 3}]
                        for event in ("SessionStart", "PreInvocation", "PostInvocation", "Stop")}
    elif agent == "cursor":
        obj.setdefault("version", 1)
        hooks = obj.setdefault("hooks", {})
        for event in ("sessionStart", "beforeSubmitPrompt", "stop", "sessionEnd"):
            rows = [r for r in hooks.get(event, []) if r.get("command") != cmd]
            if not remove:
                rows.append({"command": cmd})
            if rows:
                hooks[event] = rows
            else:
                hooks.pop(event, None)
        if remove and obj == {"version": 1, "hooks": {}}:
            return ""
    elif agent == "copilot":
        expected = {"version": 1, "hooks": {
            event: [{"type": "command", "bash": cmd + " " + event, "timeoutSec": 3}]
            for event in ("sessionStart", "userPromptSubmitted", "agentStop", "sessionEnd")}}
        if old and obj != expected:
            raise ValueError("Unrelated Copilot hooks at destination")
        if remove:
            return ""
        obj = expected
    return json.dumps(obj, indent=2, ensure_ascii=False) + "\n" if obj else ""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("agents", nargs="+", choices=paths)
    parser.add_argument("--remove", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    if not args.remove and not os.access(sink, os.X_OK):
        parser.error("Install Prism for this user first")
    os.umask(0o077)
    changes = []
    for agent in dict.fromkeys(args.agents):
        path = paths[agent]
        if path.is_symlink():
            parser.error(f"Refusing to overwrite symbolic link {path}")
        old = path.read_text() if path.exists() else ""
        new = render(agent, old, args.remove)
        if old != new:
            changes.append((agent, path, old, new))
            print("Update" if new else "Remove", path)
    if not changes:
        print("No changes required")
    if args.dry_run or not changes:
        return
    base = state / "prism/backups"
    base.mkdir(parents=True, exist_ok=True)
    backup = Path(tempfile.mkdtemp(prefix="agents-", dir=base))
    print("Backups:", backup)
    for agent, path, old, new in changes:
        if path.exists():
            (backup / (agent + path.suffix)).write_text(old)
        if not new:
            path.unlink()
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as f:
            f.write(new)
        os.replace(f.name, path)


if __name__ == "__main__":
    main()
