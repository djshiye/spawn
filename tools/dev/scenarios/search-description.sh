# App descriptions are searchable: "flatpak" finds Flatseal ("Manage Flatpak permissions").
open_menu 1.5
ui_call Search flatpak >/dev/null; sleep 1.5
n="$(state_get layout.results)"
check "'flatpak' has results ($n)" "$([ "$n" -ge 1 ] && echo 0 || echo 1)"
screenshot search-description-flatpak
