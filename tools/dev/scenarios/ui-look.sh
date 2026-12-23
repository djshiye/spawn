# The look of long lists and the lines things sit on, in both layouts, with the stock theme and the seeded one:
# rows keep their documented height when the list overflows (they were squeezed to 32 px, icons and folder previews with
# them), the scroll bar lies beside the rows, and the search box is centred on the power buttons. The Grid menu keeps the
# height it opened with: run it with SPAWN_MONITOR=3200x1800 as well, which it switches to 200 % (text measures differently
# there before its first frame).
K=/org/gnome/shell/extensions/spawn
leave_overview
[ "${SPAWN_MONITOR:-}" = 3200x1800 ] && scale2
num() { python3 -c '
import json, sys
d = json.loads(sys.argv[1])
print(eval(sys.argv[2], {"d": d, "round": round, "min": min, "max": max, "len": len}))' "$1" "$2" 2>/dev/null; }
box() { rect "$1" "${2:-0}"; }
cy() { num "$(box "$@")" 'round(d[1] + d[3] / 2)'; }
apps=(org.gnome.Nautilus org.gnome.Ptyxis org.gnome.Settings org.gnome.Software)
pins=""
for i in 1 2 3 4 5; do for a in "${apps[@]}"; do pins="$pins{'id': '$a$i.desktop'}, "; done; done
dconf write $K/pinned-apps "[{'id': 'f0000000-0000-4000-8000-000000000001', 'name': 'Folder', 'isFolder': 'true'}, ${pins%, }]"
dconf write $K/folders/f0000000-0000-4000-8000-000000000001/name "'Folder'"
dconf write $K/folders/f0000000-0000-4000-8000-000000000001/pinned-apps "[{'id': 'org.gnome.Nautilus.desktop'}, {'id': 'org.gnome.Settings.desktop'}]"

echo "-- The first open of the session, in Grid"
height='round(d[3])'
dconf write $K/layout-style "'Grid'"; sleep 1.2; open_menu 1.5
first="$(num "$(box spawn-menu-popup)" "$height")"
ui_call ShowView all >/dev/null; sleep 1; ui_call ShowView pinned >/dev/null; sleep 1
expect "the Grid menu keeps the height it first opened with" "$(num "$(box spawn-menu-popup)" "$height")" "$first"
close_menu

look() {
    echo "-- $1"
    sleep 1.5
    dconf write $K/layout-style "'Classic'"; sleep 1.2; open_menu 1.5
    expect "$1: a pinned row in an overflowing list is 40 px" "$(num "$(box spawn-row-surface 1)" 'round(d[3])')" 40
    expect "$1: its icon is 28 x 28 px" "$(num "$(ui_call IconSize spawn-pinned-row 1 | unwrap)" '[round(v) for v in d]')" "[28, 28]"
    expect "$1: the folder's preview is 28 x 28 px" "$(num "$(box spawn-folder-plate 0)" '[round(d[2]), round(d[3])]')" "[28, 28]"
    row="$(num "$(box spawn-row-surface 1)" 'round(d[0] + d[2])')"; bar="$(num "$(box vhandle 0)" 'round(d[0])')"
    check "$1: the scroll bar (from x $bar) is beside the rows (to x $row)" "$([ "${bar:-0}" -ge "${row:-9999}" ] && echo 0 || echo 1)"
    expect "$1: the search box is centred on the power buttons" "$(cy spawn-search-box)" "$(cy spawn-power-surface)"
    expect "$1: the search box is 38 px high on this theme" "$(num "$(box spawn-search-box)" 'round(d[3])')" 38
    screenshot "look-classic-$2"
    ui_call ShowView all >/dev/null; sleep 1.2
    expect "$1: an All Apps row has the pitch of a pinned one (40 + 1 px)" "$(num "$(box spawn-list-row 1)" 'round(d[3])')" 41
    close_menu
    dconf write $K/layout-style "'Grid'"; sleep 1.2; open_menu 1.5
    expect "$1, Grid: power buttons and folder shortcuts share a line" "$(cy spawn-power-last)" "$(cy spawn-grid-icon-button)"
    left="$(num "$(box spawn-search-box)" 'round(d[0])')"
    expect "$1, Grid: the footer starts where the search box does" "$(num "$(box spawn-grid-footer)" 'round(d[0])')" "$left"
    screenshot "look-grid-$2"
    close_menu
    dev_call OpenRunner >/dev/null; sleep 1.2; key s 0.2; key e 1.2
    edges='[round(d[0]), round(d[0] + d[2])]'
    expect "$1, runner: the results are as wide as the search box" "$(num "$(box spawn-row-surface)" "$edges")" "$(num "$(box spawn-search-box)" "$edges")"
    screenshot "look-runner-$2"
    dev_call CloseRunner >/dev/null; sleep 0.6
}
T=/org/gnome/shell/extensions/user-theme/name
seeded="$(dconf read $T)"
look "seeded theme" theme
dconf write $T "''"
look "stock theme" stock
dconf reset $K/layout-style
if [ -n "$seeded" ]; then dconf write $T "$seeded"; else dconf reset $T; fi
