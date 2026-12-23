// Regression: the prefs window's Gio.Settings (`settings.raw`, which every row is bound to) must never be
// left in delay-apply mode by Reset / Undo / Import, or later writes stay pending and never reach dconf.
// Every check writes through the prefs instance and reads through a SECOND Gio.Settings on the same
// in-memory backend (the "shell"), and the other way round. Nothing touches the user's dconf.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gdk from 'gi://Gdk?version=4.0';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw';

import {assert, assertEquals, run, sleep, test, waitFor} from './harness.js';

GLib.setenv('GSETTINGS_BACKEND', 'memory', true);

const tmp = GLib.dir_make_tmp('spawn-prefs-test-XXXXXX');
const here = GLib.path_get_dirname(import.meta.url.replace('file://', ''));
const xml = GLib.build_filenamev([here, '..', 'schemas', 'org.gnome.shell.extensions.spawn.gschema.xml']);
Gio.File.new_for_path(xml).copy(Gio.File.new_for_path(GLib.build_filenamev([tmp, 'schema.gschema.xml'])), Gio.FileCopyFlags.OVERWRITE, null, null);
const [ok, , err] = GLib.spawn_command_line_sync(`glib-compile-schemas ${tmp}`);
if (!ok)
    throw new Error(`glib-compile-schemas failed: ${err}`);
const source = Gio.SettingsSchemaSource.new_from_directory(tmp, Gio.SettingsSchemaSource.get_default(), false);

const {SpawnSettings, SCHEMA_ID, FOLDER_SCHEMA_ID, FolderSettings} = await import('../build/core/settings.js');
const {applyMigration} = await import('../build/migrate/arcmenu.js');
const {
    colorRow, dialogContext, enumRow, resetKeys, resetWithUndo, isModified, spinBounds, spinRow, optionalColorRow, optionalSpinRow, subpageRow, switchRow, toast,
    typedNumber, watch,
} = await import('../build/prefs/widgets.js');
const {createEntryList, openFolderEditor} = await import('../build/prefs/lists.js');
const {parseBackup} = await import('../build/prefs/backup.js');
const {backupGroup, confirmRestore} = await import('../build/prefs/backupRows.js');
const {PreviousSettings} = await import('../build/prefs/previousSettings.js');
const {createPresetsGroup} = await import('../build/prefs/presets.js');
const {toggleListGroup} = await import('../build/prefs/toggleList.js');
const {layoutPickerRow} = await import('../build/prefs/layoutPicker.js');
const {gridIconRow} = await import('../build/prefs/pages/appearance.js');
const PAGES = {};
for (const name of ['General', 'Menu', 'Pinned', 'Appearance', 'About'])
    PAGES[name] = (await import(`../build/prefs/pages/${name.toLowerCase()}.js`))[`create${name}Page`];
const {friendlyIconName} = await import('../build/prefs/iconName.js');

const {freshPins} = await import('../build/core/firstRun.js');
const {seedFreshProfile, isFreshProfile} = await import('../build/core/firstRunSeed.js');
const {keyAction} = await import('../build/prefs/shortcutDialog.js');

// Gtk.init_check() must be asked once: a second call after a failed one reports success and widgets then crash.
const HAVE_DISPLAY = Gtk.init_check() && Gdk.Display.get_default() !== null;

const PATH = '/org/gnome/shell/extensions/spawn/';

/** `prefs` is the SpawnSettings the window uses; `shell` is another Gio.Settings on the same backend. */
function fixture() {
    const backend = Gio.memory_settings_backend_new();
    const schema = source.lookup(SCHEMA_ID, true);
    const prefs = new SpawnSettings(Gio.Settings.new_full(schema, backend, PATH), source);
    const shell = Gio.Settings.new_full(schema, backend, PATH);
    return {prefs, shell, backend};
}

/** Writing through `prefs` after `action` must reach `shell`, and writing through `shell` must reach `prefs`. */
function assertPropagates(prefs, shell, what) {
    assertEquals(prefs.raw.delay_apply, false, `${what}: prefs.raw is in delay-apply mode`);
    assertEquals(prefs.raw.has_unapplied, false, `${what}: prefs.raw has pending writes`);
    prefs.set('menu-height', 800);
    assertEquals(prefs.raw.has_unapplied, false, `${what}: a write stayed pending`);
    assertEquals(shell.get_int('menu-height'), 800, `${what}: prefs write did not reach the second instance`);
    prefs.set('hide-activities-button', true);
    assertEquals(shell.get_boolean('hide-activities-button'), true, `${what}: boolean write did not propagate`);
    prefs.set('pinned-apps', [{id: 'x.desktop'}]);
    assertEquals(shell.get_value('pinned-apps').recursiveUnpack(), [{id: 'x.desktop'}], `${what}: list write did not propagate`);
    shell.set_int('menu-height', 650);
    assertEquals(prefs.get('menu-height'), 650, `${what}: the second instance's write is not seen by prefs`);
}

const planOf = (items, folders = []) => ({items: items.map(([key, value, differs = true]) => ({key, from: key, value, differsFromDefault: differs})), folders, skipped: [], warnings: []});

test('baseline: a plain write reaches a second instance', () => {
    const {prefs, shell} = fixture();
    assertPropagates(prefs, shell, 'baseline');
});

test('resetKeys leaves settings.raw out of delay mode and resets the keys for everyone', () => {
    const {prefs, shell} = fixture();
    prefs.set('menu-height', 900);
    prefs.set('menu-button-icon-size', 40);
    resetKeys({settings: prefs}, ['menu-height', 'menu-button-icon-size']);
    assertEquals(shell.get_int('menu-height'), 600);
    assert(shell.get_user_value('menu-button-icon-size') === null, 'reset key is still set');
    assertPropagates(prefs, shell, 'resetKeys');
});

test('resetWithUndo + Undo (restore) keep settings.raw writable', () => {
    const {prefs, shell} = fixture();
    prefs.set('menu-height', 900);
    const toasts = [];
    const ctx = {settings: prefs, window: {add_toast: t => toasts.push(t)}};
    resetWithUndo(ctx, ['menu-height'], 'reset');
    assertEquals(shell.get_int('menu-height'), 600);
    assertPropagates(prefs, shell, 'resetWithUndo');

    // The Undo button of the toast.
    prefs.set('menu-height', 900);
    resetWithUndo(ctx, ['menu-height'], 'reset again');
    toasts[toasts.length - 1].emit('button-clicked');
    assertEquals(shell.get_int('menu-height'), 900, 'undo did not restore the value');
    assertPropagates(prefs, shell, 'undo');
});

