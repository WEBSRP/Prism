#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
arch=$(dpkg-architecture -qDEB_HOST_MULTIARCH)
mutter="/usr/lib/$arch/mutter-16"
export LD_LIBRARY_PATH="/usr/lib/gnome-shell:$mutter${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export GI_TYPELIB_PATH="/usr/lib/gnome-shell:$mutter${GI_TYPELIB_PATH:+:$GI_TYPELIB_PATH}"
export G_RESOURCE_OVERLAYS="/org/gnome/shell/ui=$root/tests/host:/org/gnome/shell/misc=$root/tests/services"
export XDG_STATE_HOME="$tmp" XDG_RUNTIME_DIR="$tmp" XDG_CACHE_HOME="$tmp" GSETTINGS_BACKEND=memory GSETTINGS_SCHEMA_DIR="$tmp"
glib-compile-schemas --strict --targetdir="$tmp" extension/schemas
export DBUS_SESSION_BUS_ADDRESS="unix:path=$tmp/no-session-bus" DBUS_SYSTEM_BUS_ADDRESS="unix:path=$tmp/no-system-bus"
export PRISM_CLK_TCK=$(getconf CLK_TCK)
gjs -m tests/native.js "$@"
