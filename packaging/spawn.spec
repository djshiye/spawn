%global uuid spawn@djshiye.github.io
%global extdir %{_datadir}/gnome-shell/extensions/%{uuid}
# Oldest GNOME Shell the package is installable on. Keep in step with "shell-version" in metadata.json.
%global min_shell 51

# The one source of truth for the version is package.json; this line, metadata.json "version-name" and the
# Changelog are kept equal by tools/bump-version.sh (the Release workflow and %%check refuse a mismatch).
Name:           spawn
Version:        1.10.2
Release:        1%{?dist}
Summary:        Fast, resilient application menu for GNOME Shell (ArcMenu replacement)

License:        GPL-2.0-or-later
URL:            https://github.com/djshiye/spawn
# git archive of the repository PLUS the compiled extension in build/, made by packaging/make-source.sh
# (npm ci + tools/build.sh --release, run once by the Release workflow's build job). Compiling outside the
# rpm build means the package is the same bytes on every distro and the build needs no network.
Source0:        %{name}-%{version}.tar.gz
BuildArch:      noarch

# Until 1.1.1 the package was called gnome-shell-extension-spawn (Fedora's naming convention for shell extensions). It is
# now just "spawn", which is shorter to type: dnf5 matches install and upgrade against Provides but not remove or info, so
# a Provides alias alone was not enough. The Obsoletes moves existing installs over on their next `dnf upgrade`; the
# Provides keeps the old name working for `dnf install`. No package in Fedora or RPM Fusion is called or provides
# "spawn".
Provides:       gnome-shell-extension-spawn = %{version}-%{release}
Obsoletes:      gnome-shell-extension-spawn < %{version}-%{release}


# glib-compile-schemas, for the schema check in %%check
BuildRequires:  glib2

Requires:       gnome-shell >= %{min_shell}
# glib2's file trigger compiles the schema installed below into gschemas.compiled
Requires:       glib2
# spawn-enable is a gjs script
Requires:       gjs
# The libraries Spawn imports through GObject introspection: GMenu for the app list, AccountsService
# for the user card, and GTK 4 with libadwaita for its preferences window. gnome-shell doesn't
# bring all of them everywhere, so they are listed.
Requires:       gnome-menus
Requires:       accountsservice-libs
Requires:       gtk4
Requires:       libadwaita

%description
Spawn replaces ArcMenu with a smaller, stricter codebase: a two-pane application menu with pinned apps
and folders (drag and drop), search, a standalone runner, hotkeys, theming that follows the GNOME accent
colour, Dash to Panel support (panel targets are re-resolved on every change instead of being cached),
and a one-click import of ArcMenu settings, pinned apps and pinned folders.

Enable it with the spawn-enable command (a freshly installed system extension is unknown to the running
shell, so `gnome-extensions enable` fails until the next login) and log out and back in.

The package also installs /etc/yum.repos.d/spawn.repo and the key its packages are signed with, so
`dnf upgrade` brings new versions.

%prep
%autosetup -n %{name}-%{version}

%build
# Nothing to do: build/ was compiled when the source tarball was made.

%install
# The same layout as the .deb and the Arch package (packaging/install-tree.sh): the extension, its schema in
# the system schema directory (compiled by glib2's file trigger; extension.js falls back to the default schema
# source when there is no schemas/ directory), and spawn-enable.
sh packaging/install-tree.sh "$PWD" %{buildroot}
# Where `dnf upgrade` finds new versions, and the public key its packages are signed with.
install -Dm644 packaging/spawn.repo %{buildroot}%{_sysconfdir}/yum.repos.d/spawn.repo
install -Dm644 packaging/RPM-GPG-KEY-spawn %{buildroot}%{_sysconfdir}/pki/rpm-gpg/RPM-GPG-KEY-spawn

%check
cd %{buildroot}%{extdir}
for f in extension.js prefs.js metadata.json stylesheet.css; do test -f "$f"; done
grep -q '"uuid": "%{uuid}"' metadata.json
grep -q '"version-name": "%{version}"' metadata.json
# no compiled schema for the extension itself, only ArcMenu's (data/migration/arcmenu) for the import
test "$(find . -name gschemas.compiled)" = "./data/migration/arcmenu/gschemas.compiled"
test ! -e schemas
test -x %{buildroot}%{_bindir}/spawn-enable
glib-compile-schemas --strict --dry-run %{buildroot}%{_datadir}/glib-2.0/schemas
# a release build carries no test hooks: no dev-mode key and none of the dev files' real code
if grep -q 'dev-mode' %{buildroot}%{_datadir}/glib-2.0/schemas/org.gnome.shell.extensions.spawn.gschema.xml; then exit 1; fi
if grep -rqE 'io\.github\.djshiye\.Spawn\.(Dev|Ui)' --include='*.js' .; then exit 1; fi
test ! -e dev/benchmark.js

