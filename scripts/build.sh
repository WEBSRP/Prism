#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
uuid=prism@local.widgetkit
case "${1:-}" in
    "") review=false ;;
    --gnome-review) review=true ;;
    *) echo 'Usage: build.sh [--gnome-review]' >&2; exit 2 ;;
esac
mkdir -p dist
stage=$(mktemp -d "$root/dist/.build-XXXXXX")
trap 'rm -rf -- "$stage"' EXIT
ext="$stage/package/usr/share/gnome-shell/extensions/$uuid"
mkdir -p "$ext"
cp -R extension/. "$ext/"
find "$ext" -name __pycache__ -prune -exec rm -rf {} +
# Local quote overrides must never enter distribution archives.
if [[ -f "$ext/assets/quotes.local.json" ]]; then unlink "$ext/assets/quotes.local.json"; fi
cp LICENSE "$ext/COPYING"
if "$review"; then
    python3 - "$ext/metadata.json" <<'META'
import json
import sys
from pathlib import Path
file = Path(sys.argv[1])
metadata = json.loads(file.read_text())
metadata.pop('version', None)
file.write_text(json.dumps(metadata, indent=2) + '\n')
META
    glib-compile-schemas --strict --dry-run "$ext/schemas"
    if [[ -f "$ext/schemas/gschemas.compiled" ]]; then unlink "$ext/schemas/gschemas.compiled"; fi
    archive="$stage/$uuid.gnome-review.zip"
    (cd "$ext" && zip -q -r "$archive" .)
    unzip -tq "$archive"
    mv "$archive" dist/
    echo "GNOME review candidate built in $root/dist"
    exit
fi
mkdir -p "$ext/docs" "$ext/scripts" "$ext/packaging"
cp docs/integrations.md docs/widget-api.md docs/clipboard.md "$ext/docs/"
cp scripts/clipboard-auth.sh "$ext/scripts/"
cp packaging/10-prism-clipboard.rules packaging/local.widgetkit.prism.policy "$ext/packaging/"
glib-compile-schemas --strict "$ext/schemas"
(cd "$ext" && zip -q -r "$stage/$uuid.zip" .)
unzip -tq "$stage/$uuid.zip"
mv "$stage/$uuid.zip" dist/
if command -v dpkg-deb >/dev/null; then
    share="$stage/package/usr/share"
    app_id=local.widgetkit.Prism
    install -Dm644 "$ext/assets/$app_id.desktop" "$share/applications/$app_id.desktop"
    install -Dm644 "$ext/assets/$app_id.svg" "$share/icons/hicolor/scalable/apps/$app_id.svg"
    mkdir -p "$stage/package/DEBIAN" "$stage/package/usr/share/doc/gnome-shell-extension-prism"
    cp README.md LICENSE "$stage/package/usr/share/doc/gnome-shell-extension-prism/"
    cat > "$stage/package/DEBIAN/control" <<'META'
Package: gnome-shell-extension-prism
Version: 0.1.0-19
Architecture: all
Maintainer: Prism contributors <maintainers@localhost>
Depends: gnome-shell (>= 48), gnome-shell (<< 49), gjs, gir1.2-gtk-4.0, gir1.2-adw-1, python3
Recommends: python3-pil, python3-gi, gir1.2-secret-1
Suggests: gir1.2-polkit-1.0, polkitd
Description: Native local-first desktop widgets for GNOME
 An interactive desktop widget engine and GTK preferences gallery.
META
    dpkg-deb --root-owner-group --build "$stage/package" "$stage/prism.deb" >/dev/null
    mv "$stage/prism.deb" dist/gnome-shell-extension-prism_0.1.0-19_all.deb
fi
echo "Packages built in $root/dist"
