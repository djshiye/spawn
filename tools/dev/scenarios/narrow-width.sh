# The left pane can be made narrower than its default (Settings > Appearance > Size): at each width the pinned view,
# a search with a long result name and the all-apps list must still lay out (no clipped tiles, no overlap).
# Scratch evidence: screenshots under $shots/narrow/. Checks the pane really shrinks and tiles stay inside it.
K=/org/gnome/shell/extensions/spawn
mkdir -p "$shots/narrow"
leave_overview
dconf write $K/pinned-apps "[{'id': 'org.mozilla.firefox.desktop'}, {'id': 'org.gnome.Nautilus.desktop'}, {'id': 'org.gnome.Ptyxis.desktop'}, {'id': 'org.gnome.TextEditor.desktop'}, {'id': 'org.gnome.Calendar.desktop'}, {'id': 'org.gnome.Software.desktop'}, {'id': 'org.gnome.Settings.desktop'}, {'id': 'com.spotify.Client.desktop'}, {'id': 'org.gimp.GIMP.desktop'}, {'id': 'org.libreoffice.Writer.desktop'}]"
dconf write $K/pinned-apps-display "'Grid'"
for w in 420 340 320; do
  dconf write $K/left-panel-width "$w"
  sleep 0.8
  open_menu 1.8
  r="$(rect spawn-menu-popup 0)"
  echo "width=$w popup=$r"
  screenshot "narrow/w$w-pinned" >/dev/null
  ui_call Search "international" >/dev/null; sleep 1.2
  screenshot "narrow/w$w-search" >/dev/null
  ui_call Search "" >/dev/null; sleep 0.5
  ui_call ShowView all >/dev/null; sleep 1.2
  screenshot "narrow/w$w-all" >/dev/null
  ui_call ShowView categories >/dev/null; sleep 0.8
  screenshot "narrow/w$w-categories" >/dev/null
  key Escape 0.5; key Escape 0.8
done