test('restore(snapshot) restores values and keeps settings.raw writable', () => {
    const {prefs, shell} = fixture();
    prefs.set('menu-height', 700);
    const snap = prefs.snapshot(['menu-height', 'menu-button-icon-size']);
    prefs.set('menu-height', 900);
    prefs.set('menu-button-icon-size', 44);
    prefs.restore(snap);
    assertEquals(shell.get_int('menu-height'), 700);
    assert(shell.get_user_value('menu-button-icon-size') === null, 'unset value was not reset');
    assertPropagates(prefs, shell, 'restore');
});

test('applyMigration + its Undo keep settings.raw writable', () => {
    const {prefs, shell} = fixture();
    prefs.set('menu-button-icon-size', 33);
    const result = applyMigration(planOf([['menu-button-icon-size', 20, false], ['menu-height', 800]]), prefs);
    assertEquals(shell.get_int('menu-height'), 800, 'import did not reach the second instance');
    assert(shell.get_user_value('menu-button-icon-size') === null, 'default-equal item was not reset');
    assertEquals(shell.get_boolean('migration-done'), true);
    assertPropagates(prefs, shell, 'applyMigration');

    prefs.restore(result.undo);
    assertEquals(shell.get_int('menu-button-icon-size'), 33, 'undo did not restore the value');
    assertEquals(shell.get_boolean('migration-done'), false);
    assertPropagates(prefs, shell, 'undo of the import');
});

test('a failed import (batch revert) leaves settings.raw writable and writes nothing', () => {
    const {prefs, shell} = fixture();
    let threw = false;
    try {
        applyMigration(planOf([['menu-height', 800], ['no-such-key', 1]]), prefs);
    } catch {
        threw = true;
    }
    assert(threw, 'expected the import to throw');
    assertEquals(shell.get_int('menu-height'), 600);
    assertPropagates(prefs, shell, 'failed import');
});

test('folders written by the import are visible to a second instance', () => {
    const {prefs, backend} = fixture();
    const uuid = '3c2219f1-a114-4e2e-a06c-51fdefa91991';
    applyMigration(planOf([['pinned-apps', [{id: uuid, name: 'G', isFolder: 'true'}]]], [{uuid, name: 'G', pinnedApps: [{id: 'a.desktop'}]}]), prefs);
    const other = new FolderSettings(uuid, Gio.Settings.new_full(source.lookup(FOLDER_SCHEMA_ID, true), backend, `${PATH}folders/${uuid}/`));
    assertEquals(other.pinnedApps, [{id: 'a.desktop'}]);
    assertEquals(other.name, 'G');
});

test('SpawnSettings.batch: reverts everything when the callback throws, and reports rejected values', () => {
    const {prefs, shell} = fixture();
    let threw = false;
    try {
        prefs.batch(tx => {
            tx.set('menu-height', 900);
            throw new Error('boom');
        });
    } catch {
        threw = true;
    }
    assert(threw, 'batch did not rethrow');
    assertEquals(shell.get_int('menu-height'), 600);
    prefs.batch(tx => {
        assertEquals(tx.set('left-panel-width', 10), false);
        assertEquals(tx.set('menu-height', 900), true);
    });
    assertEquals(shell.get_int('menu-height'), 900);
    assertEquals(shell.get_int('left-panel-width'), 420);
});

test('isModified follows the settings live: only a value that differs from the default counts', () => {
    const {prefs} = fixture();
    const ctx = {settings: prefs};
    assertEquals(isModified(ctx, ['menu-height', 'left-panel-width']), false);
    prefs.set('menu-height', 700);
    assertEquals(isModified(ctx, ['menu-height', 'left-panel-width']), true);
    assertEquals(isModified(ctx, ['left-panel-width']), false);
    prefs.set('menu-height', 600); // written, but equal to the default
    assertEquals(isModified(ctx, ['menu-height']), false);
    prefs.set('menu-height', 700);
    resetKeys(ctx, ['menu-height']);
    assertEquals(isModified(ctx, ['menu-height']), false);
});

test('friendlyIconName shows a tidy label, never a raw file name', () => {
    assertEquals(friendlyIconName('icon-apps-symbolic'), 'Spawn (default)');
    assertEquals(friendlyIconName('icon-apps-symbolic.svg'), 'Spawn (default)');
    assertEquals(friendlyIconName('icon-heart-symbolic'), 'Heart');
    assertEquals(friendlyIconName('distro-fedora.svg'), 'Fedora');
    assertEquals(friendlyIconName('start-here-symbolic.svg'), 'Start here');
    assertEquals(friendlyIconName('/home/me/Pictures/logo.png'), 'logo.png');
});

test('shortcut dialog: keyboard can confirm and navigate', () => {
    const C = Gdk.ModifierType.CONTROL_MASK, A = Gdk.ModifierType.ALT_MASK, S = Gdk.ModifierType.SHIFT_MASK,
        W = Gdk.ModifierType.SUPER_MASK;
    const rows = [
        [Gdk.KEY_Escape, 0, false, false, 'cancel'],
        [Gdk.KEY_BackSpace, 0, true, false, 'clear'],
        [Gdk.KEY_Tab, 0, true, false, 'pass'],
        [Gdk.KEY_ISO_Left_Tab, S, true, false, 'pass'],
        [Gdk.KEY_Tab, C, false, false, 'pass'],
        [Gdk.KEY_Return, 0, true, false, 'confirm'],
        [Gdk.KEY_KP_Enter, 0, true, false, 'confirm'],
        [Gdk.KEY_space, 0, true, false, 'confirm'],
        [Gdk.KEY_Return, 0, false, false, 'warn'],
        [Gdk.KEY_Return, 0, true, true, 'pass'],
        [Gdk.KEY_space, 0, true, true, 'pass'],
        [Gdk.KEY_k, C | A, false, false, 'capture', Gtk.accelerator_name(Gdk.KEY_k, C | A)],
        [Gdk.KEY_K, C | A | S, false, false, 'capture', Gtk.accelerator_name(Gdk.KEY_k, C | A | S)],
        [Gdk.KEY_Return, C, true, false, 'capture', '<Control>Return'],
        [Gdk.KEY_space, W, true, false, 'capture', '<Super>space'],
        [Gdk.KEY_F5, 0, false, false, 'capture', 'F5'],
        [Gdk.KEY_a, 0, false, false, 'warn'],
        [Gdk.KEY_a, S, false, false, 'warn'],
        [Gdk.KEY_Control_L, C, false, false, 'ignore'],
    ];
    for (const [keyval, mask, pending, other, kind, accel] of rows) {
        const r = keyAction(keyval, mask, pending, other);
        assertEquals(r.kind, kind, `key ${keyval} mask ${mask}`);
        if (accel !== undefined)
            assertEquals(r.accel, accel, `accel for key ${keyval} mask ${mask}`);
    }
});

