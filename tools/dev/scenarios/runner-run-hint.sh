# Runner with "Run commands" off: a typed real command finds nothing, so the "No results" line tells how to turn it
# on; a query that is not a command gets no such hint; with the option on, the Run row is offered instead.
K=/org/gnome/shell/extensions/spawn
toggle_runner() { gdbus call --session --dest "$dest" --object-path "$path" --method io.github.djshiye.Spawn.ToggleRunner >/dev/null 2>&1; sleep "${1:-1}"; }
type_text() { local c; for c in $(echo "$1" | sed 's/./& /g'); do key "$c" 0.12; done; sleep "${2:-1.5}"; }
mkdir -p "$shots/runner"
leave_overview
close_menu
dconf write $K/runner-run-commands false
sleep 1
toggle_runner 1.2
type_text "uname"
screenshot "runner/hint-off-command" >/dev/null
key Escape 0.6
toggle_runner 1.0
type_text "zzqxplm"
screenshot "runner/hint-off-nonsense" >/dev/null
key Escape 0.6
dconf write $K/runner-run-commands true
sleep 1
toggle_runner 1.2
type_text "uname"
screenshot "runner/hint-on" >/dev/null
key Escape 0.6
