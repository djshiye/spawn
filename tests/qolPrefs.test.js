// Pure helpers behind the settings-window and search-box wording (no GTK needed).
import {assert, assertEquals, run, test} from './harness.js';

const {findConflict, normaliseAccel, gnomeBindings, tidyAction} = await import('../build/prefs/keyConflicts.js');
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

run();