test('spinBounds uses the schema range for ranged keys and the caller\'s bounds otherwise', () => {
    const {prefs} = fixture();
    assertEquals(spinBounds(prefs.raw, 'max-search-results', 1, 20), [1, 50]);
    assertEquals(spinBounds(prefs.raw, 'menu-button-icon-size', 14, 64), [8, 64]);
    assertEquals(spinBounds(prefs.raw, 'menu-button-padding', -1, 25), [-1, 64]);
    assertEquals(spinBounds(prefs.raw, 'icon-size-apps', -1, 64), [-1, 128]);
    assertEquals(spinBounds(prefs.raw, 'menu-button-position-offset', 0, 20), [0, 20]);
    assertEquals(spinBounds(prefs.raw, 'menu-arrow-rise', 0, 50), [0, 50]);
    assertEquals(spinBounds(prefs.raw, 'no-such-key', 3, 7), [3, 7]);
});

test('spin rows show a valid stored value above the call site\'s bounds and never overwrite an external write', () => {
    if (!HAVE_DISPLAY) {
        print('  skipped: no display (run under xvfb-run)');
        return;
    }
    Adw.init();
    const {prefs, shell} = fixture();
    const ctx = {settings: prefs, window: new Adw.PreferencesWindow()};
    prefs.raw.set_int('max-search-results', 30);
    const row = spinRow(ctx, 'max-search-results', 'R', 1, 20);
    assertEquals(row.value, 30);
    row.get_adjustment().set_value(29);
    assertEquals(shell.get_int('max-search-results'), 29);

    prefs.set('menu-button-border-radius', [true, 10]);
    optionalSpinRow(ctx, 'menu-button-border-radius', 'R', 0, 25);
    shell.set_value('menu-button-border-radius', new GLib.Variant('(bi)', [true, 40]));
    assertEquals(prefs.get('menu-button-border-radius'), [true, 40]);
});

test('visiting a sub-page twice leaves only the latest visit\'s watchers connected', () => {
    if (!HAVE_DISPLAY) {
        print('  skipped: no display (run under xvfb-run)');
        return;
    }
    Adw.init();
    const {prefs} = fixture();
    const ctx = {settings: prefs, window: Object.assign(new Adw.PreferencesWindow(), {push_subpage() {}})};
    let count = 0;
    const row = subpageRow(ctx, {title: 'T', build: () => {
        const g = new Adw.PreferencesGroup();
        watch(ctx, g, ['menu-height'], () => count++);
        return [g];
    }});
    row.emit('activated');
    row.emit('activated');
    prefs.set('menu-height', 777);
    assertEquals(count, 1);
});

test('an entry list inside a sub-page is released when the page is opened again', () => {
    if (!HAVE_DISPLAY) {
        print('  skipped: no display (run under xvfb-run)');
        return;
    }
    Adw.init();
    const {prefs} = fixture();
    const ctx = {settings: prefs, window: Object.assign(new Adw.PreferencesWindow(), {push_subpage() {}})};
    let builds = 0;
    const row = subpageRow(ctx, {title: 'T', build: () => {
        const g = createEntryList(ctx, {
            title: 'L', kind: 'context',
            source: {get: () => { builds++; return prefs.get('context-menu-items'); }, set: v => prefs.set('context-menu-items', v), keys: ['context-menu-items']},
        });
        return [g];
    }});
    row.emit('activated');
    row.emit('activated');
    builds = 0;
    prefs.set('context-menu-items', [{id: 'Spawn_Settings'}]);
    // Only the latest visit's list still rebuilds (once per change; a leaked first list would double it).
    const afterOne = builds;
    row.emit('activated');
    row.emit('activated');
    builds = 0;
    prefs.set('context-menu-items', []);
    assertEquals(builds, afterOne, 'a popped sub-page\'s list is still listening');
});

/** A test that needs real widgets; `fn` gets the fixture plus a context for them, whose window collects the toasts. */
function widgetTest(name, fn, makeFixture = fixture) {
    test(name, () => {
        if (!HAVE_DISPLAY) {
            print('  skipped: no display (run under xvfb-run)');
            return;
        }
        Adw.init();
        const toasts = [];
        const window = new Adw.PreferencesWindow();
        window.add_toast = t => toasts.push(t);
        const f = makeFixture();
        const ctx = {
            settings: f.prefs, window, extensionDir: GLib.build_filenamev([here, '..', 'build']), metadata: {url: 'https://example.org'}, previous: new PreviousSettings(),
        };
        fn({...f, toasts, window, ctx});
        window.destroy();
    });
}

function* descendants(widget) {
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
        yield child;
        yield* descendants(child);
    }
}
const find = (widget, type, match = () => true) => [...descendants(widget)].filter(w => w instanceof type && match(w));
const button = (widget, tooltip, nth = 0) => find(widget, Gtk.Button, b => b.tooltip_text === tooltip)[nth];
const undo = t => t.emit('button-clicked');

/** The sub-pages behind the rows with a chevron, and the ones behind those. */
function subpages(window, widget) {
    const pages = [];
    for (const row of find(widget, Adw.ActionRow, r => r.title !== 'Manage presets' && find(r, Gtk.Image, i => i.icon_name === 'go-next-symbolic').length > 0)) {
        let opened = null;
        window.push_subpage = page => { opened = page; };
        row.emit('activated');
        assertEquals(opened?.title, row.title); // an exception in the handler is only logged: the page is then missing
        pages.push(opened, ...subpages(window, opened));
    }
    return pages;
}

/** Puts a row or a group on screen: GTK writes the text of a number row only then. */
function show(window, row) {
    const page = new Adw.PreferencesPage();
    const group = row instanceof Adw.PreferencesGroup ? row : new Adw.PreferencesGroup();
    if (group !== row)
        group.add(row);
    page.add(group);
    window.add(page);
    window.present();
    sleep(100);
}

