# A folder of twelve apps in a middle row of the Grid layout, in each of the six columns: its card has no room above or
# below the tile. It shows every app beside the tile in the first and the last column, whatever column it opened from
# before; from the four between it is shorter and scrolls. It never covers its tile and stays inside the menu, and it is as
# high the first time it opens as later (no empty second line under its last row's names).
# ui-folder-tall-rtl.sh runs the same right to left. Screenshots: folder-tall-*.png.
K=/org/gnome/shell/extensions/spawn
F=f0000000-0000-4000-8000-000000000001
leave_overview
command() { echo "{'id': 'echo $1', 'name': '$2', 'icon': 'utilities-terminal'}"; }
commands() { for i in $(seq "$1"); do command "$2$i" "$2 $i"; echo ", "; done; }
dconf write $K/folders/$F/name "'Folder'"
# apps that are not installed: their tiles carry a class of their own to find the twelfth by, on every machine
dconf write $K/folders/$F/pinned-apps "[$(for i in $(seq 11); do echo "{'id': 'org.example.AnotherApp$i.desktop'}, "; done) {'id': 'org.example.AnotherApp12.desktop'}]"
dconf write $K/layout-style "'Grid'"
folder="{'id': '$F', 'name': 'Folder', 'isFolder': 'true'}"

# "<whole> <clear> <inside>" of the open card: the twelfth app lies on it, it does not cover the tile, it is in the menu
card() {
    python3 -c '
import json, sys
card, tile, last, menu = (json.loads(a) for a in sys.argv[1:])
end = lambda r, i: r[i] + r[i + 2]
apart = lambda i: end(card, i) <= tile[i] or card[i] >= end(tile, i)
print(*("yes" if ok else "no" for ok in (
    end(last, 1) <= end(card, 1),
    apart(0) or apart(1),
    all(card[i] >= menu[i] and end(card, i) <= end(menu, i) for i in (0, 1)))))' \
        "$(rect spawn-folder-popup)" "$(rect spawn-folder-tile)" "$(rect spawn-tile-missing 11)" "$(rect spawn-folder-scrim)"
}

height() { rect spawn-folder-popup | python3 -c 'import json, sys; print(round(json.load(sys.stdin)[3]))'; }

for column in 1 2 3 4 5 6; do
    dconf write $K/pinned-apps "[$(commands $((5 + column)) A) $folder, $(commands $((16 - column)) B) $(command z Z)]"; sleep 1.2
    open_menu 1.2
    ui_call OpenFolder 0 >/dev/null; sleep 1
    read -r whole clear inside <<<"$(card)"
    case $column in 1 | 6) expect "column $column: the card shows the whole folder" "$whole" yes ;; esac
    case $column in 1) first="$(height)" ;; 6) expect "the card is as high as when it first opened" "$(height)" "$first" ;; esac
    expect "column $column: the card does not cover its folder" "$clear" yes
    expect "column $column: the card is inside the menu" "$inside" yes
    screenshot "folder-tall-$column"
    key Escape 0.5
    close_menu
done
dconf reset $K/layout-style
