# Your own commands among the shortcuts and the pinned apps: a program named by its path runs, with or without
# arguments (a web address too) and also from ~; a file that is no program opens in its app; a command that cannot
# start, a folder on a drive that is not plugged in or a link that nothing opens says so in a notification, and the
# system log does not get the command line or the link (nor a command typed in the runner). In the folder list nothing
# is run, whatever is at the path. A power shortcut that does not work says so as well.
# Screenshots: ui-commands.png (the shortcuts), ui-commands-failed.png (the notification)
K=/org/gnome/shell/extensions/spawn
own="$(mktemp -d "$HOME/spawn-commands-XXXXXX")"; ran="$own/ran" # in the home folder, for the ~ checks
mkdir "$own/a folder"
printf '#!/bin/sh\necho "run:$*" >>"%s"\n' "$ran" >"$own/tool.sh"; chmod +x "$own/tool.sh"
echo "just text" >"$own/notes.txt"; chmod +x "$own/notes.txt"   # like every file on a FAT or NTFS drive
cp "$own/tool.sh" "$own/a folder/tool.sh"
hk() { dev_call HotkeyStatus | sed -E "s/^\('(.*)',\)$/\1/" | json_get "$1"; }
notices() { # <text>: notifications whose text starts with it
    hk notifications | python3 -c 'import json,sys; print(sum(n.startswith(sys.argv[1]) for n in json.load(sys.stdin)))' "$1"
}
notice_with() { # <text>: notifications that hold it
    hk notifications | python3 -c 'import json,sys; print(sum(sys.argv[1] in n for n in json.load(sys.stdin)))' "$1"
}
logged() { tail -n +"$((mark + 1))" "$log" | grep -c "$1" || true; } # <text>: log lines with it since $mark
press() { # <text> [TextRect|Rect]: click the entry with that name, or the first actor with that class
    local r
    r="$(ui_call "${2:-TextRect}" "$1" 0 | unwrap)"
    [ -n "$r" ] || { echo "FAIL no visible '$1' to click"; status=1; return 1; }
    # shellcheck disable=SC2046
    click $(python3 -c 'import json,sys; x,y,w,h=json.loads(sys.argv[1]); print(round(x+w/2), round(y+h/2))' "$r")
}
runs() { # <text> [TextRect|Rect]: what the stand-in programs wrote after that click
    rm -f "$ran"
    open_menu 1
    press "$@" || return
    for _ in 1 2 3 4 5 6 7 8; do [ -e "$ran" ] && break; sleep 0.25; done
    cat "$ran" 2>/dev/null || echo "nothing"
}

# A stand-in text editor and web browser that write down what they are asked to open.
apps="$XDG_DATA_HOME/applications"
printf '[Desktop Entry]\nType=Application\nName=Stub Opener\nExec=sh -c "echo opened:%%u >>%s"\nMimeType=text/plain;\nNoDisplay=true\n' "$ran" >"$apps/spawn-stub-opener.desktop"
printf '[Default Applications]\ntext/plain=spawn-stub-opener.desktop\napplication/x-shellscript=spawn-stub-opener.desktop\ntext/x-shellscript=spawn-stub-opener.desktop\n' >"$XDG_CONFIG_HOME/mimeapps.list"
sleep 1.5

echo "-- shortcuts in the right pane"
dconf write $K/application-shortcuts "[{'id': '$own/tool.sh', 'name': 'Only path'}, {'id': '$own/tool.sh one two', 'name': 'With words'}, {'id': '$own/tool.sh https://example.com/a', 'name': 'With link'}, {'id': '~/${own##*/}/tool.sh home', 'name': 'From home'}, {'id': '\"$own/a folder/tool.sh\" quoted', 'name': 'With space'}, {'id': '$own/notes.txt', 'name': 'A document'}, {'id': 'no-such-program-zq --secret=1', 'name': 'Missing'}, {'id': 'no-such-scheme-zq://me:secret=2@host/', 'name': 'Dead link'}, {'id': '/run/media/me/My Disk/Music', 'name': 'Unplugged'}]"
sleep 1
open_menu 1
screenshot ui-commands
close_menu
expect "a program's path runs it" "$(runs 'Only path')" "run:"
expect_state "... and closes the menu" open false
expect "a path with arguments" "$(runs 'With words')" "run:one two"
expect "a path with a web address as argument is still a command" "$(runs 'With link')" "run:https://example.com/a"
expect "a command from the home folder (~)" "$(runs 'From home')" "run:home"
expect "a quoted path with a space" "$(runs 'With space')" "run:quoted"
expect "a document marked as executable opens in its app" "$(runs 'A document')" "opened:$own/notes.txt"

