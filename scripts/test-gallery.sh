#!/bin/bash
# Open the installed Applications entry in a private GTK display and session.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d)
# The document portal may still be releasing its private FUSE mount on exit.
cleanup() {
    for ((i=0;i<30;i++)); do
        if ! grep -Fq " $tmp/run/doc " /proc/self/mountinfo; then break; fi
        sleep 0.1
    done
    rm -rf --one-file-system -- "$tmp"
}
trap cleanup EXIT
export XDG_DATA_HOME="$tmp/data" XDG_STATE_HOME="$tmp/state"
export XDG_CONFIG_HOME="$tmp/config" XDG_CACHE_HOME="$tmp/cache" XDG_RUNTIME_DIR="$tmp/run"
export XDG_DATA_DIRS=/usr/local/share:/usr/share
export GDK_BACKEND=x11 GSK_RENDERER=cairo GTK_A11Y=atspi GIO_USE_VFS=local
export XDG_SESSION_TYPE=x11 XDG_CURRENT_DESKTOP=GNOME GSETTINGS_BACKEND=keyfile
export LC_ALL=C.UTF-8 DBUS_SYSTEM_BUS_ADDRESS="unix:path=$tmp/no-system"
unset WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS SESSION_MANAGER AT_SPI_BUS_ADDRESS
mkdir -m 700 "$XDG_RUNTIME_DIR"
xvfb-run -a dbus-run-session -- bash -eu -c '
    "$1/scripts/install.sh" >/dev/null
    GSETTINGS_BACKEND=memory gjs -m "$1/tests/gallery-actions.js" "$XDG_DATA_HOME/gnome-shell/extensions/prism@local.widgetkit"
    /usr/bin/python3 "$1/tests/gallery.py" "$2"
' _ "$root" "$tmp"
