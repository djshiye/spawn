# Large text (125 % to 200 %): in Classic's All Apps no category name is cut off, and the apps beside the categories keep the
# width they have at 100 %. In the Grid layout a name of three words is shown whole on its two lines.
# Screenshots: large-text-*.png.
K=/org/gnome/shell/extensions/spawn
leave_overview
width() { rect "$1" | python3 -c 'import json, sys; print(round(json.load(sys.stdin)[2]))'; }
cut() { ui_call Truncated "$1" 0 | unwrap; }
scale() { gsettings set org.gnome.desktop.interface text-scaling-factor "$1"; sleep 1.5; }
dconf write $K/pinned-apps "[{'id': 'echo 1', 'name': 'Visual Studio Code', 'icon': 'utilities-terminal'}, {'id': 'echo 2', 'name': 'Characters', 'icon': 'utilities-terminal'}]"
# the widest the categories get at 100 % is 184 px
dconf write $K/layout-style "'Classic'"; sleep 1.2; open_menu 1.2
ui_call ShowView categories >/dev/null; sleep 1.2
room=$(($(width spawn-category-list) - 184))
close_menu
for percent in 125 150 175 200; do
    scale "$(python3 -c 'import sys; print(int(sys.argv[1]) / 100)' $percent)"
    dconf write $K/layout-style "'Classic'"; sleep 1.2; open_menu 1.2
    ui_call ShowView categories >/dev/null; sleep 1.2
    expect "$percent %: no category name is cut off" "$(cut spawn-category-column)" "[]"
    apps="$(width spawn-category-apps)"
    check "$percent %: the apps have $apps px, at least the $room px of a menu at 100 %" "$([ "${apps:-0}" -ge "$room" ] && echo 0 || echo 1)"
    screenshot "large-text-$percent-classic"
    close_menu
    dconf write $K/layout-style "'Grid'"; sleep 1.2; open_menu 1.2
    expect "$percent %: Grid shows every pinned name whole" "$(cut spawn-popup)" "[]"
    screenshot "large-text-$percent-grid"
    close_menu
done
scale 1.0
dconf reset $K/layout-style
