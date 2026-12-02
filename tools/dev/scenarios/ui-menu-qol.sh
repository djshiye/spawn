# Menu QoL pass: friendly ghost names, the folder-aware context menu, Add to Folder with Undo, the Undo banner (button,
# Dismiss, no height jump in Grid), the delete-folder wording, power names and large text. Screenshots: qol/*.png.
# env: QOL_SCHEMES (default "d"; "d_l" for dark and light)
K=/org/gnome/shell/extensions/spawn
mkdir -p "$shots/qol"
leave_overview
gsettings set org.gnome.desktop.notifications show-banners false 2>/dev/null
G=b1f0c6a2-5d7e-4c1a-9a43-2d6f1e0a7c11
P="[{'id': 'org.mozilla.firefox.desktop'}, {'id': 'org.gnome.Nautilus.desktop'}, {'id': 'com.spotify.Client.desktop'}, {'id': 'org.gnome.Calculator.desktop'}, {'id': '$G', 'name': 'Games', 'isFolder': 'true'}]"
dconf write $K/power-options "[(0, true), (1, true), (2, true), (3, true), (4, false), (5, false), (6, false), (7, false)]"
reset() { dconf write $K/pinned-apps "$P"; dconf write $K/folders/$G/name "'Games'"; dconf write $K/folders/$G/pinned-apps "[{'id': 'steam.desktop'}, {'id': 'org.gnome.Chess.desktop'}]"; sleep 1.5; }
park() { ui_call Move 1500 850 >/dev/null; sleep 0.4; }
shot() { screenshot "qol/$TAG-$1" >/dev/null; echo "crop $TAG-$1 $(rect spawn-menu-popup 0)"; }
click_text() { local r; r="$(ui_call TextRect "$1" "${2:-0}" | unwrap)"; [ -n "$r" ] && [ "$r" != null ] || { echo "no text $1"; return 1; }; click $(python3 -c 'import json,sys; x,y,w,h=json.loads(sys.argv[1]); print(round(x+w/2), round(y+h/2))' "$r") ${3:-1}; }
has_text() { local r; r="$(ui_call TextRect "$1" 0 | unwrap)"; [ -n "$r" ] && [ "$r" != null ] && echo yes || echo no; }
ctx_items() { ui_call MenuItems spawn-context-menu | unwrap | python3 -c 'import json,sys; print(" | ".join(i["label"] for i in json.load(sys.stdin) if i.get("visible") and i.get("label")))' 2>&1; }
popup_h() { python3 -c 'import json,sys; print(json.loads(sys.argv[1])[3])' "$(rect spawn-menu-popup 0)"; }
scheme() { if [ "$1" = l ]; then gsettings set org.gnome.desktop.interface color-scheme prefer-light; else gsettings set org.gnome.desktop.interface color-scheme prefer-dark; fi; sleep 1.2; }

