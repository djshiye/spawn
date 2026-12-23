# Large text (125 % to 200 %), with the seeded theme and GNOME's own (whose tiles have less room and whose font is wider):
# in Classic's All Apps no category name is cut off, and the apps beside the categories keep the width they have at 100 %;
# in the Grid layout everyday app names of two and three words are shown whole on their two lines. They still are when the
# text size changes while Spawn runs, at the next opening and with the menu open, and when a folder is renamed. The folder
# card cuts no name that the menu behind it shows whole.
# Screenshots: large-text-*.png.
K=/org/gnome/shell/extensions/spawn
T=/org/gnome/shell/extensions/user-theme/name
FOLDER=f0000000-0000-4000-8000-000000000001
leave_overview
width() { rect "$1" | python3 -c 'import json, sys; print(round(json.load(sys.stdin)[2]))'; }
cut() { ui_call Truncated "$1" 0 | unwrap; }
scale() { gsettings set org.gnome.desktop.interface text-scaling-factor "$(python3 -c 'import sys; print(int(sys.argv[1]) / 100)' "$1")"; sleep 1.5; }
pin() { # folder name, app names...
    local pins="{'id': '$FOLDER', 'name': '$1', 'isFolder': 'true'}" i=0 name
    dconf write $K/folders/$FOLDER/name "'$1'"
    shift
    for name in "$@"; do
        i=$((i + 1))
        pins="$pins, {'id': 'echo $i', 'name': '$name', 'icon': 'utilities-terminal'}"
    done
    dconf write $K/pinned-apps "[$pins]"
}
apps=("Visual Studio Code" "Characters" "LibreOffice Writer" "Disk Usage Analyser" "Document Viewer" "Extension Manager"
    "Passwords and Keys" "Telegram Desktop" "Thunderbird Mail" "System Monitor" "Google Chrome")
# (three long words: whole up to 125 %, and set at full size there)
long=("Heroic Games Launcher" "Virtual Machine Manager")
dconf write $K/folders/$FOLDER/pinned-apps "[{'id': 'org.gnome.Nautilus.desktop'}, {'id': 'org.gnome.Settings.desktop'}]"

classic() { # theme
    pin Games "${apps[@]}"
    dconf write $K/layout-style "'Classic'"; sleep 1.2; open_menu 1.2
    ui_call ShowView categories >/dev/null; sleep 1.2
    # the widest the categories get at 100 % is 184 px
    local room=$(($(width spawn-category-list) - 184)) percent beside
    close_menu
    for percent in 125 150 175 200; do
        scale $percent; open_menu 1.2
        ui_call ShowView categories >/dev/null; sleep 1.2
        expect "$1, $percent %: no category name is cut off" "$(cut spawn-category-column)" "[]"
        beside="$(width spawn-category-apps)"
        check "$1, $percent %: the apps have $beside px, at least the $room px of a menu at 100 %" "$([ "${beside:-0}" -ge "$room" ] && echo 0 || echo 1)"
        screenshot "large-text-$2-$percent-classic"
        close_menu
    done
    scale 100
}

grid() { # theme
    local percent name
    pin Games "${apps[@]}" "${long[@]}"
    dconf write $K/layout-style "'Grid'"; sleep 1.2
    for percent in 100 125; do
        scale $percent; open_menu 1.2
        expect "$1, $percent %: Grid shows every name whole" "$(cut spawn-popup)" "[]"
        close_menu
    done
    pin Games "${apps[@]}"
    # (up, down and up again: the tiles are the same ones, only the text size changes)
    for percent in 150 175 200 125 175; do
        scale $percent; open_menu 1.2
        expect "$1, on to $percent %: Grid shows every name whole" "$(cut spawn-popup)" "[]"
        screenshot "large-text-$2-$percent-grid"
        close_menu; open_menu 1.2
        expect "$1, $percent %, opened again: so it does" "$(cut spawn-popup)" "[]"
        close_menu
    done
    scale 100; open_menu 1.2; scale 175
    expect "$1, 100 % to 175 % with the menu open: every name whole" "$(cut spawn-popup)" "[]"
    close_menu
    scale 150
    for name in "Photo Editing Tools" "Mail and Calendar" "Characters" "Musicproductions" "Visual Studio Code" "Games"; do
        pin "$name" "${apps[@]}"; sleep 1; open_menu 1.2
        expect "$1, 150 %, a folder renamed to $name: every name whole" "$(cut spawn-popup)" "[]"
        close_menu
    done
    scale 100
}

card() { # theme: the folder card, with the same apps in the folder and beside it
    local percent all i=0 name entries="" layout
    all=("${apps[@]:0:9}" "${long[0]}")
    for name in "${all[@]}"; do
        i=$((i + 1))
        printf '[Desktop Entry]\nType=Application\nName=%s\nExec=true\nIcon=utilities-terminal\n' "$name" \
            >"$XDG_DATA_HOME/applications/org.example.LargeText$i.desktop"
        entries="$entries, {'id': 'org.example.LargeText$i.desktop'}"
    done
    dconf write $K/folders/$FOLDER/pinned-apps "[${entries#, }]"
    pin Games "${all[@]}"
    sleep 6   # (the shell notices new apps a few seconds later)
    for layout in Grid Classic; do
        dconf write $K/layout-style "'$layout'"
        for percent in 100 125 150 175 200; do
            scale $percent; open_menu 1.2
            local outside; outside="$(cut spawn-popup)"
            ui_call OpenFolder 0 >/dev/null; sleep 1.2
            local inside; inside="$(cut spawn-folder-popup)"
            expect "$1, $layout, $percent %: the folder card cuts no name that is whole in the menu (menu $outside, card $inside)" \
                "$(python3 -c 'import json, sys; print([n for n in json.loads(sys.argv[2]) if n not in json.loads(sys.argv[1])])' "$outside" "$inside")" "[]"
            expect "$1, $layout, $percent %: they are installed apps, with their names" "$(count spawn-tile-missing)" 0
            screenshot "large-text-$2-$percent-card-$layout"
            key Escape 0.5; close_menu
        done
    done
    scale 100
    dconf write $K/folders/$FOLDER/pinned-apps "[{'id': 'org.gnome.Nautilus.desktop'}, {'id': 'org.gnome.Settings.desktop'}]"
    rm -f "$XDG_DATA_HOME"/applications/org.example.LargeText*.desktop
}

seeded="$(dconf read $T)"
classic "seeded theme" theme
grid "seeded theme" theme
card "seeded theme" theme
dconf write $T "''"; sleep 1.5
classic "GNOME's theme" stock
grid "GNOME's theme" stock
card "GNOME's theme" stock
if [ -n "$seeded" ]; then dconf write $T "$seeded"; else dconf reset $T; fi
dconf reset $K/layout-style
