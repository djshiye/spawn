// Pure helpers behind the settings-window and search-box wording (no GTK needed).
import {assert, assertEquals, run, test} from './harness.js';

const {findConflict, normaliseAccel, gnomeBindings, tidyAction} = await import('../build/prefs/keyConflicts.js');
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

test('the menu is unreachable only when the button is hidden and no Super key or shortcut is left', () => {
    assert(menuUnreachable('None', false, []));
    assert(menuUnreachable('None', false, ['', '  ']));
    assert(!menuUnreachable('None', true, []));
    assert(!menuUnreachable('None', false, ['<Super>a']));
    assert(!menuUnreachable('Icon', false, []));
});

test('accelerators compare equal however they are spelled', () => {
    assertEquals(normaliseAccel('<Primary><Super>v'), normaliseAccel('<Super><Control>V'));
    assertEquals(normaliseAccel('disabled'), '');
    assertEquals(normaliseAccel(''), '');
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
    const known = new Set(['gnome-calculator', 'env']);
    const find = p => known.has(p);
    assertEquals(commandHint('gnome-calculator --help', find), null);
    assertEquals(commandHint('foo --bar', find), 'No program called \u201cfoo\u201d was found');
    assertEquals(commandHint('', find), null);
    assertEquals(commandHint('   ', find), null);
    assertEquals(commandHint('FOO=1 foo', find), null); // env assignment: not guessed
    assertEquals(commandHint('"unfinished', find), null); // quoting not closed yet while typing
    assertEquals(firstWord('"my prog" -x'), 'my prog');
});

test('the real lookup finds a program on PATH and an absolute path', () => {
    assertEquals(commandHint('sh -c true'), null);
    assertEquals(commandHint('/bin/sh'), null);
    assert(commandHint('definitely-not-a-program-xyz') !== null);
});

run();