widgetTest('the grid icon size row shows the size the menu uses and stores only what the user chooses', ({ctx, prefs, shell, window}) => {
    const row = gridIconRow(ctx);
    show(window, row);
    assertEquals(row.text, 'Default');
    for (const [stored, shown] of [[300, '128'], [4, '16'], [0, 'Default'], [48, '48']]) {
        shell.set_value('icon-size-grid', new GLib.Variant('a{si}', {size: stored, width: 90}));
        assertEquals(row.text, shown, `stored ${stored}`);
        assertEquals(prefs.get('icon-size-grid').size, stored, 'the stored size is left alone');
    }
    row.set_value(49);
    assertEquals(prefs.get('icon-size-grid'), {size: 49, width: 90});
    // between "Default" (-1) and the smallest size (16) there is nothing to choose
    shell.reset('icon-size-grid');
    row.set_value(0);
    assertEquals([row.text, prefs.get('icon-size-grid').size], ['16', 16]);
    row.set_value(15);
    assertEquals([row.text, prefs.get('icon-size-grid').size], ['Default', -1]);
    row.set_value(48);
    row.set_value(15); // typed, not one step down
    assertEquals([row.text, prefs.get('icon-size-grid').size], ['16', 16]);
});

test('typedNumber reads the words of a number row, numbers within its range, and nothing else', () => {
    const words = [{value: -1, label: 'Default'}, {value: 0, label: 'Hidden'}];
    const read = text => typedNumber(text, -1, 128, words);
    assertEquals(['Default', ' hidden ', '48', '900', '-7', '12.4', '16 px', '', 'big'].map(read), [-1, 0, 48, 128, -1, 12, 16, null, null]);
});

test('typedNumber knows the digits of every script, groups of three and units', () => {
    const read = texts => texts.map(t => typedNumber(t, 360, 1600));
    assertEquals(read(['٧٠٠', '۷۰۰', '७००', '７００', '\u{1d7d5}00']), [700, 700, 700, 700, 700]);
    assertEquals(read(['1,000', '1.000', '1 000', '1\u00a0000', '1\u202f000', '1’000', '١٬٠٠٠', '1,000.2', '1 000 px']), Array(9).fill(1000));
    assertEquals(read(['700.000', '700,2', '700٫2', '+700', '7e2', '0x2bc', '700px', '700 pt', '700 px wide']), Array(9).fill(700));
    assertEquals(read(['1,000,000', '-5', '\u22125']), [1600, 360, 360]);
    assertEquals(read(['7oo', '12 13', '1 000 x 700', '-', '.', 'e3', '%', '0x', 'Infinity', 'NaN']), Array(10).fill(null));
    assertEquals([typedNumber('3.000', 0, 5), typedNumber('3,000', 0, 5), typedNumber('.5', 0, 5)], [3, 3, 1]);
});

widgetTest('a number row takes a number in other digits or with a thousands separator, and nothing that is half a number', ({ctx, prefs, window}) => {
    const row = spinRow(ctx, 'menu-height', 'Menu height', 360, 1600);
    show(window, row);
    for (const [text, stored] of [['٧٠٠', 700], ['۷۱۰', 710], ['७२०', 720], ['1,000', 1000], ['1 100', 1100], ['12 13', 1100], ['7oo', 1100]]) {
        row.set_text(text);
        row.update();
        assertEquals([row.text, prefs.get('menu-height')], [String(stored), stored], text);
    }
});

widgetTest('leaving a number row that shows a word changes nothing; a typed word or number is taken', ({ctx, prefs, window}) => {
    const leave = widget => widget.update(); // what GTK does with the text when the focus leaves the row
    const key = 'icon-size-shortcuts';
    const row = spinRow(ctx, key, 'Shortcut icons', -1, 128, {special: [{value: -1, label: 'Default'}, {value: 0, label: 'Hidden'}]});
    show(window, row);
    assertEquals(row.text, 'Default');
    leave(row);
    assertEquals([row.text, prefs.raw.get_user_value(key)], ['Default', null]);
    for (const [typed, text, stored] of [['hidden', 'Hidden', 0], ['40', '40', 40], ['nonsense', '40', 40], ['999', '128', 128], ['default', 'Default', -1]]) {
        row.set_text(typed);
        leave(row);
        assertEquals([row.text, prefs.get(key)], [text, stored], `typed "${typed}"`);
    }
});

widgetTest('up from "Default", "Hidden" or "Menu font" is a usual small size, down from there is the word again', ({ctx, prefs, window}) => {
    const press = (row, steps) => steps.map(by => {
        row.set_value(row.value + by);
        return row.value;
    });
    const numbers = (page, title) => new Map(find(subpages(window, page).find(p => p.title === title), Adw.SpinRow).map(row => [row.title, row]));
    const icons = numbers(PAGES.Appearance(ctx), 'Icons');
    const runner = numbers(PAGES.General(ctx), 'Runner');
    for (const title of ['App list icons', 'Power button icons', 'Search and Back / All Apps icons'])
        assertEquals(press(icons.get(title), [1, 1, -1, -1, -1]), [16, 17, 16, -1, -1], title);
    for (const title of ['Shortcut icons', 'Category icons'])
        assertEquals(press(icons.get(title), [1, 1, 1, -1, -1, -1]), [0, 16, 17, 16, 0, -1], title);
    assertEquals(press(icons.get('Icon size'), [1, 1, -1, -1]), [16, 17, 16, -1]);
    assertEquals(press(runner.get('Font size'), [1, 1, -1, -1]), [8, 9, 8, 0]);
    assertEquals(press(icons.get('App list icons'), [10, -10]), [16, -1], 'Page Up and Page Down');
    // a smaller size from elsewhere is left alone, and changed in the usual steps
    prefs.set('icon-size-apps', 5);
    assertEquals(press(icons.get('App list icons'), [0, 1, -1, -5]), [5, 6, 5, -1]);
});

widgetTest('a font size of 0 is shown as "Theme default", and the buttons lead there and back', ({ctx, prefs, window}) => {
    prefs.set('menu-font-size', 0);
    prefs.set('override-menu-theme', true);
    const page = PAGES.Appearance(ctx);
    window.add(page);
    window.present();
    sleep(100);
    const row = find(page, Adw.SpinRow, r => r.title === 'Font size')[0];
    const press = by => {
        row.set_value(row.value + by);
        return [row.text, prefs.get('menu-font-size')];
    };
    assertEquals([row.text, prefs.get('menu-font-size')], ['Theme default', 0]);
    assertEquals([1, 1, -1, -1, -1].map(press), [['8', 8], ['9', 9], ['8', 8], ['Theme default', 0], ['Theme default', 0]]);
    prefs.set('menu-font-size', 7); // the menu goes down to 6
    assertEquals([-1, -1, 1].map(press), [['6', 6], ['Theme default', 0], ['8', 8]]);
});