%files
%license LICENSE
%doc README.md
%{_bindir}/spawn-enable
%{extdir}/
%{_datadir}/glib-2.0/schemas/org.gnome.shell.extensions.spawn.gschema.xml
%config(noreplace) %{_sysconfdir}/yum.repos.d/spawn.repo
%{_sysconfdir}/pki/rpm-gpg/RPM-GPG-KEY-spawn

%changelog
* Sun Dec 27 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.10.2-1
- Less memory and smoother scrolling in long app lists: names no longer keep a picture of themselves in memory, and apps scrolled out of sight are not drawn

* Sat Dec 26 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.10.1-1
- Everbar support: ActionBar is now called Everbar, and the Spawn button goes on Everbar's bars again; its right-click menu says "Everbar Settings"

* Fri Dec 25 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.10.0-1
- ActionBar support: the Spawn button goes on ActionBar's bars on every monitor; settings objects are kept for the life of GNOME so GNOME is far less likely to freeze when a setting changes

* Thu Dec 24 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.9.0-1
- Looks and logic pass: full-size rows in long lists, slim scroll bars, room for names with large text and Spawn's own font size, no gap between a folder's rows, 38 logic fixes in Settings and the menu, sturdier restore and locked settings

* Mon Dec 21 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.8.3-1
- List the libraries Spawn imports (GMenu, AccountsService, GTK 4, libadwaita) as package dependencies

* Sat Dec 19 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.8.2-1
- Packages for Elite 0.2: each app installs from its own signed repository, and takes over its files from the old Elite package

* Wed Dec 16 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.8.1-1
- Tiles show a dot beside a new app's icon instead of a New pill over it

* Wed Dec 02 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.8.0-1
- Quality-of-life pass: friendlier menu (names for missing apps, Add to Folder with Undo, steady Grid height, large text), Settings search finds everything, shortcut clash warnings, Log Out from the update notice, Reset All Settings

* Sat Nov 28 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.7.0-1
- Bug-fix and polish pass: long app names wrap, High Contrast outlines, right-to-left keys, more exact search answers, safer backups and releases; a panel icon on a hung network share can no longer freeze the desktop

* Wed Nov 25 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.6.0-1
- Offline smart answers in search (maths, units, time zones, dates, networks, emoji, quick settings); one click stops a screen recording while the menu is open, also over games

* Tue Nov 17 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.5.2-1
- Performance pass: faster typing, recent files and All apps; a slow network path can no longer freeze the runner

* Mon Nov 16 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.5.1-1
- Right click over a fullscreen game: Spawn button menu in one click; menus on the revealed panel stay open when the game takes focus back

* Thu Nov 12 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.5.0-1
- Grid layout fixes, All apps as an icon grid with letter jump and categories, one best match in search, power actions in search, run commands from the runner

* Wed Nov 11 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.4.0-1
- Grid start layout: a single column with search, a paged grid of pinned apps and a footer

* Wed Nov 11 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.3.1-1
- Simpler settings window: five pages, less-used options in sub-pages

* Wed Nov 11 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.3.0-1
- Search: calculator, unit conversion, Settings panels and app actions; drag from All Apps to Pinned; Restart to Firmware Setup; settings backup and restore; Dash to Panel right click, touch taps and hover fixes

* Tue Nov 10 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.2.2-1
- Over fullscreen games the panel stays while you move between tray icons and the calendar; panel icons light up under the pointer while the menu is open

* Tue Nov 10 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.2.1-1
- Tray icons and panel menus work with one left, middle or right click while the menu is open

* Tue Nov 10 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.2.0-1
- Fixes from the logic, UX, visual and performance reviews

* Mon Nov 09 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.1.5-1
- Closing a folder popup with a click no longer leaves the folder selected

* Mon Nov 09 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.1.4-1
- One click on a panel app launches it while the menu is open, also over fullscreen games

* Mon Nov 09 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.1.3-1
- Folder popup: the open folder stays lit above the dimmed menu

* Mon Nov 09 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.1.2-1
- Folder popup: one highlight at a time, compact card; package renamed to spawn

* Sun Nov 08 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.1.1-1
- Folder popup opens next to its folder, solid and roomier; long app names wrap onto two lines

* Sun Nov 08 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.1.0-1
- Hide from Menu, New badges, accessibility pass, signed packages

* Thu Nov 05 2026 Dino Klisura <115914552+djshiye@users.noreply.github.com> - 1.0.0-1
- First RPM, with the spawn-enable command
