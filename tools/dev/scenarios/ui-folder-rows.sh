# The rows of the folder card, opened from the pinned list and from the Grid layout: a row whose names all fit on one line
# is one line high, so four apps with short names have no gap between their two rows, and none below them. A row with a
# longer name keeps both lines, for all its tiles. Screenshots: folder-rows-*.png.
K=/org/gnome/shell/extensions/spawn
F=f0000000-0000-4000-8000-000000000001
leave_overview
dconf write $K/folders/$F/name "'Folder'"
dconf write $K/pinned-apps "[{'id': '$F', 'name': 'Folder', 'isFolder': 'true'}, {'id': 'steam.desktop'}]"
# heights of the card's tiles, as many as there are lines in the names of their row: "1 1 2 2" (n = nth tile, from `first`)
lines() { # number of tiles, first tile of the card
    local n heights=""
    for n in $(seq "$2" $(($2 + $1 - 1))); do heights="$heights $(rect spawn-tile "$n")"; done
    python3 -c '
import json, re, sys
heights = [json.loads(r)[3] for r in re.findall(r"\[.*?\]", sys.argv[1])]
low = min(heights)
print(*(1 if h <= low + 1 else 2 for h in heights), round(low))' "$heights"
}
apps() { # desktop ids...
    local list="" id
    for id in "$@"; do list="$list, {'id': '$id.desktop'}"; done
    dconf write $K/folders/$F/pinned-apps "[${list#, }]"
}
short=(steam org.gnome.Nautilus org.gnome.Calculator org.gnome.Settings)
for layout in Classic Grid; do
    dconf write $K/layout-style "'$layout'"
    # in the Grid layout the two pinned tiles come first
    first=0; [ $layout = Grid ] && first=2
    apps "${short[@]}"; sleep 1.2; open_menu 1.2
    ui_call OpenFolder 0 >/dev/null; sleep 1
    screenshot folder-rows-$layout-short
    read -r a b c d low <<<"$(lines 4 $first)"
    expect "$layout, four short names: every row is one line high" "$a $b $c $d" "1 1 1 1"
    check "$layout: a tile is $low px high, without a second line" "$([ "$low" -lt 95 ] && echo 0 || echo 1)"
    key Escape 0.5; close_menu
    apps com.heroicgameslauncher.hgl "${short[@]:1}"; sleep 1.2; open_menu 1.2
    ui_call OpenFolder 0 >/dev/null; sleep 1
    screenshot folder-rows-$layout-long
    read -r a b c d low <<<"$(lines 4 $first)"
    expect "$layout, a long name in the first row: both its tiles have two lines, the second row one" "$a $b $c $d" "2 2 1 1"
    key Escape 0.5; close_menu
done
dconf reset $K/layout-style
