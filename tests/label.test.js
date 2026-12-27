/* global TextDecoder */
// Every label of the menu is made by src/ui/widgets/label.ts: a plain St.Label keeps a picture of its own in memory.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {assertEquals, run, test} from './harness.js';

const src = GLib.build_filenamev([GLib.path_get_dirname(import.meta.url.replace('file://', '')), '..', 'src']);

function sources(dir, out = []) {
    const e = Gio.File.new_for_path(dir).enumerate_children('standard::name,standard::type', Gio.FileQueryInfoFlags.NONE, null);
    for (let info; (info = e.next_file(null));) {
        const path = GLib.build_filenamev([dir, info.get_name()]);
        if (info.get_file_type() === Gio.FileType.DIRECTORY)
            sources(path, out);
        else if (path.endsWith('.ts'))
            out.push(path);
    }
    return out;
}

test('no file in src/ makes a St.Label except ui/widgets/label.ts', () => {
    const offenders = [];
    for (const path of sources(src)) {
        if (path.endsWith('/ui/widgets/label.ts'))
            continue;
        const [, bytes] = GLib.file_get_contents(path);
        new TextDecoder().decode(bytes).split('\n').forEach((line, i) => {
            if (/new\s+St\.Label\b/.test(line) && !/^\s*(\/\/|\*)/.test(line))
                offenders.push(`${path.slice(src.length + 1)}:${i + 1}`);
        });
    }
    assertEquals(offenders.join(', '), '', 'use makeLabel() instead');
});

await run();
