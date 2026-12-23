// List entries (build/core/entries.js): what an id typed by the user stands for, and finding an entry again after
// the list has changed.
import {isCommandEntry, locateEntry, pathRuns, targetOf} from '../build/core/entries.js';
import {assertEquals, run, test} from './harness.js';

test('a typed shortcut is a link, a path or a command', () => {
    for (const id of ['https://gnome.org', 'file:///home/me', 'computer:///', 'SMB://nas/share'])
        assertEquals(targetOf(id), 'link', id);
    for (const id of ['/opt/tool', '/opt/tool https://gnome.org', '/home/me/My Music', '~', '~/bin/tool --now'])
        assertEquals(targetOf(id), 'path', id);
    for (const id of ['gnome-calculator', 'xdg-open https://gnome.org', '~me/x', '://', 'FOO=1 foo'])
        assertEquals(targetOf(id), 'command', id);
});

test('a path is run when a program is there, or when it only is a path with arguments behind it', () => {
    assertEquals(pathRuns('/opt/tool', 'program'), true);
    assertEquals(pathRuns('/opt/tool --flag', 'missing'), true);
    assertEquals(pathRuns('/home/me/My Music', 'folder'), false);
    assertEquals(pathRuns('/home/me/My notes.txt', 'file'), false);
    assertEquals(pathRuns('/gone', 'missing'), false); // opening it says what is wrong
});

test('isCommandEntry asks what is at a path', () => {
    const at = {'/opt/tool': 'program', '/home/me': 'folder', '~/bin/tool': 'program'};
    const runs = id => isCommandEntry({id}, false, path => at[path] ?? 'missing');
    for (const id of ['/opt/tool', '/opt/tool --flag', '/opt/tool https://gnome.org', '~/bin/tool', '~/bin/tool -x', 'xdg-open https://gnome.org'])
        assertEquals(runs(id), true, id);
    for (const id of ['/home/me', '/gone', 'https://gnome.org', '~', 'Spawn_Home', 'firefox.desktop'])
        assertEquals(runs(id), false, id);
});

test('locateEntry finds the entry a row was built for, wherever it is now', () => {
    const files = {id: 'nautilus', name: 'Files'};
    const terminal = {id: 'nautilus', name: 'Terminal'}; // the same command under another name
    const spacer = {id: 'Spawn_Spacer', name: 'Spacer'};
    assertEquals(locateEntry([files, terminal], terminal, 1), 1, 'where it was');
    assertEquals(locateEntry([terminal, files], terminal, 1), 0, 'moved');
    assertEquals(locateEntry([spacer, files, spacer], spacer, 2), 2, 'the second of two equal ones');
    assertEquals(locateEntry([files, {...terminal, id: 'kgx', name: 'Console'}], {id: 'kgx', name: 'Old name'}, 0), 1, 'renamed since');
    assertEquals(locateEntry([files, terminal], {id: 'nautilus', name: 'Gone'}, 0), -1, 'two others with its id: neither is it');
    assertEquals(locateEntry([files], spacer, 0), -1, 'removed since');
});

run();