for s in $(echo ${QOL_SCHEMES:-d} | tr _ " "); do
scheme $s
for lay in Classic Grid; do
    TAG="$s-$lay"
    echo "== $lay ($s)"
    reset
    dconf write $K/layout-style "'$lay'"; sleep 1.5
    open_menu 1.5; park
    # M1: the not-installed app has a friendly name
    expect "the ghost of com.spotify.Client reads Spotify" "$(has_text Spotify)" yes
    expect "the raw id is not shown" "$(has_text com.spotify)" no
    shot pinned

    # M3: Add to Folder goes through the banner with Undo
    click_text Firefox 0 3; sleep 0.8
    click_text "Add to Folder" 0; sleep 0.8
    click_text Games 1; sleep 1.0; park
    expect "Add to Folder shows the banner" "$(has_text 'Moved “Firefox” to “Games”')" yes
    expect "Firefox is in the folder now" "$(folder_ids $G | grep -c firefox)" 1
    shot added-banner
    click_text Undo 0; sleep 1.0; park
    expect "Undo puts Firefox back at the top level" "$(pinned_ids | grep -c firefox)" 1
    expect "...and out of the folder" "$(folder_ids $G | grep -c firefox)" 0

    # M2: an app of a folder, found by search
    reset
    ui_call Search chess >/dev/null; sleep 1.3
    click_text Chess 0 3; sleep 0.8
    items="$(ctx_items)"; echo "chess menu: $items"
    expect "no Unpin for an app that is in a folder" "$(echo "$items" | grep -c 'Unpin')" 0
    expect "Remove from Folder is offered" "$(echo "$items" | grep -c 'Remove from Folder')" 1
    expect "Add to Folder is still there" "$(echo "$items" | grep -c 'Add to Folder')" 1
    shot chess-menu
    click_text "Remove from Folder" 0; sleep 1.0; park
    expect "Chess left the folder, still pinned" "$(pinned_ids | grep -c Chess)" 1
    shot chess-removed
    ui_call Search "" >/dev/null; sleep 0.5
    reset
    # Add to Folder on an app that is not pinned yet says "Added", not "Moved"
    ui_call Search bottles >/dev/null; sleep 1.3
    click_text Bottles 0 3; sleep 0.8
    click_text "Add to Folder" 0; sleep 0.8
    click_text Games 0; sleep 1.0; park
    expect "an unpinned app is added, not moved" "$(has_text 'Added “Bottles” to “Games”')" yes
    expect "Bottles is in the folder" "$(folder_ids $G | grep -ci bottles)" 1
    ui_call Search "" >/dev/null; sleep 0.5
    reset

    # M4/M5/M9: banner after Delete Folder
    close_menu; open_menu 1.2; park
    h0="$(popup_h)"
    c=$(center $([ $lay = Grid ] && echo spawn-folder-tile || echo spawn-folder-row) 0); click $c 3; sleep 0.8
    click_text "Delete Folder" 0; sleep 1.0; park
    h1="$(popup_h)"
    expect "the banner says the apps were kept" "$(has_text 'Deleted “Games”. Its apps are still pinned.')" yes
    expect "the popup keeps its height while the banner shows ($h0 -> $h1)" "$h1" "$h0"
    expect "a Dismiss button is there" "$(ui_call Count spawn-undo-dismiss | tr -dc '0-9')" 1
    shot delete-banner
    # Dismiss from the keyboard: the focus must not stay on the hidden button
    focus_class spawn-undo-dismiss 0; key Return; sleep 0.8; park
    expect "Dismiss closes the banner" "$(has_text 'Deleted “Games”. Its apps are still pinned.')" no
    expect "Dismiss does not undo" "$(pinned_ids | grep -c steam)" 1
    expect "after Dismiss the keyboard is back in the menu (not on a hidden button)" "$(ui_call FocusInfo | unwrap | python3 -c 'import json,sys; f=json.loads(sys.stdin.read()); print("ok" if f and "spawn-undo" not in (f.get("cls") or "") else "lost: %s" % f)')" ok
    reset
    # Ctrl+Z undoes the delete while the banner shows
    c=$(center $([ $lay = Grid ] && echo spawn-folder-tile || echo spawn-folder-row) 0); click $c 3; sleep 0.8
    click_text "Delete Folder" 0; sleep 1.0; park
    key Ctrl+z; sleep 1.0
    expect "Ctrl+Z brings the folder back" "$(folder_ids $G | grep -c steam)" 1
    expect "...and the banner is gone" "$(has_text 'Deleted “Games”. Its apps are still pinned.')" no
    reset
    close_menu

    # M6: power names
    open_menu 1.2; park
    tips=""
    for i in $(seq 0 $(( $(count spawn-power-button) - 1 ))); do
        move_class spawn-power-button $i 1.6; tips="$tips|$(state_get layout.tooltip)"
        [ "$(state_get layout.tooltip)" = "Restart…" ] && shot power-tip
    done
    echo "power tooltips: $tips"
    expect "the power buttons say Log Out…, Restart… and Power Off…" "$(echo "$tips" | grep -c 'Log Out….*Restart….*Power Off…')" 1
    park
    close_menu
done
done

# M10: large text, rows are not cut
echo "== large text"
TAG=x2
scheme d
reset
dconf write $K/layout-style "'Classic'"; sleep 1.5
gsettings set org.gnome.desktop.interface text-scaling-factor 2.0; sleep 2
open_menu 1.5; park
shot pinned
r0="$(rect spawn-pinned-row 0)"
rh="$(python3 -c 'import json,sys; print(json.loads(sys.argv[1])[3])' "$r0")"
th="$(ui_call TextRect Firefox 0 | unwrap | python3 -c 'import json,sys; print(json.loads(sys.stdin.read())[3])')"
check "a pinned row ($rh px) is at least as tall as its label ($th px)" "$([ "$rh" -ge "$th" ] && echo 0 || echo 1)"
tr="$(ui_call TextRect Documents 0 | unwrap)"
expect "the place name Documents is not ellipsised" "$([ -n "$tr" ] && [ "$tr" != null ] && echo yes || echo no)" yes
close_menu
dconf write $K/layout-style "'Grid'"; sleep 1.5
open_menu 1.5; park
ui_call ShowView all >/dev/null; sleep 1.5
shot grid-all
expect "tile names are whole words (Bottles)" "$(has_text Bottles)" yes
expect "no hyphenated word breaks (Bottl-)" "$(has_text 'Bottl-')" no
close_menu
gsettings set org.gnome.desktop.interface text-scaling-factor 1.0
dconf write $K/layout-style "'Classic'"
