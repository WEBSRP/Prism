# Shared by the user installer and uninstaller.
app_id=local.widgetkit.Prism
data_dir=${XDG_DATA_HOME:-$HOME/.local/share}
desktop="$data_dir/applications/$app_id.desktop"
icon="$data_dir/icons/hicolor/scalable/apps/$app_id.svg"
legacy_link="../gnome-shell/extensions/$uuid/assets/$app_id.desktop"
icon_link="../../../../gnome-shell/extensions/$uuid/assets/$app_id.svg"
marker=X-Prism-Installer=user

owns_link() {
    [[ -L $1 && $(readlink -- "$1") == "$2" ]]
}

owns_desktop() {
    owns_link "$desktop" "$legacy_link" ||
        { [[ -f $desktop && ! -L $desktop ]] && grep -Fxq "$marker" "$desktop"; }
}

refresh_icon_theme() {
    local theme="$data_dir/icons/hicolor"
    if [[ -f "$theme/icon-theme.cache" ]]; then
        gtk4-update-icon-cache -q -f -t "$theme" ||
            echo "Could not refresh the user icon cache at $theme" >&2
    else
        touch -c -- "$theme" || echo "Could not refresh the user icon theme at $theme" >&2
    fi
}

install_launcher() {
    local staged="$stage/gallery.desktop" created_icon=false
    if [[ -e $desktop || -L $desktop ]] && ! owns_desktop; then
        echo "Another desktop entry already exists at $desktop" >&2
        return 1
    fi
    # A file URI avoids shell quoting and safely represents spaces and special
    # characters in the install path. Desktop entries encode literal % as %%.
    /usr/bin/python3 - "$target" "$app_id" "$marker" >"$staged" <<'PY' || return 1
from pathlib import Path
import sys

directory = Path(sys.argv[1]).absolute()
template = directory / 'assets' / (sys.argv[2] + '.desktop')
entrypoint = (directory / 'gallery.js').as_uri().replace('%', '%%')
for line in template.read_text().splitlines():
    print('Exec=gjs -m ' + entrypoint if line.startswith('Exec=') else line)
print(sys.argv[3])
PY
    mkdir -p -- "$(dirname -- "$desktop")" "$(dirname -- "$icon")" || return 1
    if ! owns_link "$icon" "$icon_link"; then
        ln -sT -- "$icon_link" "$icon" || return 1
        created_icon=true
    fi
    if ! mv -T -- "$staged" "$desktop"; then
        if [[ $created_icon == true ]]; then rm -- "$icon"; fi
        return 1
    fi
    refresh_icon_theme
}

remove_launcher() {
    if owns_desktop; then rm -- "$desktop"; fi
    if owns_link "$icon" "$icon_link"; then
        rm -- "$icon"
        refresh_icon_theme
    fi
}
