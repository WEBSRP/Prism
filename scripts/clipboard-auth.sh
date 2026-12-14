#!/bin/bash
# Optional system authentication policy only. No clipboard history is accessed here.
set -euo pipefail
cd "$(dirname "$0")/../packaging"
policy=local.widgetkit.prism.policy
rule=10-prism-clipboard.rules
base=/usr/share/polkit-1
case "${1:-}" in
    install)
        for file in "actions/$policy" "rules.d/$rule"; do
            if [[ -e $base/$file ]] && ! cmp -s "${file##*/}" "$base/$file"; then
                echo "Another policy exists at $base/$file" >&2
                exit 1
            fi
        done
        install -o root -g root -m 0644 "$policy" "$base/actions/$policy"
        install -o root -g root -m 0644 "$rule" "$base/rules.d/$rule"
        ;;
    remove)
        for file in "rules.d/$rule" "actions/$policy"; do
            if [[ -f $base/$file ]] && cmp -s "${file##*/}" "$base/$file"; then
                unlink "$base/$file"
            fi
        done
        ;;
    *) echo 'Usage: sudo ./scripts/clipboard-auth.sh install|remove' >&2; exit 2 ;;
esac
