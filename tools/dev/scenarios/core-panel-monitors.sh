# uses: two-monitors
# Two monitors with a panel of Dash to Panel on each (needs --with-dtp). The menu opens from the button of the panel it
# was asked for on, moves to the other one's, and goes away with its monitor. ONE click on the second monitor's clock or
# Activities while the menu is open closes the menu and does what the click does without it: the Overview opens on
# that monitor. Screenshots: monitors-menu.png, monitors-overview.png, monitors-calendar.png
K=/org/gnome/shell/extensions/spawn
hk() { dev_call HotkeyStatus | sed -E "s/^\('(.*)',\)$/\1/" | json_get "$1"; }
menu_monitor() { # 0 or 1: the monitor the open menu is on (the first is 1600 px wide)
    local c
    c="$(center spawn-popup)" || { echo none; return; }
    [ "${c%% *}" -lt 1600 ] && echo 0 || echo 1
}

dconf write $K/multi-monitor true
sleep 3
leave_overview
close_menu
expect "a Spawn button on each monitor" "$(count spawn-button)" 2

echo "-- the menu follows the button"
click_class spawn-button 1
expect "a click on the second monitor's button opens the menu there" "$(menu_monitor)" 1
screenshot monitors-menu
click_class spawn-button 0
expect "one click on the first monitor's button moves it" "$(menu_monitor)" 0
click_class spawn-button 0
expect "the same button closes it" "$(hk popupOpen)" false
move_class spawn-button 1
key Super_L 1.2
expect "Super opens it on the monitor under the pointer" "$(menu_monitor)" 1
close_menu

echo "-- one click on the second monitor's panel"
# Dash to Panel shows no Activities button unless it is told to. (It also gives that monitor a hot corner, so the
# pointer stays there from here on.)
elements="$(python3 -c '
import json
def e(name, position): return {"element": name, "visible": True, "position": position}
left = [e(n, "stackedTL") for n in ("showAppsButton", "activitiesButton", "leftBox", "taskbar")]
right = [e(n, "stackedBR") for n in ("centerBox", "rightBox", "dateMenu", "systemMenu", "desktopButton")]
print(json.dumps({"0": left + right, "1": left + right}))')"
dconf write /org/gnome/shell/extensions/dash-to-panel/panel-element-positions "'$elements'"
sleep 2
click_class spawn-button 1
expect "the menu is open on the second monitor" "$(menu_monitor)" 1
click_class workspace-dot $(($(count workspace-dot) / 2)) # each panel's Activities shows a dot for each workspace
expect "Activities: one click closed the menu" "$(hk popupOpen)" false
sleep 0.6
expect "... and showed the Overview" "$(hk overviewVisible)" true
expect "... on that monitor" "$(hk overviewMonitor)" 1
screenshot monitors-overview
leave_overview
sleep 0.6
click_class spawn-button 1
expect "the menu is open there again" "$(menu_monitor)" 1
click_class clock-display 1
expect "the clock: one click closed the menu" "$(hk popupOpen)" false
expect "... and opened the calendar on that monitor" "$(hk shellMenuMonitor)" 1
screenshot monitors-calendar
key Escape 0.8

echo "-- the monitor goes away while the menu is open on it"
click_class spawn-button 1
expect "the menu is open on the second monitor" "$(menu_monitor)" 1
gdctl set --logical-monitor --primary --monitor Meta-0 >/dev/null
sleep 3
expect "the menu closed" "$(hk popupOpen)" false
expect "one button is left" "$(count spawn-button)" 1
key Super_L 1.2
expect "Super opens the menu on the first monitor" "$(menu_monitor)" 0
close_menu
