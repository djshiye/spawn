# Settings that hold something odd, or change while the menu is in use:
#   a power button stored twice shows once; All Apps opened while a search is typed shows the apps, not the results;
#   the number pad's arrows move like the others; a pinned app with a name of its own keeps its icon; a folder's icon
#   holds its small icons at any size; a panel button that was moved leaves nothing behind that later changes still touch.
# Screenshots: ui-odd-settings-pinned.png (the renamed app beside the original)
K=/org/gnome/shell/extensions/spawn
focused() { ui_call FocusInfo | unwrap | json_get name; }
# installed first: the shell takes a few seconds to notice a new app
app="$XDG_DATA_HOME/applications/spawn-odd-pictures.desktop"
printf '[Desktop Entry]\nType=Application\nName=Odd Pictures\nExec=/usr/bin/true\nIcon=folder-pictures\n' >"$app"
leave_overview

echo "-- a power button stored twice, and one that does not exist"
dconf write $K/power-options "[(0, true), (3, true), (3, true), (99, true), (1, true)]"
sleep 1
open_menu 1
expect "each button shows once" "$(count spawn-power-button)" 3
close_menu
dconf reset $K/power-options

echo "-- All Apps opened from a shortcut while a search is typed"
dconf write $K/application-shortcuts "[{'id': 'Spawn_ShowAllApplications', 'name': 'Every app'}]"
sleep 1
open_menu 1
ui_call Search calc >/dev/null; sleep 1.2
expect_state "the results show" layout.view results
r="$(ui_call TextRect 'Every app' 0 | unwrap)"
# shellcheck disable=SC2046
click $(python3 -c 'import json,sys; x,y,w,h=json.loads(sys.argv[1]); print(round(x+w/2), round(y+h/2))' "$r")
expect_state "the shortcut shows the apps" layout.view categories
expect_state "... and the search entry is empty" layout.search ""
close_menu
dconf write $K/application-shortcuts "@aa{ss} []"

echo "-- the number pad's arrows"
sleep 1
for lay in Classic Grid; do
    dconf write $K/layout-style "'$lay'"; sleep 1.2
    open_menu 1
    key Down; first="$(focused)"
    key Right; key Down; there="$(focused)"
    close_menu; open_menu 1
    key KP_Down
    expect "$lay: Down on the number pad enters the list" "$(focused)" "$first"
    key KP_Right; key KP_Down
    expect "$lay: ... Right and Down go on from there" "$(focused)" "$there"
    close_menu
done
dconf reset $K/layout-style

echo "-- a pinned app with a name of its own"
dconf write $K/pinned-apps "[{'id': 'spawn-odd-pictures.desktop'}, {'id': 'spawn-odd-pictures.desktop', 'name': 'My pictures'}]"
sleep 1
open_menu 1.2
dump_ui "$dev/ux/odd-settings.json"
expect "both entries show the app's icon" "$(python3 - "$dev/ux/odd-settings.json" <<'PY'
import json, sys
icons, row = [], False
for item in json.load(open(sys.argv[1]))["items"]:
    if "spawn-pinned-row" in item.get("cls", "").split():
        row = True
    elif row and "icon" in item:
        icons.append(item["icon"])
        row = False
print(" ".join(icons))
PY
)" "folder-pictures folder-pictures"
screenshot ui-odd-settings-pinned
close_menu
rm -f "$app"

echo "-- small icons"
reset_seed # has folders
sleep 1
sticks_out() { # how far the small icons of the first folder reach out of its icon, in px
    python3 - "$(rect spawn-folder-plate 0)" "$(rect spawn-folder-mini 0)" "$(rect spawn-folder-mini 1)" "$(rect spawn-folder-mini 2)" "$(rect spawn-folder-mini 3)" <<'PY'
import json, sys
(x, y, w, h), *minis = map(json.loads, sys.argv[1:])
print(round(max(0, *(max(x - a, y - b, a + c - x - w, b + d - y - h) for a, b, c, d in minis))))
PY
}
for size in 12 16; do
    dconf write $K/icon-size-apps "$size"; sleep 0.5
    open_menu 1
    expect "a folder's icon of $size px holds its small icons" "$(sticks_out)" 0
    close_menu
done
dconf reset $K/icon-size-apps
set_display Grid
dconf write $K/icon-size-grid "{'size': 16}"; sleep 0.5
open_menu 1
expect "... and as a tile" "$(sticks_out)" 0
close_menu
dconf reset $K/icon-size-grid
set_display List

echo "-- the panel button moved, then the menu changed"
open_menu 1
close_menu
mark="$(wc -l <"$log")"
dconf write $K/position-in-panel "'Right'"; sleep 1
dconf write $K/menu-height 500; sleep 1
expect "nothing touches the old button" "$(tail -n +"$((mark + 1))" "$log" | grep -c 'already disposed')" 0
open_menu 1
expect_state "the menu opens from the new one" open true
close_menu
dconf reset $K/position-in-panel; dconf reset $K/menu-height
reset_seed