echo "-- a command that cannot start"
mark="$(wc -l <"$log")"
open_menu 1
press Missing
expect "a notification says so" "$(notices 'Couldn’t run “no-such-program-zq --secret=1”.')" 1
expect "... without the name of the error class" "$(notice_with 'SpawnError')" 0
screenshot ui-commands-failed
expect "the log does not hold the command line" "$(logged 'secret=1')" 0
open_menu 1
press 'Dead link'
expect "the same for a link that nothing opens" "$(notices 'Failed to open “Dead link”.')" 1
expect "the log does not hold the link" "$(logged 'secret=2')" 0
open_menu 1
press Unplugged
expect "a folder on a drive that is not there is opened, not run up to its first space" "$(notices 'Failed to open “Unplugged”.')" 1

echo "-- a power shortcut that does not work (a dev build does not carry it out)"
dconf write $K/application-shortcuts "[{'id': 'Spawn_Hibernate'}]"
sleep 1
open_menu 1
press Hibernate
expect "a notification says so" "$(notices '“Hibernate” did not work.')" 1

echo "-- the folder list"
dconf write $K/directory-shortcuts "[{'id': '~/${own##*/}/tool.sh', 'name': 'In the folder list'}, {'id': '/run/media/me/My Disk/Photos', 'name': 'Unplugged photos'}]"
sleep 1
expect "a program there is opened, not run" "$(runs 'In the folder list')" "opened:$own/tool.sh"
open_menu 1
press 'Unplugged photos'
expect "a folder that is not there says so" "$(notices 'Failed to open “Unplugged photos”.')" 1
dconf write $K/layout-style "'Grid'"
sleep 1
expect "the same from the footer of the Grid menu" "$(runs spawn-grid-icon-button Rect)" "opened:$own/tool.sh"
dconf reset $K/layout-style
sleep 1

echo "-- your own commands among the pinned apps"
dconf write $K/pinned-apps "[{'id': '$own/tool.sh pinned', 'name': 'Pinned path'}, {'id': '~/${own##*/}/tool.sh pinned home', 'name': 'Pinned home'}, {'id': 'no-such-pinned-zq', 'name': 'Pinned missing'}]"
sleep 1
expect "a pinned path with arguments" "$(runs 'Pinned path')" "run:pinned"
expect "a pinned command from the home folder" "$(runs 'Pinned home')" "run:pinned home"
open_menu 1
press 'Pinned missing'
expect "a pinned command that cannot start says so" "$(notices 'Couldn’t run “no-such-pinned-zq”.')" 1
close_menu

echo "-- the same typed in the runner"
printf '#!/no/such/interpreter\n' >"$own/broken"; chmod +x "$own/broken"
dconf write $K/runner-run-commands true
sleep 1
mark="$(wc -l <"$log")"
gdbus call --session --dest "$dest" --object-path "$path" --method io.github.djshiye.Spawn.ToggleRunner >/dev/null; sleep 1.2
line="$own/broken password"
for ((i = 0; i < ${#line}; i++)); do
    case "${line:i:1}" in ' ') key space 0.05 ;; *) key "${line:i:1}" 0.05 ;; esac
done
sleep 1.5
key Return 1
expect "a typed command that cannot start says so" "$(notices "Couldn’t run “$line”.")" 1
expect "the log does not hold the typed command" "$(logged 'broken password')" 0

rm -rf "$own" "$apps/spawn-stub-opener.desktop" "$XDG_CONFIG_HOME/mimeapps.list"
reset_seed
