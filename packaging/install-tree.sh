#!/bin/sh
# Puts Spawn's files into a package tree, for the Ubuntu (.deb) and Arch (.pkg.tar.xz)
# packages. The Fedora RPM (spawn.spec) lays out the same files.
#
#   packaging/install-tree.sh SOURCE_DIR DEST_DIR
#
# SOURCE_DIR is the repository plus the compiled release build in SOURCE_DIR/build (what
# `tools/build.sh --release` makes; packaging/make-source.sh packs both into one tarball, so the
# distro builds need no Node.js and no network). Paths are the same on all three: the extension in
# /usr/share/gnome-shell/extensions, its settings schema in /usr/share/glib-2.0/schemas (glib
# compiles it when a package is installed: an rpm file trigger, a dpkg trigger, a pacman hook) and
# the spawn-enable helper in /usr/bin. These are the files Elite installed for Spawn until Elite 0.2.
set -eu
src="$1"
dest="$2"
uuid=spawn@djshiye.github.io
ext="$dest/usr/share/gnome-shell/extensions/$uuid"

[ -f "$src/build/extension.js" ] || { echo "no compiled build in $src/build: run packaging/make-source.sh" >&2; exit 1; }
install -d "$ext"
cp -R "$src/build/." "$ext/"
rm -f "$ext/.built"
find "$ext" -name '*.d.ts' -delete
# The schema lives in the system schema folder, compiled there by glib. The extension finds it
# there when it has no schemas/ folder of its own (it uses the default schema source then), and
# Elite's defaults override only applies to the system copy. data/migration/arcmenu/gschemas.compiled
# stays on purpose: it is ArcMenu's schema, which the settings import reads from the extension folder.
schema="$(ls "$ext"/schemas/*.gschema.xml)"
[ "$(echo "$schema" | wc -l)" -eq 1 ] || { echo "expected one schema in $uuid/schemas" >&2; exit 1; }
install -Dm644 "$schema" "$dest/usr/share/glib-2.0/schemas/$(basename "$schema")"
rm -r "$ext/schemas"
find "$ext" -type d -exec chmod 755 {} +
find "$ext" -type f -exec chmod 644 {} +

install -Dm755 "$src/packaging/spawn-enable" "$dest/usr/bin/spawn-enable"
