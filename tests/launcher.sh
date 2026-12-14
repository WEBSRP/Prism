#!/bin/bash
# Exercise desktop-file discovery and dispatch separately from the session bus.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export XDG_DATA_HOME="$tmp/user data 50%" XDG_STATE_HOME="$tmp/state" XDG_DATA_DIRS="$tmp/system"
export XDG_CONFIG_HOME="$tmp/config" XDG_CACHE_HOME="$tmp/cache" XDG_RUNTIME_DIR="$tmp/run"
export XDG_CURRENT_DESKTOP=GNOME XDG_SESSION_TYPE=wayland GSETTINGS_BACKEND=keyfile
export DBUS_SESSION_BUS_ADDRESS="unix:path=$tmp/no-session" DBUS_SYSTEM_BUS_ADDRESS="unix:path=$tmp/no-system"
export PRISM_LAUNCH_ARGS="$tmp/argv"
mkdir -p "$XDG_RUNTIME_DIR" "$tmp/bin" "$XDG_DATA_DIRS"
ln -s /usr/share/mime "$XDG_DATA_DIRS/mime"
chmod 700 "$XDG_RUNTIME_DIR"
cat >"$tmp/bin/gjs" <<'CLI'
#!/bin/sh
case "${2:-}" in
    */gallery.js) printf '%s\n' "$@" >"$PRISM_LAUNCH_ARGS" ;;
    *) exec /usr/bin/gjs "$@" ;;
esac
CLI
chmod +x "$tmp/bin/gjs"
export PATH="$tmp/bin:$PATH"
uuid=prism@local.widgetkit
dest="$XDG_DATA_HOME/gnome-shell/extensions/$uuid"
id=local.widgetkit.Prism
desktop="$XDG_DATA_HOME/applications/$id.desktop"
icon="$XDG_DATA_HOME/icons/hicolor/scalable/apps/$id.svg"
schema=org.gnome.shell.extensions.prism
check_launch() {
    rm -f "$PRISM_LAUNCH_ARGS"
    desktop-file-validate "$desktop"
    gjs -m "$root/tests/launcher.js"
    for ((i=0; i<50; i++)); do [[ -s $PRISM_LAUNCH_ARGS ]] && break; sleep 0.05; done
    /usr/bin/python3 - "$PRISM_LAUNCH_ARGS" "$1" <<'PY'
from pathlib import Path
import sys
from urllib.parse import unquote, urlparse

option, argument = Path(sys.argv[1]).read_text().splitlines()
assert option == '-m'
assert unquote(urlparse(argument).path) == sys.argv[2], argument
PY
}

# An existing hicolor cache can hide an otherwise correctly installed icon.
mkdir -p "$(dirname "$icon")"
cp "$root/extension/assets/$id.svg" "$(dirname "$icon")/other-app.svg"
gtk4-update-icon-cache -q -t "$XDG_DATA_HOME/icons/hicolor"
"$root/scripts/install.sh" >/dev/null
check_launch "$dest/gallery.js"
gsettings --schemadir "$dest/schemas" set "$schema" theme Dark
# Recreate the launcher symlink from release -2 to exercise a real upgrade.
rm "$desktop"
ln -s "../gnome-shell/extensions/$uuid/assets/$id.desktop" "$desktop"
"$root/scripts/install.sh" >/dev/null
check_launch "$dest/gallery.js"
[[ $(gsettings --schemadir "$dest/schemas" get "$schema" theme) == "'Dark'" ]]
mkdir -p "$tmp/schemas"
cp "$dest/schemas/gschemas.compiled" "$tmp/schemas/"
"$root/scripts/uninstall.sh" >/dev/null
[[ ! -L $desktop && ! -e $desktop && ! -L $icon && ! -e $icon ]]
[[ -e "$(dirname "$icon")/other-app.svg" ]]
gjs -m "$root/tests/launcher.js" absent
[[ $(gsettings --schemadir "$tmp/schemas" get "$schema" theme) == "'Dark'" ]]

# A pre-existing unrelated file must survive both a failed install and cleanup.
echo unrelated > "$icon"
if "$root/scripts/install.sh" >"$tmp/collision.log" 2>&1; then echo 'Expected path collision' >&2; exit 1; fi
[[ ! -e $dest && ! -e $desktop && ! -L $desktop && $(cat "$icon") == unrelated ]]
"$root/scripts/uninstall.sh" >/dev/null
[[ $(cat "$icon") == unrelated ]]
rm -- "$icon"
echo unrelated > "$desktop"
if "$root/scripts/install.sh" >"$tmp/collision.log" 2>&1; then echo 'Expected desktop collision' >&2; exit 1; fi
"$root/scripts/uninstall.sh" >/dev/null
[[ $(cat "$desktop") == unrelated && ! -e $dest && ! -L $icon ]]
rm -- "$desktop"

# A fixture checkout keeps schema compilation in --dev mode out of the source tree.
dev="$tmp/dev checkout"
mkdir -p "$dev/extension/schemas"
ln -s "$root/scripts" "$dev/scripts"
ln -s "$root/extension/assets" "$dev/extension/assets"
ln -s "$root/extension/gallery.js" "$dev/extension/gallery.js"
cp "$root/extension/metadata.json" "$dev/extension/"
cp "$root"/extension/schemas/*.gschema.xml "$dev/extension/schemas/"
"$dev/scripts/install.sh" --dev >/dev/null
[[ -L $dest ]]
check_launch "$dest/gallery.js"
"$root/scripts/uninstall.sh" >/dev/null
[[ ! -e $desktop && ! -L $desktop && ! -L $icon && -f $dev/extension/metadata.json ]]

if [[ $# == 1 ]]; then
    dpkg-deb -x "$1" "$tmp/debian"
    export XDG_DATA_HOME="$tmp/debian/usr/share"
    desktop="$XDG_DATA_HOME/applications/$id.desktop"
    [[ -f "$XDG_DATA_HOME/gnome-shell/extensions/$uuid/gallery.js" ]]
    check_launch "/usr/share/gnome-shell/extensions/$uuid/gallery.js"
fi
echo 'PASS Prism launcher discovery, icon rendering, native gallery dispatch and installation lifecycle'
