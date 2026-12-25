# Settings written non-stop while the menu opens, shows Favourites and closes, as fast as D-Bus allows. Guards against
# GNOME freezing for good when the garbage collector frees a settings object while dconf hands it a change (see
# src/core/keptSettings.ts). Spawn 1.9.0 froze in 7 of 20 such runs; with kept settings objects 1 of 20 (from GNOME's
# own start-up, which this scenario now waits out). Not part of `all`: it takes about two minutes.
# FREEZE_SECS (default 60) sets how long the writes go on; FREEZE_SETTLE (default 40) how long GNOME settles first.
# No clock or other desktop-interface keys: hammering those crashes GNOME Shell 51 itself, Spawn on or off.
K=/org/gnome/shell/extensions/spawn
leave_overview
sleep "${FREEZE_SETTLE:-40}" # GNOME's app grid drops settings objects of its own once, about 20-30 s after start
F=b1f0c6a2-5d7e-4c1a-9a43-2d6f1e0a7c11
dconf write $K/folders/$F/pinned-apps "[{'id': 'steam.desktop'}, {'id': 'code.desktop'}]"
(i=0; while :; do i=$((i+1)); dconf write $K/folders/$F/name "'G$i'"; dconf write $K/power-display-style "'$([ $((i % 2)) = 0 ] && echo Menu || echo Buttons)'"; done) &
W=$!
(i=0; while :; do i=$((i+1)); b=$([ $((i % 2)) = 0 ] && echo true || echo false); gsettings set org.gnome.desktop.privacy remember-recent-files $b; gsettings set org.gnome.desktop.search-providers disable-external $b; done) &
W2=$!
alive() { timeout 12 gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell --method org.freedesktop.DBus.Properties.Get org.gnome.Shell ShellVersion >/dev/null 2>&1; }
t0=$SECONDS; n=0; frozen=
while [ $((SECONDS - t0)) -lt "${FREEZE_SECS:-60}" ]; do
    n=$((n + 1))
    timeout 12 gdbus call --session --dest "$dest" --object-path "$path" --method io.github.djshiye.Spawn.Toggle >/dev/null 2>&1
    ui_call ShowView favorites >/dev/null 2>&1
    alive || { frozen="after $((SECONDS - t0)) s"; break; }
done
kill $W $W2 2>/dev/null
wait $W $W2 2>/dev/null
echo "$n rounds of open, Favourites, close"
check "GNOME still answers after $n rounds under settings writes${frozen:+ (frozen $frozen)}" "$([ -z "$frozen" ] && echo 0 || echo 1)"