widgetTest('a number row keeps its value when the text in it is no number', ({ctx, prefs, window}) => {
    prefs.set('override-menu-theme', true);
    const stored = () => prefs.raw.settings_schema.list_keys().map(key => [key, prefs.raw.get_user_value(key)?.print(false)]);
    const pages = Object.values(PAGES).flatMap(create => {
        const page = create(ctx);
        return [page, ...subpages(window, page)];
    });
    const rows = pages.flatMap(page => find(page, Adw.SpinRow));
    assert(rows.length > 20, `${rows.length} rows`);
    const before = stored();
    for (const row of rows) {
        const {value} = row;
        row.set_value(value); // GTK writes the text of a row that is not on screen only when its value is set
        row.emit('output');
        const {text} = row;
        for (const typed of ['', '  ', 'abc', 'px 12', '-', 'nan', 'inf']) {
            row.set_text(typed);
            row.update(); // what GTK does when the focus leaves the row
            assertEquals([row.value, row.text], [value, text], `${row.title}: typed "${typed}"`);
        }
    }
    assertEquals(stored(), before);
});

widgetTest('any size can be typed, also one the + button skips', ({ctx, prefs, window}) => {
    const row = spinRow(ctx, 'icon-size-shortcuts', 'Shortcut icons', -1, 128, {special: [{value: -1, label: 'Default'}, {value: 0, label: 'Hidden'}], first: 16});
    show(window, row);
    for (const [typed, stored] of [['0', 0], ['1', 1], ['Default', -1], ['9', 9], ['12 px', 12], ['14.6', 15], ['16', 16], ['15', 15]]) {
        row.set_text(typed);
        row.update();
        assertEquals([prefs.get('icon-size-shortcuts'), row.value], [stored, stored], `typed ${typed}`);
    }
    row.set_value(14); // the - button
    assertEquals([row.text, prefs.get('icon-size-shortcuts')], ['14', 14]);
});

widgetTest('a stored number outside the offered range is shown as the menu uses it, and one press moves one step from it', ({ctx, prefs}) => {
    prefs.raw.set_value('menu-button-border-radius', new GLib.Variant('(bi)', [true, 70]));
    const row = optionalSpinRow(ctx, 'menu-button-border-radius', 'Corner radius', 0, 25, {min: 0, max: 100}, 'Radius');
    const [spin] = find(row, Adw.SpinRow);
    assertEquals([spin.value, row.subtitle], [70, '70 px']);
    spin.set_value(69);
    assertEquals(prefs.get('menu-button-border-radius'), [true, 69]);
    prefs.raw.set_value('menu-button-border-radius', new GLib.Variant('(bi)', [true, -9])); // the menu takes it for 0
    assertEquals([spin.value, row.subtitle], [0, '0 px']);
    assertEquals(prefs.get('menu-button-border-radius'), [true, -9], 'showing it does not store it');
});

widgetTest('a colour row shows the colour in use when the stored text is not a colour', ({ctx, prefs}) => {
    const shown = row => find(row, Gtk.ColorDialogButton)[0].get_rgba().to_string();
    prefs.raw.set_string('menu-border-color', 'rgba(60,60');
    const border = colorRow(ctx, 'menu-border-color', 'Border');
    assertEquals(shown(border), 'rgb(60,60,60)');
    prefs.raw.set_string('menu-border-color', '#00ff00');
    assertEquals(shown(border), 'rgb(0,255,0)');
    prefs.raw.set_value('menu-button-bg-color', new GLib.Variant('(bs)', [true, 'nonsense']));
    const button = optionalColorRow(ctx, 'menu-button-bg-color', 'Background');
    assertEquals(button.subtitle, 'Theme default: the stored text is not a colour');
});

widgetTest('a toast in a dialog is shown in the dialog; an Undo still on offer moves to the window when the dialog closes', ({ctx, toasts}) => {
    const open = () => {
        const dialog = new Adw.Dialog();
        const inner = dialogContext(ctx, dialog, new Gtk.Label());
        const shown = [];
        dialog.get_child().add_toast = t => shown.push(t);
        return {dialog, inner, shown};
    };
    let undone = 0;
    const one = open();
    toast(one.inner, 'Removed “A”', () => undone++);
    toast(one.inner, 'Removed “B”', () => (undone += 10));
    assertEquals([one.shown.length, toasts.length], [2, 0]);
    one.dialog.emit('closed');
    assertEquals(toasts.map(t => t.title), ['Removed “A”', 'Removed “B”']);
    undo(toasts[1]);
    assertEquals(undone, 10);

    const two = open();
    toast(two.inner, 'Removed “C”', () => undone++);
    toast(two.inner, 'Already in the list');
    two.shown[0].emit('dismissed'); // its time was up, or it was used
    two.dialog.emit('closed');
    assertEquals(toasts.length, 2, 'nothing left to offer');
});

const listOf = (ctx, key, kind) => createEntryList(ctx, {title: 'L', kind, source: {get: () => ctx.settings.get(key), set: v => ctx.settings.set(key, v), keys: [key]}});

widgetTest('a list row removes its own entry, and Undo puts it back, even when another entry equals it', ({ctx, prefs, toasts}) => {
    const spacer = {id: 'Spawn_Spacer', name: 'Spacer'};
    const editor = {id: 'gedit', name: 'Editor'};
    prefs.set('application-shortcuts', [spacer, editor, spacer]);
    const list = listOf(ctx, 'application-shortcuts', 'application');
    button(list, 'Remove', 2).emit('clicked');
    assertEquals(prefs.get('application-shortcuts'), [spacer, editor]);
    undo(toasts.at(-1));
    assertEquals(prefs.get('application-shortcuts'), [spacer, editor, spacer]);

    // two names for one command: the second row is the second entry
    const files = {id: 'nautilus', name: 'Files'};
    const home = {id: 'nautilus', name: 'Home'};
    prefs.set('application-shortcuts', [files, home]);
    button(list, 'Remove', 1).emit('clicked');
    assertEquals(prefs.get('application-shortcuts'), [files]);
    undo(toasts.at(-1));
    undo(toasts.at(-1)); // a second time adds nothing
    assertEquals(prefs.get('application-shortcuts'), [files, home]);
});

widgetTest('Undo of a deleted folder brings back its apps, without the ones pinned elsewhere since', ({ctx, prefs, toasts, window}) => {
    const id = '3c2219f1-a114-4e2e-a06c-51fdefa91991';
    prefs.set('pinned-apps', [{id, name: 'Games', isFolder: 'true'}, {id: 'b.desktop'}]);
    prefs.folder(id).name = 'Games';
    prefs.folder(id).pinnedApps = [{id: 'chess.desktop'}, {id: 'mines.desktop'}];
    window.present();
    const list = listOf(ctx, 'pinned-apps', 'pinned');
    button(list, 'Remove', 0).emit('clicked');
    sleep(100);
    window.get_visible_dialog().emit('response', 'ok');
    assertEquals([prefs.get('pinned-apps'), prefs.folder(id).pinnedApps], [[{id: 'b.desktop'}], []]);
    prefs.set('pinned-apps', [{id: 'b.desktop'}, {id: 'mines.desktop'}]);
    undo(toasts.at(-1));
    assertEquals(prefs.get('pinned-apps').map(e => e.id), [id, 'b.desktop', 'mines.desktop']);
    assertEquals([prefs.folder(id).name, prefs.folder(id).pinnedApps], ['Games', [{id: 'chess.desktop'}]]);
});

