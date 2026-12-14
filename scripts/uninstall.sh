#!/bin/bash
set -euo pipefail
uuid=prism@local.widgetkit
root=$(cd "$(dirname "$0")/.." && pwd)
source "$root/scripts/launcher.sh"
dest="$data_dir/gnome-shell/extensions/$uuid"
backups="${XDG_STATE_HOME:-$HOME/.local/state}/prism/backups"
umask 077
mkdir -p "$backups"
exec 9>"$backups/install.lock"
flock -x 9
if [[ ! -e "$dest" && ! -L "$dest" ]]; then
    remove_launcher
    echo 'No user extension installation found'
    exit 0
fi
/usr/bin/python3 -c 'import json,sys;sys.exit(json.load(open(sys.argv[1])).get("uuid") != sys.argv[2])' "$dest/metadata.json" "$uuid"
if gnome-extensions list --enabled | grep -Fxq "$uuid"; then gnome-extensions disable "$uuid"; fi
backup=$(mktemp -d "$backups/uninstall-XXXXXX")
mv "$dest" "$backup/extension"
remove_launcher
echo "Removed user installation and launcher. Settings retained. Backup: $backup"
