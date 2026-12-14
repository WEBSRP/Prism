#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export PYTHONDONTWRITEBYTECODE=1
glib-compile-schemas --strict --targetdir="$tmp" extension/schemas
GSETTINGS_BACKEND=memory GSETTINGS_SCHEMA_DIR="$tmp" TZ=America/New_York gjs -m tests/model.js
for phase in write read; do
    XDG_CONFIG_HOME="$tmp" GSETTINGS_BACKEND=keyfile GSETTINGS_SCHEMA_DIR="$tmp" gjs -m tests/persistence.js "$phase"
done
/usr/bin/python3 -m unittest discover -s tests -v
while IFS= read -r file; do node --input-type=module --check < "$file"; done < <(find extension -name '*.js' -type f)
for file in scripts/*.sh; do bash -n "$file"; done
bash "$root/tests/launcher.sh"
"$root/scripts/test-native.sh"
