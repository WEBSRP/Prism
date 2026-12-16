#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
uuid=prism@local.widgetkit
source "$root/scripts/launcher.sh"
case "${1:-}" in ""|--dev) ;; *) echo 'Usage: install.sh [--dev]' >&2; exit 2;; esac
for tool in gnome-shell gnome-extensions glib-compile-schemas gjs python3 flock; do command -v "$tool" >/dev/null || { echo "$tool is required" >&2; exit 1; }; done
[[ $(gnome-shell --version) =~ ^GNOME\ Shell\ 48([.]|$) ]] || { echo 'Prism requires GNOME Shell 48' >&2; exit 1; }
gjs -c "imports.gi.versions.Gtk = '4.0'; imports.gi.versions.Adw = '1'; void imports.gi.Gtk; void imports.gi.Adw;" || {
    echo 'The Prism gallery requires GTK 4 and Libadwaita (gir1.2-gtk-4.0 and gir1.2-adw-1).' >&2
    exit 1
}
[[ ${XDG_SESSION_TYPE:-} == wayland ]] || echo 'Wayland is the supported session type' >&2
/usr/bin/python3 -c 'import PIL' 2>/dev/null || echo 'Team logos and artwork thumbnails require optional python3-pil' >&2
/usr/bin/python3 -c 'import gi; gi.require_version("Secret", "1")' 2>/dev/null ||
    echo 'Optional score keys require python3-gi, gir1.2-secret-1 and a desktop keyring.'
umask 077
base="$data_dir/gnome-shell/extensions"
backups="${XDG_STATE_HOME:-$HOME/.local/state}/prism/backups"
mkdir -p "$base" "$backups"
exec 9>"$backups/install.lock"
flock -x 9
target="$base/$uuid"
stage=$(mktemp -d "$base/.prism-install-XXXXXX")
trap 'rm -rf -- "$stage"' EXIT
if [[ ${1:-} == --dev ]]; then
    glib-compile-schemas --strict "$root/extension/schemas"
    ln -s "$root/extension" "$stage/new"
else
    cp -R "$root/extension" "$stage/new"
    find "$stage/new" -name __pycache__ -prune -exec rm -rf {} +
    glib-compile-schemas --strict "$stage/new/schemas"
    cp "$root/LICENSE" "$stage/new/COPYING"
    mkdir -p "$stage/new/docs" "$stage/new/scripts" "$stage/new/packaging"
    cp "$root/docs/integrations.md" "$root/docs/widget-api.md" "$root/docs/clipboard.md" "$stage/new/docs/"
    cp "$root/scripts/clipboard-auth.sh" "$stage/new/scripts/"
    cp "$root/packaging/10-prism-clipboard.rules" "$root/packaging/local.widgetkit.prism.policy" "$stage/new/packaging/"
fi
backup=$(mktemp -d "$backups/update-XXXXXX")
if command -v dconf >/dev/null; then dconf dump /org/gnome/shell/extensions/prism/ > "$backup/settings.ini"; fi
if [[ -e $target || -L $target ]]; then
    /usr/bin/python3 -c 'import json,sys;sys.exit(json.load(open(sys.argv[1])).get("uuid") != sys.argv[2])' "$target/metadata.json" "$uuid" || { echo 'Existing path does not contain Prism' >&2; exit 1; }
    cp -a "$target" "$backup/extension"
    mv -T "$target" "$stage/old"
fi
if ! mv -T "$stage/new" "$target"; then
    if [[ -e "$stage/old" || -L "$stage/old" ]]; then mv -T "$stage/old" "$target"; fi
    exit 1
fi
if ! install_launcher; then
    mv -T "$target" "$stage/new"
    if [[ -e "$stage/old" || -L "$stage/old" ]]; then mv -T "$stage/old" "$target"; fi
    echo 'Could not register the Prism launcher. Restored previous installation state.' >&2
    exit 1
fi
echo "Installed $target"
echo "Backup: $backup"
echo 'Open Prism from Applications now to add or customize widgets.'
if gdbus call --session --timeout 2 --dest org.gnome.Shell --object-path /org/gnome/Shell \
        --method org.gnome.Shell.Extensions.GetExtensionInfo "$uuid" 2>/dev/null | grep -Fq "'$uuid'"; then
    echo 'GNOME recognizes Prism. If updating, sign out and back in when convenient to load the new desktop code.'
else
    echo 'GNOME has not reported Prism in this session. Save your work and sign out and back in when convenient, then open Prism and select Enable Prism.'
fi
