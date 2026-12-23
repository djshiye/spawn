// List entries (build/core/entries.js): what an id typed by the user stands for, and finding an entry again after
// the list has changed.
import {clickEffect, locateEntry, startsProgram, targetOf} from '../build/core/entries.js';
import {assertEquals, run, test} from './harness.js';

test('a typed shortcut is a link, a path or a command', () => {
    for (const id of ['https://gnome.org', 'file:///home/me', 'computer:///', 'SMB://nas/share'])
        assertEquals(targetOf(id), 'link', id);
    for (const id of ['/opt/tool', '/opt/tool https://gnome.org', '/home/me/My Music', '~', '~/bin/tool --now'])
        assertEquals(targetOf(id), 'path', id);
    for (const id of ['gnome-calculator', 'xdg-open https://gnome.org', '~me/x', '://', 'FOO=1 foo'])
        assertEquals(targetOf(id), 'command', id);
});

test('a file is a program when it is ELF, a script, or closed to reading', () => {
    const starts = text => startsProgram(Uint8Array.from(text, c => c.charCodeAt(0)));
    assertEquals(['\x7fELF', '#!/bin/sh', '#!', '\x7fEL', 'just text', '%PDF', ''].map(starts), [true, true, true, false, false, false, false]);
    assertEquals(startsProgram(null), true);
});

test('clickEffect asks what a path leads to', () => {
    const at = {'/opt/tool': 'program', '/opt/tool --flag': 'command', '/home/me/My Music': 'folder', '~/notes.txt': 'file'};
    const effect = (id, list = 'application-shortcuts') => clickEffect({id}, list, path => at[path] ?? 'missing');
    for (const id of ['/opt/tool', '/opt/tool --flag', 'xdg-open https://gnome.org'])
        assertEquals(effect(id), 'runs', id);
    for (const id of ['/home/me/My Music', '~/notes.txt', 'https://gnome.org', 'Spawn_Home', 'firefox.desktop'])
        assertEquals(effect(id), 'opens', id);
    for (const id of ['/gone', '~/Downloads/not-there-yet.sh', '/run/media/me/My Disk/Music'])
        assertEquals(effect(id), 'missing', id);
    for (const id of ['/opt/tool', '/opt/tool --flag', '/home/me/My Music', '/gone', '~/Downloads/not-there-yet.sh'])
        assertEquals(effect(id, 'directory-shortcuts'), 'opens', `${id} in the folder list`);
    assertEquals(effect('gnome-calculator', 'directory-shortcuts'), 'runs', 'only a hand edit puts a command there');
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