widgetTest('the folder editor closes when the menu deletes its folder, and never writes to a folder that is gone', ({ctx, prefs, shell, window}) => {
    const id = '7d610436-4b17-46cf-99db-97578edac1c1';
    prefs.set('pinned-apps', [{id, name: 'Internet', isFolder: 'true'}]);
    prefs.folder(id).pinnedApps = [{id: 'a.desktop'}, {id: 'b.desktop'}];
    window.present();
    openFolderEditor(ctx, id, 'Internet');
    sleep(100);
    const dialog = window.get_visible_dialog();
    assertEquals(dialog.title, 'Internet');
    const remove = button(dialog, 'Remove', 0);
    prefs.deleteFolder(id);
    shell.set_value('pinned-apps', new GLib.Variant('aa{ss}', []));
    waitFor(() => !window.get_visible_dialog());
    assertEquals(window.get_visible_dialog(), null);
    remove.emit('clicked');
    assertEquals(prefs.folder(id).raw.get_user_value('pinned-apps'), null);
});

widgetTest('after a reset the previous settings can be brought back once the toast has gone', ({ctx, prefs, toasts, window}) => {
    const id = '7d610436-4b17-46cf-99db-97578edac1c1';
    prefs.set('menu-height', 700);
    prefs.set('pinned-apps', [{id, name: 'Internet', isFolder: 'true'}]);
    prefs.folder(id).pinnedApps = [{id: 'a.desktop'}];
    const group = backupGroup(ctx);
    show(window, group);
    const back = find(group, Adw.ActionRow, r => r.title === 'Bring back previous settings')[0];
    assertEquals(back.visible, false, 'nothing to bring back yet');

    find(group, Gtk.Button, b => b.label === 'Reset…')[0].emit('clicked');
    window.get_visible_dialog().emit('response', 'reset');
    assertEquals([prefs.get('menu-height'), prefs.raw.get_user_value('menu-height')], [prefs.getDefault('menu-height'), null]);
    assertEquals([back.visible, back.subtitle], [true, 'As they were before the reset; kept until you close Settings']);
    toasts[0].emit('dismissed');

    find(back, Gtk.Button)[0].emit('clicked');
    assertEquals([prefs.get('menu-height'), prefs.get('pinned-apps')[0].id, prefs.folder(id).pinnedApps[0].id], [700, id, 'a.desktop']);
    assertEquals(back.visible, false);
    assertEquals(toasts.map(t => t.title), ['All settings reset', 'Previous settings brought back']);
    undo(toasts[0]); // too late: that way back was used
    prefs.set('menu-height', 640);
    assertEquals([prefs.get('menu-height'), toasts.length], [640, 2]);
});

widgetTest('the question before a restore opens at its top however long it is, and the keyboard reaches every command', ({ctx, prefs, window}) => {
    const list = Array.from({length: 60}, (_, i) => `{'id': 'tool-${i} --flag'}`).join(', ');
    const {plan} = parseBackup(JSON.stringify({format: 'spawn-settings', version: 1, settings: {'application-shortcuts': `[${list}]`}, folders: {}}), prefs);
    window.present();
    confirmRestore(ctx, plan, () => undefined);
    const dialog = window.get_visible_dialog();
    const [title, ...rows] = find(dialog, Gtk.ListBoxRow);
    assertEquals([title.title, rows.length], ['Adds commands to the menu', 60]);
    const scroll = title.get_ancestor(Gtk.ScrolledWindow);
    waitFor(() => scroll.vadjustment.upper > 2 * scroll.vadjustment.page_size && scroll.get_height() > 0);
    sleep(300); // long enough for GTK to scroll to something that has the focus
    assertEquals([scroll.vadjustment.value, scroll.vadjustment.upper > 2 * scroll.vadjustment.page_size], [0, true]);
    for (const row of [rows[59], rows[30], rows[0]]) {
        const inSight = () => {
            const [, bounds] = row.compute_bounds(scroll);
            return bounds.get_y() >= 0 && bounds.get_y() + bounds.get_height() <= scroll.get_height();
        };
        row.grab_focus(); // as the arrow keys do
        waitFor(inSight);
        assert(inSight(), `${find(row, Gtk.Label)[0].label} is out of sight`);
    }
});

widgetTest('a whole reset names what is locked', ({ctx, prefs, toasts, window}) => {
    prefs.set('left-panel-width', 500);
    const group = backupGroup(ctx);
    show(window, group);
    find(group, Gtk.Button, b => b.label === 'Reset…')[0].emit('clicked');
    const dialog = window.get_visible_dialog();
    assertEquals(find(dialog, Adw.ActionRow).map(r => [r.title, r.subtitle]), [['Not changed', 'Menu height in px\nLocked on this computer.']]);
    dialog.emit('response', 'reset');
    assertEquals([prefs.get('menu-height'), prefs.get('left-panel-width')], [700, prefs.getDefault('left-panel-width')]);
    assertEquals(toasts.map(t => t.title), ['Settings reset, except the locked ones']);
}, () => lockedFixture(['menu-height'], {'menu-height': '700'}));

test('an import reports what is locked, and leaves the folders of a locked pinned list alone', () => {
    const {prefs} = lockedFixture(['menu-height', 'pinned-apps'], {'pinned-apps': "[{'id': 'f1', 'name': 'Work', 'isFolder': 'true'}]"});
    prefs.folder('f1').pinnedApps = [{id: 'a.desktop'}];
    const result = applyMigration(planOf([['menu-height', 800], ['pinned-apps', prefs.getDefault('pinned-apps'), false], ['left-panel-width', 500]]), prefs);
    assertEquals([result.written, result.reset, result.failed], [1, 0, ['menu-height', 'pinned-apps']]);
    assertEquals(prefs.folder('f1').pinnedApps, [{id: 'a.desktop'}]);
});

