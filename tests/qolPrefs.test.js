// Pure helpers behind the settings-window and search-box wording (no GTK needed).
import GLib from 'gi://GLib';

import {assert, assertEquals, run, test} from './harness.js';

const {findConflict, normaliseAccel, gnomeBindings, sameAccel, tidyAction} = await import('../build/prefs/keyConflicts.js');
const {statusOf, ExtensionState} = await import('../build/core/extensionState.js');
const {changelogUrl} = await import('../build/core/updateNotice.js');
const {commandHint, firstWord} = await import('../build/prefs/commandCheck.js');
const {searchHintKind} = await import('../build/core/searchHint.js');
const {menuUnreachable} = await import('../build/core/menuReach.js');

test('the search hint names exactly the sources that are switched on', () => {
    assertEquals(searchHintKind(false, false), 'apps');
    assertEquals(searchHintKind(true, false), 'apps-windows');
    assertEquals(searchHintKind(false, true), 'apps-files');
    assertEquals(searchHintKind(true, true), 'apps-windows-files');
});

test('the menu is unreachable when no click on a visible button, no Super key and no shortcut opens it', () => {
    const only = ways => menuUnreachable({appearance: 'None', clicks: ['Menu', 'ContextMenu', 'None'], superKey: false, hotkeys: [], ...ways});
    assert(only({}), 'the button is hidden');
    assert(only({appearance: 'Icon', clicks: ['Runner', 'ContextMenu', 'None']}), 'the button is shown, but no click opens the menu');
    assert(!only({appearance: 'Icon'}));
    assert(!only({appearance: 'Icon', clicks: ['None', 'None', 'Menu']}), 'the middle click does');
    assert(!only({superKey: true}));
    assert(!only({hotkeys: ['<Super>a']}));
});

test('accelerators compare equal however they are spelled', () => {
    assertEquals(normaliseAccel('<Primary><Super>v'), normaliseAccel('<Super><Control>V'));
    assertEquals(normaliseAccel('disabled'), '');
    assertEquals(normaliseAccel(''), '');
    assert(sameAccel('<Primary><Super>v', '<Super><Control>V'));
    assert(!sameAccel('<Super>v', '<Super>b'));
    // two texts that are no shortcuts are only the same when they are spelled the same
    assert(!sameAccel('garbage', 'rubbish') && sameAccel('garbage', 'garbage'));
});

test('findConflict names the GNOME action that already uses a shortcut', () => {
    const bindings = [
        {accel: normaliseAccel('<Super>v'), action: 'Show the notification list'},
        {accel: normaliseAccel('<Super>space'), action: 'Switch to next input source'},
    ];
    assertEquals(findConflict('<Super>V', bindings)?.action, 'Show the notification list');
    assertEquals(findConflict('<Super>r', bindings), null);
    // replacing the shortcut that is already set is not a clash with itself
    assertEquals(findConflict('<Super>v', bindings, '<Super>v'), null);
    assertEquals(findConflict('', bindings), null);
});

test('schema summaries are shortened to the action name', () => {
    assertEquals(tidyAction('Keybinding to toggle the visibility of the notification list'), 'Toggle the visibility of the notification list');
    assertEquals(tidyAction('Switch to next input source'), 'Switch to next input source');
    assertEquals(tidyAction('  Launch terminal '), 'Launch terminal');
});

test('gnomeBindings never throws and every entry is a normalised accelerator', () => {
    for (const b of gnomeBindings()) {
        assert(b.action !== '');
        assertEquals(normaliseAccel(b.accel), b.accel);
    }
});

test('extension state: on, off, error and unknown map to the right banner', () => {
    assertEquals(statusOf(ExtensionState.ACTIVE).kind, 'on');
    assertEquals(statusOf(ExtensionState.INACTIVE).kind, 'off');
    assertEquals(statusOf(ExtensionState.INITIALIZED).kind, 'off');
    assertEquals(statusOf(undefined).kind, 'unknown');
    const failed = statusOf(ExtensionState.ERROR, ' boom ');
    assertEquals(failed.kind, 'error');
    assertEquals(failed.message, 'boom');
    assertEquals(statusOf(ExtensionState.OUT_OF_DATE).kind, 'error');
});

test('What\u2019s New opens the project CHANGELOG', () => {
    assertEquals(changelogUrl('https://github.com/djshiye/spawn'), 'https://github.com/djshiye/spawn/blob/main/CHANGELOG.md');
    assertEquals(changelogUrl('https://github.com/djshiye/spawn/'), 'https://github.com/djshiye/spawn/blob/main/CHANGELOG.md');
});

test('the command hint names a missing program and stays quiet otherwise', () => {
    const home = GLib.get_home_dir();
    const programs = new Set(['gnome-calculator', 'env', '/opt/tool', `${home}/bin/tool`]);
    const paths = new Set([...programs, '/home/me/My Music', '/home/me/notes.txt', home]);
    const look = {find: p => programs.has(p), exists: p => paths.has(p)};
    for (const fine of ['gnome-calculator --help', '', '   ',
        '"unfinished', // quoting not closed yet while typing
        '/opt/tool', '/opt/tool --flag', '~/bin/tool', '~/bin/tool --flag',
        '/home/me/My Music', '/home/me/notes.txt', '~', 'https://gnome.org']) // these are opened
        assertEquals(commandHint(fine, look), null, fine);
    for (const [text, program] of [['foo --bar', 'foo'], ['FOO=1 foo', 'FOO=1']]) // no shell reads the command, so this would not run
        assertEquals(commandHint(text, look), `No program called \u201c${program}\u201d was found`, text);
    for (const text of ['/opt/gone', '/opt/gone --flag', '~/bin/gone', '/run/media/me/My Disk/Photos'])
        assertEquals(commandHint(text, look), `Nothing was found at \u201c${text}\u201d`);
    assertEquals(firstWord('"my prog" -x'), 'my prog');
});

test('the real lookup finds a program on PATH and an absolute path', () => {
    assertEquals(commandHint('sh -c true'), null);
    assertEquals(commandHint('/bin/sh'), null);
    assert(commandHint('definitely-not-a-program-xyz') !== null);
});

run();
