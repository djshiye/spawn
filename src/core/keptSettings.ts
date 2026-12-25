// Gio.Settings objects that live as long as the process (GNOME Shell, or the Settings window's process).
//
// Why: when the JavaScript garbage collector frees a Gio.Settings while dconf is handing a change to it on
// dconf's own thread, GLib and GJS wait for each other and the process hangs for good. In GNOME Shell that is
// a frozen desktop. It happens without Spawn too (a ten-line gjs script that drops settings objects while
// `gsettings set` runs hangs every time; one kept object never does). An object that is never freed cannot hit
// it, so every Gio.Settings that Spawn makes comes from here and is never dropped. There are only a few: one
// per schema and path (Spawn's own settings, one per folder, a handful of GNOME's), plus the delay()ed copies
// that batched writes use.
//
// Public API:
//   keptSettings(schema, path?, backend?)        the shared object for this schema, path and backend. Never call
//                                                delay() on it: use keptDelayedSettings for that.
//   keptDelayedSettings(schema, path, backend, slot)
//                                                an object of its own in delay() mode, reused by every caller with
//                                                the same slot. Leave nothing pending in it (apply() or revert()).
//   keptSystemSettings(schemaId, key?)           a schema from the default source (GNOME's own), or null when it
//                                                is not installed or lacks `key`. Not cached when missing.
//   keptSettingsCount()                          how many objects are kept (tests)
//
// Imports only gi://, so it can be loaded by unit tests with gjs -m.

import Gio from 'gi://Gio';

/** Backend object (or null for the default one) -> "schema id|path|slot" -> settings. Holding the backend as a key keeps its wrapper alive. */
const kept = new Map<Gio.SettingsBackend | null, Map<string, Gio.Settings>>();

function pathOf(schema: Gio.SettingsSchema, path: string | null): string | null {
    return path ?? schema.get_path() ?? null;
}

function lookup(schema: Gio.SettingsSchema, path: string | null, backend: Gio.SettingsBackend | null, slot: string,
    make: () => Gio.Settings): Gio.Settings {
    let byKey = kept.get(backend);
    if (!byKey) {
        byKey = new Map();
        kept.set(backend, byKey);
    }
    const key = `${schema.get_id()}|${path ?? ''}|${slot}`;
    let settings = byKey.get(key);
    if (!settings) {
        settings = make();
        byKey.set(key, settings);
    }
    return settings;
}

export function keptSettings(schema: Gio.SettingsSchema, path: string | null = null,
    backend: Gio.SettingsBackend | null = null): Gio.Settings {
    const where = pathOf(schema, path);
    return lookup(schema, where, backend, '', () => Gio.Settings.new_full(schema, backend, where));
}

export function keptDelayedSettings(schema: Gio.SettingsSchema, path: string | null,
    backend: Gio.SettingsBackend | null, slot: string): Gio.Settings {
    const where = pathOf(schema, path);
    return lookup(schema, where, backend, `delay:${slot}`, () => {
        const settings = Gio.Settings.new_full(schema, backend, where);
        settings.delay();
        return settings;
    });
}

export function keptSystemSettings(schemaId: string, key?: string): Gio.Settings | null {
    const schema = Gio.SettingsSchemaSource.get_default()?.lookup(schemaId, true);
    if (!schema || (key !== undefined && !schema.has_key(key)))
        return null;
    return keptSettings(schema);
}

export function keptSettingsCount(): number {
    let n = 0;
    for (const byKey of kept.values())
        n += byKey.size;
    return n;
}