widgetTest('a fixed-order toggle list follows that order, shows each item once, has no arrows and keeps the stored order', ({ctx, prefs}) => {
    const stored = [[3, true], [99, true], [3, true], [1, true], [0, false]];
    prefs.set('power-options', stored);
    const spec = {
        key: 'power-options', title: 'T', description: '', items: [[0, 'Power Off', 'a'], [1, 'Restart', 'a'], [3, 'Lock', 'a'], [8, 'Firmware', 'a']],
        fallbackIcon: 'a', resetKeys: ['power-options'], resetMessage: '',
    };
    const rows = g => find(g, Adw.ActionRow).map(r => [r.title, find(r, Gtk.Switch)[0].active]);
    const fixed = toggleListGroup(ctx, {...spec, fixedOrder: [3, 1, 8, 0]});
    assertEquals(rows(fixed), [['Lock', true], ['Restart', true], ['Firmware', false], ['Power Off', false]]);
    assertEquals([button(fixed, 'Move up'), button(fixed, 'Move down')], [undefined, undefined]);
    find(fixed, Gtk.Switch)[3].set_active(true);
    assertEquals(prefs.get('power-options'), [[3, true], [1, true], [0, true], [8, false], [99, true]]);

    const movable = toggleListGroup(ctx, spec);
    assertEquals(rows(movable).map(([title]) => title), ['Lock', 'Restart', 'Power Off', 'Firmware']);
    button(movable, 'Move down', 0).emit('clicked');
    assertEquals(prefs.get('power-options').slice(0, 2), [[1, true], [3, true]]);
});

/** Like fixture(), with `keys` locked the way an administrator does it (the key file backend reads locks from a folder); `values` are theirs. */
function lockedFixture(keys, values = {}) {
    const dir = `${tmp}/${GLib.uuid_string_random()}`;
    GLib.mkdir_with_parents(dir, 0o700);
    GLib.file_set_contents(`${dir}/defaults`, [`[${PATH.slice(1, -1)}]`, ...Object.entries(values).map(([key, value]) => `${key}=${value}`), ''].join('\n'));
    GLib.file_set_contents(`${dir}/locks`, keys.map(key => `${PATH}${key}\n`).join(''));
    const KeyfileBackend = Gio.keyfile_settings_backend_new(`${dir}/unused`, '/', null).constructor;
    const backend = new KeyfileBackend({filename: `${dir}/user`, root_path: '/', defaults_dir: dir});
    return {prefs: new SpawnSettings(Gio.Settings.new_full(source.lookup(SCHEMA_ID, true), backend, PATH), source)};
}

widgetTest('the power button style of the Grid menu shows the style in use, also one that only the Classic menu has', ({ctx, prefs, shell, window}) => {
    prefs.set('layout-style', 'Grid');
    prefs.set('power-display-style', 'Menu');
    window.add(PAGES.Menu(ctx));
    window.present();
    const row = find(window, Adw.ComboRow, r => r.title === 'Show power buttons as' && r.visible)[0];
    const shown = () => row.selected_item.string;
    assertEquals(shown(), 'A single power menu');
    shell.set_string('power-display-style', 'In_Line'); // the Grid menu shows buttons for it
    assertEquals([shown(), prefs.get('power-display-style')], ['Buttons', 'In_Line']);
    row.selected = 1;
    assertEquals(prefs.get('power-display-style'), 'Menu');
});

const LOCKED = ['menu-height', 'hide-activities-button', 'layout-style', 'menu-border-color', 'menu-button-bg-color', 'menu-button-border-width',
    'application-shortcuts', 'power-options', 'icon-size-grid'];
widgetTest('a row whose setting is locked by an administrator cannot be used', ({ctx, prefs}) => {
    const rows = {
        'menu-height': spinRow(ctx, 'menu-height', 'R', 1, 2),
        'hide-activities-button': switchRow(ctx, 'hide-activities-button', 'R'),
        'layout-style': enumRow(ctx, 'layout-style', 'R', [['Classic', 'C'], ['Grid', 'G']]),
        'menu-border-color': colorRow(ctx, 'menu-border-color', 'R'),
        'menu-button-bg-color': optionalColorRow(ctx, 'menu-button-bg-color', 'R'),
        'menu-button-border-width': optionalSpinRow(ctx, 'menu-button-border-width', 'R', 0, 5),
        'application-shortcuts': listOf(ctx, 'application-shortcuts', 'application'),
        'power-options': find(toggleListGroup(ctx, {key: 'power-options', title: 'T', description: '', items: [[0, 'Power Off', 'a']], fallbackIcon: 'a', resetKeys: [], resetMessage: ''}), Adw.ActionRow)[0],
        'icon-size-grid': gridIconRow(ctx),
    };
    for (const key of LOCKED) {
        assertEquals(prefs.raw.is_writable(key), false, key);
        assertEquals(rows[key].sensitive, false, key);
    }
    assertEquals(spinRow(ctx, 'left-panel-width', 'R', 1, 2).sensitive, true, 'others stay usable');
}, () => lockedFixture(LOCKED));

widgetTest('a lock on either of the two settings behind "Show descriptions" greys it out', ({ctx}) => {
    assertEquals(find(PAGES.Menu(ctx), Adw.SwitchRow, r => r.title === 'Show descriptions').map(r => r.sensitive), [false]);
}, () => lockedFixture(['show-search-result-details']));

widgetTest('a preset with a locked setting is not applied in part, and the chooser goes back to what is in use', ({ctx, prefs, toasts, window}) => {
    const group = createPresetsGroup(ctx);
    show(window, group);
    const combo = find(group, Adw.ComboRow)[0];
    const before = [combo.selected, prefs.get('menu-background-color')];
    combo.selected = 2;
    waitFor(() => combo.selected === before[0]);
    assertEquals(toasts.map(t => t.title), ['Could not apply “Simply Dark”: some of its settings are locked on this computer']);
    assertEquals([combo.selected, prefs.get('menu-background-color')], before);
}, () => lockedFixture(['menu-font-size'], {'menu-font-size': '9'}));

widgetTest('with every setting locked, no control in the window can be used to change one', ({ctx, prefs, window}) => {
    const pages = Object.values(PAGES).flatMap(create => {
        const page = create(ctx);
        return [page, ...subpages(window, page)];
    });
    const controls = [Adw.SwitchRow, Adw.SpinRow, Adw.ComboRow, Adw.EntryRow, Gtk.Switch, Gtk.CheckButton, Gtk.ToggleButton, Gtk.ColorDialogButton]
        .flatMap(type => pages.flatMap(page => find(page, type)));
    const actions = pages.flatMap(page => find(page, Gtk.Button, b => ['Edit', 'Remove', 'Move up', 'Move down'].includes(b.tooltip_text)));
    assert(controls.length > 80 && actions.length > 8, `${controls.length} controls, ${actions.length} list buttons`);
    const titleOf = widget => widget.title || widget.tooltip_text || widget.get_ancestor(Adw.PreferencesRow)?.title;
    assertEquals([...controls, ...actions].filter(w => w.is_sensitive()).map(titleOf), []);
    assertEquals(prefs.raw.settings_schema.list_keys().filter(key => prefs.raw.is_writable(key)), []);
}, () => lockedFixture(source.lookup(SCHEMA_ID, true).list_keys(), {
    'pinned-apps': "[{'id': 'a.desktop'}, {'id': 'f1', 'name': 'F', 'isFolder': 'true'}, {'id': 'b.desktop'}]",
    'hidden-apps': "['a.desktop']",
    'spawn-hotkey': "['<Super>a']",
    'override-menu-theme': 'true',
    'menu-button-fg-color': "(true, 'red')",
    'menu-button-border-radius': '(true, 4)',
}));

