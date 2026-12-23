# Spawn settings

Schema `org.gnome.shell.extensions.spawn` (path `/org/gnome/shell/extensions/spawn/`) plus the relocatable
`org.gnome.shell.extensions.spawn.folder` schema, instantiated at `.../spawn/folders/<uuid>/` (keys `name` (s),
`pinned-apps` (aa{ss})). A folder shows up in `pinned-apps` as
`{'id': '<uuid>', 'name': '<name>', 'isFolder': 'true'}`. The folder schema is deliberately not a `<child>` of the
main schema: code opens it by path (`SpawnSettings.folder(id)`), and the id must match `[A-Za-z0-9_-]{1,64}`
(`isValidFolderId`); entries with any other id are damaged and are never opened.

Conventions: enum keys store the nick string; `(bs)`/`(bi)` are `(enabled, value)` overrides
(value ignored when `enabled` is false); built-in shortcut ids use the prefix `Spawn_`
(ArcMenu's `ArcMenu_` prefix is rewritten by the migration).
Writes: single settings are written immediately. Multi-key operations (group Reset, Undo, the ArcMenu import) go
through `SpawnSettings.batch()`, which delays and applies on a throwaway `Gio.Settings`; the prefs' own `settings.raw`
(every row is bound to it) is never put in delay mode, because GSettings has no way back and later writes would stay pending.
Integer keys with a `<range>` in the schema: `menu-height` 360..1600, `left-panel-width` 320..1200,
`right-panel-width` 180..600, `menu-width-adjustment` -350..800, `max-frequent-apps` 1..50, `runner-menu-width` 300..2000, `runner-menu-height` 300..1000, `menu-position-alignment` 0..100, `runner-font-size` 0..30, `max-search-results` 1..50, `menu-button-icon-size` 8..64, `menu-button-padding` -1..64, `icon-size-apps` / `-shortcuts` / `-categories` / `-buttons` / `-misc` -1..128 (the UI floors are 360 / 320 / 180; the migration
clamps ArcMenu values into these ranges and warns). GSettings rejects anything outside, so `SpawnSettings.set()`
returns false for it.
The ArcMenu import never writes a value equal to Spawn's default (it resets the key instead), so a later change of
a default still reaches imported setups.
`menu-button-icon` is a bundled file name from `data/icons/`, an absolute path, or a
themed icon name. The icon picker stores bundled icons (Spawn, Distros sources) as `icon-*.svg` / `distro-*.svg`,
system icon-theme icons (System source) as their themed name (e.g. `start-here`) and chosen files as an absolute path.

Enum differences from ArcMenu: `menu-button-*-click-action` is `Menu|None|ContextMenu` (ArcMenu:
`ArcMenu|ContextMenu|None`; `ArcMenu` maps to `Menu`).

### Odd values

A script, an import, a backup or another version of Spawn can store anything the type allows. The menu and Settings read
a value through the same functions, so Settings shows what the menu uses, and nothing is written until the user changes it.

| Stored | What counts | Where |
|---|---|---|
| a size or border outside what the menu can draw | the nearest one it can: `menu-border-width` and `menu-button-border-width` 0..20, `menu-border-radius` and `search-entry-border-radius` 0..60, `menu-button-border-radius` 0..100, `menu-arrow-rise` 0..50, `menu-font-size` 6..30 (0 or less: the theme's own size, "Theme default" in Settings), `icon-size-grid` `size` 16..128 (0 or less: the default) | `src/core/limits.ts` |
| a menu colour that is no colour | the key's default. St reads only `#rgb`, `#rrggbb`, `rgb()` and `rgba()`; other spellings (`hsl()`, names, `#rrggbbaa`) are rewritten for it | `src/theme/inUse.ts`, `sanitizeColor` in `src/theme/css.ts` |
| a panel button colour that is no colour | the theme's | `src/theme/css.ts` |
| the same id twice in `power-options` or `arcmenu-extra-categories-links` | the first one; ids Spawn does not know are kept but not shown, ids missing from the list are off | `src/core/toggles.ts` |
| an entry of a list (`aa{ss}`) without an `id` | nothing: it is skipped | `sanitizeEntries` in `src/core/entries.ts` |

The + button in Settings leads from "Default" or "Hidden" to 16 px, and from "Theme default" or "Menu font" to 8 pt, not
to a size of 1. Smaller sizes can be typed or stored, and are used as they are. A field that is left empty, or with a text
that does not start with a number, keeps its value.

A key an administrator has locked (dconf locks) is greyed out in Settings, and `batch()` leaves it out: dconf refuses a
whole batch when one key in it is locked. A restore, a reset and an ArcMenu import name the locked settings.

### Entries the user typed in

The `id` of an entry in `application-shortcuts`, `directory-shortcuts`, `context-menu-items` and `pinned-apps` is a
built-in one (`Spawn_*`), a `.desktop` id, or a text the user typed in (`targetOf` in `src/core/entries.ts`,
`src/ui/openShortcut.ts`):

- `scheme://...` is opened in its app.
- `/...` and `~/...`: a folder or a file is opened, a program or script is run. If nothing is there but the first word
  is a program, the rest are its arguments. Otherwise a notification says that nothing is there. The confirmation of a
  restore lists such shortcuts, because a program that is put there later would run. In `directory-shortcuts` a path is
  only ever opened.
- Anything else is a command. It is split into words like in a terminal and started directly, never through a shell: no
  variables, pipes or redirections; `~/` at the start of a word is the home folder.

A command that cannot start shows a notification. The command line is never written to the system log.

### Back up, restore, reset

About > Your settings. The file is JSON (`src/prefs/backup.ts` describes it) with every changed setting and the folders,
except `known-apps`, `new-apps`, `migration-done` and `prefs-visible-page`, which belong to the computer. A file that is no
Spawn backup, comes from a newer version or is damaged in its structure is refused. Otherwise what cannot be used is left out
and named in the confirmation: values of a wrong type or out of range (these go back to the default), damaged entries,
folders the file does not hold, locked and unknown settings. It also names the commands that the backup adds to the menu
and the shortcuts to something that is not on this computer: up to 100 of each, one to a row, and then how many more.
A command longer than 1000 characters shows its start, its end and between them, on a line of its own, how many characters
are left out; "�" stands for line breaks, wide gaps and anything else that cannot be seen or turns the text around. All
other settings are replaced together or not at all.

A restore, a reset and an ArcMenu import can be undone in the toast (8 s) and with "Bring back previous settings" until the
Settings window closes. The previous settings are kept in memory only (`src/prefs/previousSettings.ts`).


## General

| Key | Type | Default | Migrates from (ArcMenu) |
|---|---|---|---|
| `dev-mode` | b | `false` | new (dev builds only; not in the released schema) |
| `multi-monitor` | b | `false` | `multi-monitor` |
| `hide-activities-button` | b | `false` | `show-activities-button`  (inverted) |
| `activate-on-launch` | b | `false` | `activate-on-launch` |
| `keep-open-on-ctrl-click` | b | `true` | `keep-open-on-ctrl-click` |
| `show-tooltips` | b | `true` | `show-tooltips` |

## Hotkeys

| Key | Type | Default | Migrates from (ArcMenu) |
|---|---|---|---|
| `super-key-toggle` | b | `true` | `arcmenu-hotkey-overlay-key-enabled`  (and Super_L in arcmenu-hotkey) |
| `spawn-hotkey` | as | `[]` | `arcmenu-hotkey`  (every entry except `Super_L`; bare modifier keys such as `Super_R` are dropped). All entries are editable on the General page; was `menu-hotkey` before v1 |

## Runner

The standalone runner (`src/ui/runner.ts`): a search-only popup with its own shortcut, independent of the panel button.
It opens on the monitor under the pointer and uses the same search providers, result rows and `max-search-results`
as the menu. Also reachable through the D-Bus method `ToggleRunner` on `io.github.djshiye.Spawn`.
Before anything is typed ArcMenu shows nothing by default (`Default`); Spawn keeps that (a runner is a bare search box)
and offers the two lists ArcMenu has.

| Key | Type | Default | Migrates from (ArcMenu) |
|---|---|---|---|
| `runner-hotkey` | as | `[]` (off) | `runner-hotkey`  (same filtering as `spawn-hotkey`: bare modifier keys such as `Super_R`, and `Super_L`, are dropped with a warning) |
| `runner-position` | enum runner-position | `'Top'` | `runner-position`  (Top, Centered) |
| `runner-menu-width` | i | `500` | `runner-menu-width`  (range 300..2000; ArcMenu allows up to 5000, clamped with a warning) |
| `runner-menu-height` | i | `400` | `runner-menu-height`  (range 300..1000; the maximum height: the runner grows with its results) |
| `runner-run-commands` | b | `false` | new. The runner offers a last row that runs the typed command (argv, never a shell) |
| `runner-default-view` | enum runner-default-view | `'Default'` | `default-menu-view-runner`  (Default = nothing, Pinned_Apps, `Frequent Apps` -> `Frequent_Apps`). Pinned_Apps lists the top-level pinned apps (no folders, at most 10), Frequent_Apps `max-frequent-apps` (at most 10) |

| `runner-font-size` | i | `0` | `runner-font-size`  (range 0..30, pt; 0 = the runner uses the menu font; set on the runner's content and search entry) |

ArcMenu runner keys that are read but have no equivalent (listed as skipped in the import preview):
`runner-menu-height-static`, `runner-searchbar-location`, `runner-search-display-style`, `runner-show-settings-button`,
`runner-hotkey-overlay-key-enabled` (the Super key only opens Spawn's menu), `runner-hotkey-open-primary-monitor`
(the runner always opens on the monitor under the pointer).

## Button

| Key | Type | Default | Migrates from (ArcMenu) |
|---|---|---|---|
| `position-in-panel` | enum menu-position | `'Left'` | `position-in-panel` |
| `menu-position-alignment` | i | `50` | `menu-position-alignment`  (range 0..100; only used while `position-in-panel` is `Center` and the panel is horizontal, as in ArcMenu: 0 = the menu extends to the left of the button, 50 = centred on it, 100 = to the right. Applied as the popup's arrow alignment `1 - value / 100`, live. Prefs: General > Panel, shown only for Center) |
| `menu-button-position-offset` | i | `0` | `menu-button-position-offset` |
| `menu-button-appearance` | enum menu-button-appearance | `'Icon'` | `menu-button-appearance` |
| `menu-button-text` | s | `'Apps'` | `menu-button-text` |
| `menu-button-icon` | s | `'icon-apps-symbolic.svg'` | `menu-button-icon`  (ArcMenu resource URI rewritten to bundled file name) |
| `menu-button-icon-size` | i | `20` | `menu-button-icon-size` |
| `menu-button-padding` | i | `-1` | `menu-button-padding` |
| `context-menu-items` | aa{ss} | Extensions, Spawn Settings, Panel Extension Settings, separator, Power Options, Activities Overview, Show Desktop | `context-menu-items` (ArcMenu_* -> Spawn_*; ArcMenu_Settings* -> `Spawn_Settings`; icon `ArcMenu_ArcMenuIcon` -> `Spawn_SpawnIcon`) |
| `menu-button-left-click-action` | enum menu-button-click-action | `'Menu'` | `menu-button-left-click-action`  (ArcMenu -> Menu, ContextMenu -> ContextMenu, None -> None) |
| `menu-button-right-click-action` | enum menu-button-click-action | `'ContextMenu'` | `menu-button-right-click-action`  (ArcMenu -> Menu, ContextMenu -> ContextMenu, None -> None) |
| `menu-button-middle-click-action` | enum menu-button-click-action | `'Menu'` | `menu-button-middle-click-action`  (ArcMenu -> Menu, ContextMenu -> ContextMenu, None -> None) |

## Menu

| Key | Type | Default | Migrates from (ArcMenu) |
|---|---|---|---|
| `default-menu-view` | enum default-menu-view | `'Pinned_Apps'` | `default-menu-view` |
| `all-apps-button-action` | enum all-apps-button-action | `'Categories_List'` | `all-apps-button-action` |
| `layout-style` | enum layout-style | `'Classic'` | no ArcMenu equivalent (not migrated; ArcMenu's own `menu-layout` only decides `pinned-apps-display`). `Classic` = the two-pane layout. `Grid` = one column: search entry on top, the pinned apps as an icon grid shown a page at a time (page dots under it; the wheel and the keyboard turn pages), an "All apps" button that shows the A–Z list, and a footer row with the user card, the folder shortcuts (`directory-shortcuts`) as icon buttons and the power buttons. In Grid the start view, list / grid choice, All Apps target, frequent section, quick links, search position and pane widths do not apply; `menu-width-adjustment` widens the 640 px column; a page shows at least 4 rows when the screen has the room (the menu grows for them) and more when `menu-height` leaves room for them; the menu is trimmed to whole rows. Nothing is suggested or added automatically: no recent files, no recommended apps |
| `pinned-apps-display` | enum pinned-apps-display | `'List'` | derived from `menu-layout`: the layouts whose constructor passes `DisplayType.LIST` (arcmenu, brisk, budgie, gnome-menu, mint, whisker, plasma, tognee, windows, zest, runner) give `'List'`, the grid ones (11, az, enterprise, insider, pop, redmond, sleek, unity, chromebook, elementary, raven) `'Grid'`; unknown layouts keep the default. Pinned apps and folders as rows or as an icon grid (an open folder is always an icon-grid popup) |
| `pinned-item-size` | enum pinned-item-size | `'Compact'` | no ArcMenu equivalent (not migrated). Size of the pinned entries (and of the apps inside an open folder popup): `Compact` = today's look (list rows 40 px = 28 px icon + 6 px padding, grid tiles with a 48 px icon), `Comfortable` (rows 48 px = 32 px icon + 8 px padding, 56 px tile icon), `Large` (rows 56 px = 40 px icon + 8 px padding, 64 px tile icon, 3 grid columns). An explicit `icon-size-apps` / `icon-size-grid` still decides the icon; the row never gets shorter than its tier. Rows and tiles have no dead zones whatever the size: the gap between two entries belongs to them (see `docs/SPEC.md`, pinned hit areas) |
| `max-frequent-apps` | i | `8` | `arcmenu-layout-max-frequent-apps`  (clamped to 1..50; ArcMenu's 0 = "no limit" becomes 50) |
| `menu-height` | i | `600` | `menu-height`  (clamped to 360..1600) |
| `menu-width-adjustment` | i | `0` | `menu-width-adjustment`  (clamped to -350..800) |
| `left-panel-width` | i | `420` | `left-panel-width`  (clamped to 320..1200; ArcMenu's default is 290). From 125 % text on the pane is wider than this by what the All Apps category column may grow (23 px at 125 %, 92 px at 200 %) |
| `right-panel-width` | i | `205` | `right-panel-width`  (clamped to 180..600) |
| `vert-separator` | b | `false` | `vert-separator` |
| `multi-lined-labels` | b | `true` | `multi-lined-labels` |
| `scrollbars-visible` | b | `true` | `scrollbars-visible` |
| `scrollbars-overlay` | b | `true` | `scrollbars-overlay` |
| `scrollview-fade-effect` | b | `true` | `scrollview-fade-effect` |
| `show-user-avatar` | b | `true` | `show-user-avatar` |
| `avatar-style` | enum avatar-style | `'Round'` | `avatar-style` |
| `icon-size-apps` | i | `-1` | `icon-size-apps`  (<= 0 = the default size) |
| `icon-size-shortcuts` | i | `-1` | `icon-size-shortcuts`  (-1 = 16 px, 0 = no shortcut icons; the rows keep their height) |
| `icon-size-categories` | i | `-1` | `icon-size-categories`  (-1 = 16 px, 0 = no category icons; the rows keep their height) |
| `icon-size-buttons` | i | `-1` | `icon-size-buttons`  (<= 0 = 16 px: the power buttons are icon-only, so 0 does not hide them) |
| `icon-size-misc` | i | `-1` | `icon-size-misc`  (the search box's find / clear icons and the Back / All Apps button icons, as in ArcMenu's search entry and back button; <= 0 = 16 px; live) |
| `icon-size-grid` | a{si} | `{'width': -1, 'height': -1, 'size': -1}` | `icon-size-grid`  (`size` is the icon of a pinned tile; `width` and `height` are kept for ArcMenu's sake but not used: the tiles share the width of the menu, and Settings has no rows for them) |
| `icon-style-categories` | enum menu-item-icon-style | `'Symbolic'` | `icon-style-categories` |
| `icon-style-shortcuts` | enum menu-item-icon-style | `'Symbolic'` | `icon-style-shortcuts` |
| `icon-style-buttons` | enum menu-item-icon-style | `'Symbolic'` | `icon-style-buttons` |

## Pinned & Shortcuts

| Key | Type | Default | Migrates from (ArcMenu) |
|---|---|---|---|
| `pinned-apps` | aa{ss} | `[ firefox, org.gnome.Nautilus, org.gnome.Software, org.gnome.Settings, org.gnome.Ptyxis ]` (`.desktop` ids; not installed ones are hidden by the menu). A brand-new profile (no Spawn key has a user value) is given the default browser, Files, a text editor, Calendar and the terminal that are installed instead, once, when the extension first starts | `pinned-apps`  (an app is kept once: top level first, then folders in order) |
| `directory-shortcuts` | aa{ss} | `[ {'id': 'Spawn_Home', 'name': 'Home', 'icon': 'Spawn...` | `directory-shortcuts`  (ArcMenu_ ids -> Spawn_) |
| `application-shortcuts` | aa{ss} | `[ Spawn_Software, org.gnome.Settings.desktop, org.gnome.Ptyxis.desktop, Spawn_ActivitiesOverview ]` | `application-shortcuts`  (ArcMenu_ ids -> Spawn_) |
| `power-options` | a(ib) | `[(0, true), (1, true), (2, true), (3, true), (4, false), ...` | `power-options`  (which buttons appear; the menu and Settings always show them from harmless to drastic, `POWER_RANK` in `src/core/constants.ts`, whatever the stored order is) |
| `power-display-style` | enum power-display-style | `'Default'` | `power-display-style` |
| `show-external-devices` | b | `false` | `show-external-devices`. Mounted local devices and network locations (a Gio.VolumeMonitor walk like GNOME's Places extension, live on mount / unmount) between the folder and the application shortcuts, with an Eject / Unmount button on removable ones |
| `show-bookmarks` | b | `false` | `show-bookmarks`. The bookmarks of `~/.config/gtk-3.0/bookmarks` (Files sidebar; watched, so a change shows up at once; missing local folders are skipped) after the devices |

A short rule separates the groups (folder shortcuts, devices + network, bookmarks, application shortcuts) when
neighbouring groups are not empty, like ArcMenu's short separators (ArcMenu also decides from the settings and the
bookmarks file, Spawn only from what is actually shown, so no rule appears next to nothing).

### Category quick links

Rows on the start view that open another view in one click (ArcMenu's "Category Quick Links" of the arcmenu layout).
Shown only on the start view (`default-menu-view`), never for the category list, never for the start view itself
(Pinned for Pinned_Apps / Pinned_And_Frequent_Apps, Frequent for Frequent_Apps / Pinned_And_Frequent_Apps, All Apps
for All_Programs), never All Apps on the Pinned / Frequent start views (the All Apps nav button right below already
opens it), and the box is hidden when no link remains. Menu page: "Quick links" (a sub-page).

| Key | Type | Default | Migrates from (ArcMenu) |
|---|---|---|---|
| `arcmenu-extra-categories-links` | a(ib) | `[(0, false), (1, false), (2, false), (3, false), (4, false)]` | `arcmenu-extra-categories-links`  (same ids and order: 0 Favorites = GNOME Shell's dash favourites, 1 Frequent Apps, 2 All Apps, 3 Pinned Apps = Spawn's pinned view, 4 Recent Files). ArcMenu only builds a link for a category that is also enabled in its `extra-categories` (default: Pinned and All Programs only); Spawn has no such second list, so the migration switches a link off whose category is off there (with a warning) |
| `arcmenu-extra-categories-links-location` | enum menuitem-location | `'Bottom'` | `arcmenu-extra-categories-links-location`  (Bottom, Top). Top: above the list; Bottom: below it, above the Back / All Apps button |

Recent Files: the newest 25 live files of `recently-used.xbel` (the cache of the recent-files search provider, which
works without `search-provider-recent-files`), name + folder, opened with the default application; "More Recent
Files..." (older ones exist) opens `recent:///`. `show-hidden-recent-files` applies. When GNOME's File History switch
(`org.gnome.desktop.privacy remember-recent-files`) is off the view is empty and says so. Favorites lists
`org.gnome.shell favorite-apps`. The extra categories as rows of the category column (`extra-categories`) are not
supported; the quick links are the way into these views.

## Hidden and new apps

"Hide from Menu" in an app's context menu and the "New" badge on recently installed apps (Menu page of Preferences:
"Hidden apps" sub-page and "Mark new apps" in "Show in the menu").

| Key | Type | Default | Migrates from (ArcMenu) |
|---|---|---|---|
| `hidden-apps` | as | `[]` | new. Desktop ids hidden from All Apps, the categories and Frequent. Pinned apps stay pinned |
| `search-hidden-apps` | b | `true` | new. Search can still find hidden apps; off: they cannot be found either |
| `show-new-apps-badge` | b | `true` | `show-recently-installed-apps`  (ArcMenu has it on by default). A "New" pill (rows) or dot (tiles) on apps first seen in the last three days, cleared when the app is launched, and a dot on their category |
| `known-apps` | as | `[]` | internal. Every installed desktop id Spawn has seen; empty = first run, when it is filled with the apps installed at that moment so nothing is New. Uninstalled apps are removed |
| `new-apps` | a{sx} | `{}` | internal. Desktop id -> unix time the app was first seen; entries go after three days, on launch, or on uninstall. ArcMenu's `recently-installed-apps` list is not imported |

`known-apps` and `new-apps` are written together in one batch, only when something changed (the app catalogue
was rebuilt after an install or removal, an app was launched), never when the menu opens.

## Search

| Key | Type | Default | Migrates from (ArcMenu) |
|---|---|---|---|
| `search-hidden` | b | `false` | `search-hidden` |
| `search-entry-location` | enum searchbar-location (`Bottom`=0, `Top`=1, `Auto`=2) | `'Bottom'` | `searchbar-default-bottom-location`  (ArcMenu's Top/Bottom as-is; `Auto` is new: nearest the panel the menu opens from) |
| `max-search-results` | i | `5` | `max-search-results` |
| `highlight-search-result-terms` | b | `false` | `highlight-search-result-terms` |
| `show-search-result-details` | b | `false` | `show-search-result-details` |
| `search-provider-open-windows` | b | `false` | `search-provider-open-windows` |
| `search-provider-recent-files` | b | `false` | `search-provider-recent-files` |
| `search-provider-shell` | b | `false` | new |
| `search-calculator` | b | `true` | new |
| `search-unit-conversion` | b | `true` | new |
| `search-smart-answers` | b | `true` | new. Time zones, dates, number bases, colours and subnets in the search |
| `search-quick-tools` | b | `true` | new. Passwords, UUIDs, hashes, local addresses, emoji and characters in the search |
| `search-quick-toggles` | b | `true` | new. Dark mode, Night Light, Do Not Disturb, Wi-Fi, Bluetooth and aeroplane mode from the search |
| `search-settings-panels` | b | `true` | new |
| `search-app-actions` | b | `true` | new |
| `search-power-actions` | b | `false` | new. Power actions (lock, log out, restart...) in the search |
| `show-hidden-recent-files` | b | `false` | `show-hidden-recent-files` |
| `apps-show-extra-details` | b | `false` | `apps-show-extra-details` |
| `apps-show-generic-names` | b | `false` | `apps-show-generic-names` |
| `search-entry-border-radius` | (bi) | `(true, 25)` | `search-entry-border-radius` |

## Appearance

| Key | Type | Default | Migrates from (ArcMenu) |
|---|---|---|---|
| `override-menu-theme` | b | `false` | `override-menu-theme` |
| `menu-themes` | aas | ArcMenu's four built-ins (ArcMenu Style, Simply Dark, Dark Blue, Light Blue) | `menu-themes`  (same 12-string entries `[name, background, text, border colour, border width, corner radius, font size, separator colour, hover bg, hover fg, pressed bg, pressed fg]`, numbers as strings; copied by the import, malformed entries (wrong length, empty name, unusable colour, non-numeric number) are dropped with a warning in the preview, numbers the menu cannot draw are clamped (see Odd values)). An entry this version cannot read is not listed but stays in the key when the list is edited. The list is only a template: choosing a preset in Appearance writes `override-menu-theme = true` and the eleven keys below in one batch (with Undo) and never changes this key; "Follow the desktop theme" sets `override-menu-theme = false`; "Save current colours as a preset" appends the eleven current values (disabled while ALL eleven equal an existing preset); "Manage presets" renames, reorders and removes entries (`theme/presets.ts` holds the pure logic) |
| `menu-arrow-rise` | (bi) | `(false, 6)` | `menu-arrow-rise`  (px clamped to 0..50 with a warning: ArcMenu allows negatives, which would pull the menu over the panel. When enabled the main popup gets `-arrow-rise: N px`, i.e. the distance between the panel and the menu; the shell theme's own value is about 4-6 px. Independent of `override-menu-theme`; read when the menu opens. Prefs: Appearance > Menu placement) |
| `menu-background-color` | s | `"rgba(48,48,49,0.98)"` | `menu-background-color` |
| `menu-foreground-color` | s | `"rgb(223,223,223)"` | `menu-foreground-color` |
| `menu-border-color` | s | `"rgb(60,60,60)"` | `menu-border-color` |
| `menu-border-width` | i | `1` | `menu-border-width` |
| `menu-border-radius` | i | `14` | `menu-border-radius` |
| `menu-font-size` | i | `11` | `menu-font-size` |
| `menu-separator-color` | s | `"rgba(255,255,255,0.1)"` | `menu-separator-color` |
| `menu-item-hover-bg-color` | s | `"rgb(21,83,158)"` | `menu-item-hover-bg-color` |
| `menu-item-hover-fg-color` | s | `"rgb(255,255,255)"` | `menu-item-hover-fg-color` |
| `menu-item-active-bg-color` | s | `"rgb(25,98,163)"` | `menu-item-active-bg-color` |
| `menu-item-active-fg-color` | s | `"rgb(255,255,255)"` | `menu-item-active-fg-color` |
| `menu-button-fg-color` | (bs) | `(false, "rgb(242,242,242)")` | `menu-button-fg-color` |
| `menu-button-bg-color` | (bs) | `(false, "rgba(242,242,242,0.2)")` | `menu-button-bg-color` |
| `menu-button-border-radius` | (bi) | `(false, 20)` | `menu-button-border-radius` |
| `menu-button-border-width` | (bi) | `(false, 3)` | `menu-button-border-width` |
| `menu-button-border-color` | (bs) | `(false, "transparent")` | `menu-button-border-color` |
| `menu-button-hover-bg-color` | (bs) | `(false, "rgba(242,242,242,0.15)")` | `menu-button-hover-bg-color` |
| `menu-button-hover-fg-color` | (bs) | `(false, "rgb(242,242,242)")` | `menu-button-hover-fg-color` |
| `menu-button-active-bg-color` | (bs) | `(false, "rgba(242,242,242,0.2)")` | `menu-button-active-bg-color` |
| `menu-button-active-fg-color` | (bs) | `(false, "rgb(242,242,242)")` | `menu-button-active-fg-color` |

## Misc

| Key | Type | Default | Migrates from (ArcMenu) |
|---|---|---|---|
| `prefs-visible-page` | i | `0` | not migrated (ArcMenu's page order differs from Spawn's) |
| `migration-done` | b | `false` | new |

## Folder schema `org.gnome.shell.extensions.spawn.folder`

| Key | Type | Default | Migrates from (ArcMenu) |
|---|---|---|---|
| `name` | s | `''` | name field of the folder entry in ArcMenu `pinned-apps` |
| `pinned-apps` | aa{ss} | `[]` | `pinned-apps-folders/<uuid>/pinned-apps` |

## ArcMenu keys deliberately not migrated

The bundled ArcMenu schema is from ArcMenu release 74 (`BUNDLED_ARCMENU_VERSION`); the Import from ArcMenu page (About page) warns when the
installed ArcMenu is newer, because keys added since then are not read.

Other layouts' keys (`*-layout-*`, `raven-*`, `default-menu-view-<layout>` except the runner's, ...), `menu-layout` (only read to derive `pinned-apps-display`),
`force-menu-location` (a dummy-widget placement with eight screen positions, not part of v1),
`extra-categories` (only read to migrate the quick links), `recently-installed-apps` (ArcMenu's own state; `show-recently-installed-apps` is migrated to `show-new-apps-badge`), update-notifier keys,
`settings-width/height`, `prefs-visible-page`, `hide-overview-*`, `enable-horizontal-flip`, `dash-to-panel-standalone`, `pop-*`,
`hotkey-open-primary-monitor`, `activate-on-hover`,
`show-category-sub-menus` (ArcMenu groups a category's sub-folders into expanders inside its app list; Spawn lists every
app of a category flat in one alphabetical list, sub-folders merged into their category, so there is nothing to
expand and the key is reported as skipped),
`group-apps-alphabetically-*`, `enable-activities-shortcut`,
`searchbar-default-top-location`, `icon-size` for removed layouts.
