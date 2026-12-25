/* global TextDecoder */
// Kept settings objects (src/core/keptSettings.ts): one Gio.Settings per schema + path + backend for the life of the
// process, so the garbage collector never frees one while dconf delivers a change (that can freeze GNOME). Also
// guards the rule itself: no other file in src/ may make a Gio.Settings.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {assert, assertEquals, run, test} from './harness.js';

GLib.setenv('GSETTINGS_BACKEND', 'memory', true);

const here = GLib.path_get_dirname(import.meta.url.replace('file://', ''));
const tmp = GLib.dir_make_tmp('spawn-kept-test-XXXXXX');
const xml = GLib.build_filenamev([here, '..', 'schemas', 'org.gnome.shell.extensions.spawn.gschema.xml']);
Gio.File.new_for_path(xml).copy(Gio.File.new_for_path(GLib.build_filenamev([tmp, 'schema.gschema.xml'])), Gio.FileCopyFlags.OVERWRITE, null, null);
const [ok, , err] = GLib.spawn_command_line_sync(`glib-compile-schemas ${tmp}`);
if (!ok)
    throw new Error(`glib-compile-schemas failed: ${err}`);
const source = Gio.SettingsSchemaSource.new_from_directory(tmp, Gio.SettingsSchemaSource.get_default(), false);
GLib.spawn_command_line_sync(`rm -rf ${tmp}`);
const SCHEMA_ID = 'org.gnome.shell.extensions.spawn';
const PATH = '/org/gnome/shell/extensions/spawn/';
const schema = source.lookup(SCHEMA_ID, true);

const {keptDelayedSettings, keptSettings, keptSettingsCount, keptSystemSettings} = await import('../build/core/keptSettings.js');
const {SpawnSettings} = await import('../build/core/settings.js');

test('the same schema, path and backend give the same object every time', () => {
    const backend = Gio.memory_settings_backend_new();
    const a = keptSettings(schema, PATH, backend);
    assert(a === keptSettings(schema, PATH, backend), 'second call, same object');
    assert(a === keptSettings(schema, null, backend), 'no path means the schema\'s own path');
    assert(a !== keptSettings(schema, PATH, Gio.memory_settings_backend_new()), 'another backend, another object');
});

test('a delayed object is separate from the shared one, and kept per slot', () => {
    const backend = Gio.memory_settings_backend_new();
    const shared = keptSettings(schema, PATH, backend);
    const d0 = keptDelayedSettings(schema, PATH, backend, 'batch0');
    assert(d0 !== shared, 'not the shared object');
    assert(d0 === keptDelayedSettings(schema, PATH, backend, 'batch0'), 'same slot, same object');
    assert(d0 !== keptDelayedSettings(schema, PATH, backend, 'batch1'), 'other slot, other object');
    d0.set_boolean('dev-mode', true);
    assert(d0.get_has_unapplied(), 'writes wait for apply()');
    assertEquals(shared.get_boolean('dev-mode'), false, 'shared object untouched before apply');
    d0.apply();
    assertEquals(shared.get_boolean('dev-mode'), true, 'shared object sees the applied write');
});

test('a system schema that is missing gives null and keeps nothing', () => {
    const before = keptSettingsCount();
    assertEquals(keptSystemSettings('org.example.not.installed'), null, 'missing schema');
    assertEquals(keptSettingsCount(), before, 'nothing kept for it');
});

test('batches, nested batches and folders reuse kept objects instead of making new ones', () => {
    const backend = Gio.memory_settings_backend_new();
    const s = new SpawnSettings(keptSettings(schema, PATH, backend), source);
    const id = '11111111-2222-4333-8444-555555555555';
    const once = () => {
        s.batch(tx => {
            tx.set('dev-mode', true);
            s.batch(inner => inner.set('search-quick-toggles', false));
        });
        s.folder(id).name = 'Games';
        s.deleteFolder(id);
        const f = s.privateFolder(id);
        f.name = 'Tools';
        f.raw.apply();
    };
    once();
    const count = keptSettingsCount();
    for (let i = 0; i < 20; i++)
        once();
    assertEquals(keptSettingsCount(), count, 'no new objects after the first round');
    assertEquals(s.get('dev-mode'), true, 'outer batch applied');
    assertEquals(s.get('search-quick-toggles'), false, 'nested batch applied');
    assertEquals(s.folder(id).name, 'Tools', 'private folder write reached the shared folder');
});

test('a failed batch leaves nothing pending in its kept object', () => {
    const backend = Gio.memory_settings_backend_new();
    const s = new SpawnSettings(keptSettings(schema, PATH, backend), source);
    let threw = false;
    try {
        s.batch(tx => {
            tx.set('dev-mode', true);
            throw new Error('stop');
        });
    } catch {
        threw = true;
    }
    assert(threw, 'the error is rethrown');
    assert(!keptDelayedSettings(schema, PATH, backend, 'batch0').get_has_unapplied(), 'reverted');
    s.batch(tx => tx.set('search-quick-toggles', false));
    assertEquals(s.get('dev-mode'), false, 'the failed write never landed');
    assertEquals(s.get('search-quick-toggles'), false, 'the next batch works');
});

/** Every .ts file under dir, recursively. */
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

test('no file in src/ makes a Gio.Settings except core/keptSettings.ts', () => {
    const src = GLib.build_filenamev([here, '..', 'src']);
    const pattern = /new\s+Gio\.Settings\b|Gio\.Settings\.new|\.getSettings\s*\(/;
    const offenders = [];
    for (const path of sources(src)) {
        if (path.endsWith('/core/keptSettings.ts'))
            continue;
        const [, bytes] = GLib.file_get_contents(path);
        new TextDecoder().decode(bytes).split('\n').forEach((line, i) => {
            if (pattern.test(line) && !/^\s*(\/\/|\*)/.test(line))
                offenders.push(`${path.slice(src.length + 1)}:${i + 1}`);
        });
    }
    assertEquals(offenders.join(', '), '', 'use keptSettings / keptSystemSettings / keptDelayedSettings instead');
});

await run();