widgetTest('every page of the settings window and every sub-page can be built, whatever is stored', ({ctx, prefs, window}) => {
    const visitAll = () => Object.values(PAGES).reduce((count, create) => count + subpages(window, create(ctx)).length, 0);
    const count = visitAll();
    assert(count >= 10, `${count} sub-pages`);
    // what a user of every feature has, plus values no version of Spawn would store
    prefs.set('spawn-hotkey', ['<Super>a', 'garbage']);
    prefs.set('runner-hotkey', ['<Super>r']);
    prefs.set('hidden-apps', ['gone.desktop', '']);
    prefs.set('pinned-apps', [{id: 'a.desktop'}, {id: 'f1', name: 'F', isFolder: 'true'}, {id: 'not/an/id', isFolder: 'true'}, {id: 'gone.desktop', name: '<b>'}]);
    prefs.set('application-shortcuts', [{id: 'Spawn_Separator'}, {id: 'Spawn_Separator'}, {id: '/bin/sh -c x', name: 'a & b'}]);
    prefs.set('power-options', [[99, true], [0, true], [0, false]]);
    prefs.set('arcmenu-extra-categories-links', [[-1, true]]);
    prefs.set('icon-size-grid', {});
    prefs.set('menu-themes', [['x'], []]);
    prefs.set('override-menu-theme', true);
    prefs.set('menu-background-color', 'url(x)');
    prefs.set('menu-button-icon', '/nonexistent.svg');
    prefs.set('menu-button-appearance', 'None');
    prefs.set('layout-style', 'Grid');
    assertEquals(visitAll(), count);
});

const probeOf = (ids, browser = null) => ({has: id => ids.includes(id), defaultBrowser: () => browser});

test('the layout pictures write the setting, follow it, and one of them is always chosen', () => {
    if (!HAVE_DISPLAY) {
        print('  skipped: no display (run under xvfb-run)');
        return;
    }
    Adw.init();
    const {prefs, shell} = fixture();
    const row = layoutPickerRow({settings: prefs, extensionDir: GLib.build_filenamev([here, '..']), window: new Adw.PreferencesWindow()});
    const buttons = [];
    for (let c = row.get_child().get_first_child(); c; c = c.get_next_sibling())
        buttons.push(c);
    const [classic, grid] = buttons;
    const active = () => buttons.map(b => b.active);
    assertEquals(row.title, 'Menu layout');   // what the window's search finds
    assertEquals(active(), [true, false]);
    assertEquals(shell.get_user_value('layout-style'), null, 'showing the row writes nothing');
    grid.emit('clicked');
    assertEquals(shell.get_string('layout-style'), 'Grid');
    assertEquals(active(), [false, true]);
    grid.emit('clicked');
    assertEquals(active(), [false, true], 'a second click does not switch it off');
    shell.reset('layout-style');
    assertEquals(active(), [true, false], 'an outside change shows');
    assertEquals(classic.active, true);
});

test('first-run pins: default browser first, then Files, editor, Calendar and the terminal that exist', () => {
    const all = ['firefox.desktop', 'org.gnome.Nautilus.desktop', 'org.gnome.TextEditor.desktop', 'org.gnome.Calendar.desktop',
        'org.gnome.Ptyxis.desktop', 'org.gnome.Console.desktop', 'org.gnome.Epiphany.desktop'];
    assertEquals(freshPins(probeOf(all, 'org.gnome.Epiphany.desktop')),
        ['org.gnome.Epiphany.desktop', 'org.gnome.Nautilus.desktop', 'org.gnome.TextEditor.desktop', 'org.gnome.Calendar.desktop', 'org.gnome.Ptyxis.desktop']);
    // an unknown default browser falls back to the Firefox variants; apps that are not installed are skipped
    assertEquals(freshPins(probeOf(['org.mozilla.firefox.desktop', 'org.gnome.Nautilus.desktop', 'org.gnome.Console.desktop'], 'vanished.desktop')),
        ['org.mozilla.firefox.desktop', 'org.gnome.Nautilus.desktop', 'org.gnome.Console.desktop']);
    assertEquals(freshPins(probeOf([])), []);
    // no repeats, and Software / Settings (already in the right-pane shortcuts) are never pinned
    const pins = freshPins(probeOf([...all, 'org.gnome.Software.desktop', 'org.gnome.Settings.desktop'], 'firefox.desktop'));
    assertEquals(new Set(pins).size, pins.length);
    assert(!pins.includes('org.gnome.Software.desktop') && !pins.includes('org.gnome.Settings.desktop'));
});

test('only a profile with no user value at all gets the first-run pins', () => {
    const probe = probeOf(['firefox.desktop', 'org.gnome.Nautilus.desktop']);
    const fresh = fixture();
    assert(isFreshProfile(fresh.prefs));
    assert(seedFreshProfile(fresh.prefs, probe));
    assertEquals(fresh.prefs.get('pinned-apps').map(e => e.id), ['firefox.desktop', 'org.gnome.Nautilus.desktop']);
    // seeded once: the next start finds a user value
    assert(!seedFreshProfile(fresh.prefs, probe));

    // an existing user who never touched pinned apps but has any other value keeps the schema default menu
    const existing = fixture();
    const before = JSON.stringify(existing.prefs.get('pinned-apps'));
    existing.prefs.set('menu-height', 700);
    assert(!isFreshProfile(existing.prefs));
    assert(!seedFreshProfile(existing.prefs, probe));
    assertEquals(JSON.stringify(existing.prefs.get('pinned-apps')), before);

    // nothing installed from the list: nothing is written either
    const bare = fixture();
    assert(!seedFreshProfile(bare.prefs, probeOf([])));
    assert(isFreshProfile(bare.prefs));
});

test('cleanup', () => {
    GLib.spawn_command_line_sync(`rm -rf ${tmp}`);
});

run();
