// Pure helpers behind the settings-window and search-box wording (no GTK needed).
import {assert, assertEquals, run, test} from './harness.js';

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

run();
