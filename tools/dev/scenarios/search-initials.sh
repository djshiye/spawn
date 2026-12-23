# Short queries and usage: "ff" finds Firefox first (doubled initial), "fir" stays Firefox only, and
# the usage tie-break (Shell.AppUsage via AppIndex.usageScore) runs in a sandbox without usage data
# without errors. The usage ordering itself is covered by tests/search-ranking.test.js (mocked usageOf).
# Apps only: a Settings panel of this computer may have "Firmware" among its keywords.
dconf write /org/gnome/shell/extensions/spawn/search-settings-panels false
titles() { # <query> -> the names of the result rows, best first
    ui_call Search "$1" >/dev/null; sleep 1.5
    state_get layout.resultTitles | python3 -c 'import json, sys; print("\n".join(json.load(sys.stdin)))'
}
open_menu 1.5
expect "'ff': Firefox is the first result" "$(titles ff | head -1)" "Firefox"
screenshot search-initials-ff
expect "'fir': only Firefox" "$(titles fir)" "Firefox"
ui_call Search fi >/dev/null; sleep 1.2
n="$(state_get layout.results)"
check "'fi' has a handful of results ($n)" "$([ "$n" -ge 1 ] && [ "$n" -le 12 ] && echo 0 || echo 1)"
