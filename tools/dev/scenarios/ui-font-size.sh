# Spawn's own font size (Settings > Appearance > Menu shape), with the seeded theme and GNOME's own: at 14 and 18 pt the Grid
# layout, the folder card and the runner have the same room for names as with GNOME's large text, also when the size changes
# while the menu is open. It counts only while the menu has colours of its own, and a size of 11 pt changes nothing. At
# 110 % and 120 % text, where the tiles have not grown yet, a wide font (DejaVu Sans) cuts no name that is whole at 100 %.
# Screenshots: font-size-*.png.
K=/org/gnome/shell/extensions/spawn
T=/org/gnome/shell/extensions/user-theme/name
G=org.gnome.desktop.interface
FOLDER=f0000000-0000-4000-8000-000000000001
leave_overview
cut() { ui_call Truncated "$1" 0 | unwrap; }
size_of() { rect "$1" | python3 -c 'import json, sys; print(*map(round, json.load(sys.stdin)[2:]))'; }
apps="{'id': 'steam.desktop'}, {'id': 'com.heroicgameslauncher.hgl.desktop'}, {'id': 'code.desktop'}, {'id': 'org.gnome.TextEditor.desktop'}, {'id': 'org.libreoffice.Writer.desktop'}, {'id': 'org.gnome.Characters.desktop'}, {'id': 'org.gnome.SystemMonitor.desktop'}, {'id': 'com.mattjakeman.ExtensionManager.desktop'}"
dconf write $K/folders/$FOLDER/name "'Games'"
dconf write $K/folders/$FOLDER/pinned-apps "[$apps]"
dconf write $K/layout-style "'Grid'"

sizes() { # theme, name of the pictures
    local plain points
    dconf write $K/pinned-apps "[{'id': '$FOLDER', 'name': 'Games', 'isFolder': 'true'}, $apps]"
    dconf write $K/override-menu-theme false; dconf write $K/menu-font-size 18; sleep 1.5
    open_menu 1.2; plain="$(size_of spawn-tile)"; close_menu
    dconf write $K/override-menu-theme true; dconf write $K/menu-font-size 11; sleep 1.5
    open_menu 1.2
    expect "$1: 11 pt, and a size that is not in use, leave the tiles as they are" "$(size_of spawn-tile)" "$plain"
    close_menu
    for points in 14 18; do
        dconf write $K/menu-font-size $points; sleep 1.5; open_menu 1.2
        expect "$1, $points pt: Grid shows every name whole" "$(cut spawn-popup)" "[]"
        screenshot "font-size-$2-$points-grid"
        ui_call OpenFolder 0 >/dev/null; sleep 1.2
        expect "$1, $points pt: so does the folder card" "$(cut spawn-folder-popup)" "[]"
        screenshot "font-size-$2-$points-card"
        key Escape 0.5; close_menu
    done
    dconf write $K/menu-font-size 11; sleep 1.5; open_menu 1.2
    dconf write $K/menu-font-size 18; sleep 2
    expect "$1, 11 to 18 pt with the menu open: every name whole" "$(cut spawn-popup)" "[]"
    dconf write $K/override-menu-theme false; sleep 2
    expect "$1, back to the theme's size with the menu open: the tiles too" "$(size_of spawn-tile)" "$plain"
    close_menu
    dconf reset $K/menu-font-size; dconf reset $K/override-menu-theme
}

wide_font() { # theme
    local percent pins="" i=0 name whole
    for name in "GNU Image Manipulation" "Heroic Games Launcher" "Characters" "Visual Studio Code" "Disk Usage Analyser"; do
        i=$((i + 1)); pins="$pins, {'id': 'echo $i', 'name': '$name', 'icon': 'utilities-terminal'}"
    done
    dconf write $K/pinned-apps "[${pins#, }]"
    gsettings set $G font-name "DejaVu Sans 11"
    for percent in 1.0 1.1 1.2 1.0; do
        gsettings set $G text-scaling-factor $percent; sleep 1.5; open_menu 1.5
        expect "$1, DejaVu Sans at $percent: every name whole" "$(cut spawn-popup)" "[]"
        close_menu
    done
    gsettings reset $G text-scaling-factor; gsettings reset $G font-name; sleep 1
}

seeded="$(dconf read $T)"
sizes "seeded theme" theme
wide_font "seeded theme"
dconf write $T "''"; sleep 1.5
sizes "GNOME's theme" stock
wide_font "GNOME's theme"
if [ -n "$seeded" ]; then dconf write $T "$seeded"; else dconf reset $T; fi
dconf reset $K/layout-style
