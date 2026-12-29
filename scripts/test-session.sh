#!/bin/bash
# Smoke-test the packaged extension loader in an isolated headless Wayland session.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
uuid=prism@local.widgetkit
mkdir -p "$root/dist"
archive="$root/dist/$uuid.zip"
[[ -f "$archive" ]] || "$root/scripts/build.sh"
work=$(mktemp -d "$root/dist/.session-XXXXXX")
cleanup() {
    for ((i=0;i<30;i++)); do
        if ! grep -Fq " $work/run/" /proc/self/mountinfo; then break; fi
        sleep 0.1
    done
    rm -rf --one-file-system -- "$work"
}
trap cleanup EXIT
export XDG_DATA_HOME="$work/data" XDG_CONFIG_HOME="$work/config" XDG_CACHE_HOME="$work/cache" XDG_STATE_HOME="$work/state" XDG_RUNTIME_DIR="$work/run"
export GSETTINGS_BACKEND=keyfile LC_ALL=C XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=GNOME
unset DISPLAY SESSION_MANAGER AT_SPI_BUS_ADDRESS
export WAYLAND_DISPLAY=prism-smoke
mkdir -pm 700 "$XDG_RUNTIME_DIR" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_STATE_HOME"
GIO_USE_VFS=local timeout 10 dbus-run-session -- sh -c \
    'export DBUS_SYSTEM_BUS_ADDRESS="$DBUS_SESSION_BUS_ADDRESS"; gjs -m "$1"' sh "$root/tests/clipboard-auth.js"
target="$XDG_DATA_HOME/gnome-shell/extensions/$uuid"
mkdir -p "$target"
unzip -q "$archive" -d "$target"
fixture="$XDG_DATA_HOME/gnome-shell/extensions/pointer-test@prism.local"
mkdir -p "$fixture"
cp "$root/tests/clipboard.js" "$root/tests/workspaces.js" "$root/tests/cover.js" "$fixture/"
cp "$root/tests/pointer.js" "$fixture/extension.js"
mkdir -p "$XDG_DATA_HOME/applications"
cat > "$XDG_DATA_HOME/applications/com.spotify.Client.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Prism test player
Exec=gjs -m "$root/tests/spotify.js"
EOF
echo '{"uuid":"pointer-test@prism.local","name":"Prism pointer test","description":"Isolated input checks","shell-version":["48"]}' > "$fixture/metadata.json"
log="$root/dist/session-smoke.log"
if ! dbus-run-session -- bash -eu -o pipefail -c '
    uuid=$1
    gsettings set org.gnome.shell welcome-dialog-last-shown-version 48
    gsettings set org.gnome.mutter dynamic-workspaces false
    gsettings set org.gnome.desktop.wm.preferences num-workspaces 3
    gnome-shell --headless --wayland --no-x11 --virtual-monitor 1280x720 --sm-disable --wayland-display prism-smoke &
    compositor=$!
    trap '\''kill "$compositor" 2>/dev/null || true; wait "$compositor" 2>/dev/null || true'\'' EXIT
    for ((i=0;i<80;i++)); do
        kill -0 "$compositor" || exit 1
        if [[ ! -S $XDG_RUNTIME_DIR/$WAYLAND_DISPLAY ]]; then sleep 0.25; continue; fi
        if timeout 3 gnome-extensions info "$uuid" >/dev/null 2>&1; then break; fi
        sleep 0.25
    done
    for round in 1 2; do
        if [[ $round == 1 ]]; then
            timeout 15 gjs -m "$2/tests/enableGallery.js" "$3"
        else
            timeout 5 gnome-extensions enable "$uuid"
        fi
        active=0
        for ((i=0;i<25;i++)); do
            info=$(timeout 4 gnome-extensions info "$uuid")
            if [[ $info == *"State: ACTIVE"* ]]; then active=1; break; fi
            sleep 0.2
        done
        [[ $active == 1 ]] || { echo "$info"; exit 1; }
        if [[ $round == 2 ]]; then
            timeout 5 gnome-extensions enable pointer-test@prism.local
            result="$XDG_RUNTIME_DIR/prism-pointer-result"
            for ((i=0;i<450;i++)); do [[ -s $result ]] && break; sleep 0.1; done
            [[ -f $result && $(cat "$result") == PASS ]] || { cat "$result"; exit 1; }
            gnome-extensions disable pointer-test@prism.local
        fi
        sleep 1
        timeout 5 gnome-extensions disable "$uuid"
        info=$(timeout 4 gnome-extensions info "$uuid")
        [[ $info != *"State: ACTIVE"* ]]
    done
' _ "$uuid" "$root" "$target" >"$log" 2>&1; then
    tail -20 "$log" >&2
    exit 1
fi
if grep -Fq 'clutter_input_focus_is_focused (focus)' "$log"; then
    echo 'Unexpected Clutter input focus assertion in session test' >&2
    exit 1
fi
cp "$XDG_RUNTIME_DIR/prism-swipe.png" "$root/dist/workspace-swipe.png"
cp "$XDG_RUNTIME_DIR/prism-covered.png" "$root/dist/workspace-covered.png"
echo 'PASS Clipboard, Clock, reminder input, workspace transitions, gallery activation, repeated clicks, drag, sticky note typing, clear and undo, wheel, smooth scrolling, Page Up and Page Down, audio and player prompts, background Spotify playback with a silent fixture, two GNOME Shell enable/disable cycles'
