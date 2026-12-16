#!/bin/bash
# Run only against a disposable HOME, Secret Service and private bus.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
mkdir -p dist
tmp=$(mktemp -d "$root/dist/.keyring-XXXXXX")
trap 'rm -rf --one-file-system -- "$tmp"' EXIT
export HOME="$tmp" XDG_STATE_HOME="$tmp/state" XDG_RUNTIME_DIR="$tmp/run"
export XDG_DATA_HOME="$tmp/data" XDG_CONFIG_HOME="$tmp/config" XDG_CACHE_HOME="$tmp/cache"
export GNOME_KEYRING_CONTROL="$tmp/run/keyring" GSETTINGS_BACKEND=memory GSETTINGS_SCHEMA_DIR="$tmp"
export GTK_A11Y=none GDK_BACKEND=x11 GSK_RENDERER=cairo GIO_USE_VFS=local GTK_USE_PORTAL=0
export PYTHONDONTWRITEBYTECODE=1
unset DBUS_SESSION_BUS_ADDRESS SESSION_MANAGER WAYLAND_DISPLAY SSH_AUTH_SOCK
mkdir -m 700 -p "$XDG_RUNTIME_DIR" "$GNOME_KEYRING_CONTROL"
glib-compile-schemas --strict --targetdir="$tmp" extension/schemas
xvfb-run -a dbus-run-session -- bash -eu -c '
    printf "%s" "temporary-prism-test" | gnome-keyring-daemon --unlock --components=secrets --control-directory="$GNOME_KEYRING_CONTROL"
    timeout 30 gjs -m tests/scoreKeys.js
'
