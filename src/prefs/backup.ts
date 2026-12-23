// Back up and restore of all user settings: one JSON file, validated on the way in.
//
// File format (UTF-8 JSON, at most MAX_BACKUP_BYTES):
//   {
//     "format": "spawn-settings", "version": 1, "extensionVersion": "1.3.0",
//     "settings": {"<key>": "<GVariant text>", ...},            only keys that differ from their default
//     "folders":  {"<uuid>": {"name": "Games", "pinned-apps": "<GVariant text>"}, ...}
//   }
// Everything Spawn keeps lives in GSettings (the main schema and the folders' relocatable schema); there are no
// other state files. Left out on purpose: the keys in BACKUP_EXCLUDED_KEYS, all marked "(internal)" in the schema (the bookkeeping
// `known-apps` and `new-apps` describe the apps installed on THIS machine, restoring them elsewhere would hide or
// flood the "New" badges; the dev-only switch of dev builds never travels), plus `migration-done` and
// `prefs-visible-page`.
//
// Values are GVariant text (`variant.print(false)`) and are read back with GLib.Variant.parse() against the type
// the schema declares for that key, so the file cannot change a type; the parser only builds values, it never
// evaluates anything. Each value must then pass SettingsSchemaKey.range_check (enum nicks, ranges).
//
// A file that is not a Spawn backup, comes from a newer version or has a damaged structure is refused. Inside a good
// file only what cannot be used is left out, and the confirmation names it: values of the wrong type or out of range
// (a range can change between versions), list entries without an `id`, damaged folders, unknown keys, and keys an
// administrator has locked on this computer. One bad value must not cost the user the rest of a backup.
//
// Public API:
//   BACKUP_FORMAT, BACKUP_VERSION, MAX_BACKUP_BYTES, BACKUP_EXCLUDED_KEYS, DEFAULT_BACKUP_NAME
//   createBackup(settings, extensionVersion): string          the JSON text
//   parseBackup(text, settings): ParseResult                  {ok: true, plan} | {ok: false, error}
//   describePlan(plan): string                                one line for the confirmation dialog
//   planNotes(plan): PlanNote[]                               the commands the restore adds to the menu, and what is not
//                                                             restored and why: {title, detail} rows for that dialog
//   applyBackup(settings, plan): RestoreResult                replaces the current settings; {undo} for settings.restore();
//                                                             throws (after rolling back) when anything is rejected
//   readBackupFile(file): string                              size / type checked read (throws Error)
//   writeBackupFile(file, text): void                         atomic, mode 0600
//   readBackupFileAsync(file): Promise<string>                the same, without blocking the window (the file may sit on
//   writeBackupFileAsync(file, text): Promise<void>           a portal / FUSE / network path); the dialogs use these
//
// Imports only gi://, so it can be loaded by unit tests with gjs -m.

import Gio from 'gi://Gio';
import type GObject from 'gi://GObject';
import GLib from 'gi://GLib';

import {DEV_ONLY_KEYS} from '../core/flavour.js';
import {clickEffect, ENTRY_LIST_KEYS, isEntryList, type PathKind, type RawEntry, sanitizeEntries, startsProgram} from '../core/entries.js';
import type {Entry} from '../core/settings.js';
import * as ops from '../model/pinnedOps.js';
import {isValidFolderId} from '../core/folderId.js';
import type {SettingKey, SettingsSnapshot, SpawnSettings} from '../core/settings.js';
import {expandHome, programOf} from '../search/command.js';
import {settingTitle} from './settingTitle.js';

export const BACKUP_FORMAT = 'spawn-settings';
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 1024 * 1024;
export const DEFAULT_BACKUP_NAME = 'spawn-settings.json';
const MAX_FOLDERS = 500;
/** The question names every command a restore adds, not only the first few: a click runs them. Up to this many. */
const MAX_NAMED_COMMANDS = 100;
const MAX_COMMAND_PART = 500; // characters of the start and of the end of a long command
const MAX_NAME_LENGTH = 256;

/**
 * Keys that are never written to or read from a backup: bookkeeping of this machine (known-apps, new-apps), the
 * dev-only switch (named in core/flavour.ts, so a release build never mentions it) and the two state keys. Listed by name on purpose: schema summaries are translatable text, so
 * they cannot decide what travels (tests/backup.test.js checks that every "(internal)" key is listed).
 */
export const BACKUP_EXCLUDED_KEYS: readonly string[] = ['migration-done', 'prefs-visible-page', 'known-apps', 'new-apps', ...DEV_ONLY_KEYS];

function excluded(key: string): boolean {
    return BACKUP_EXCLUDED_KEYS.includes(key);
}

interface PlannedFolder {
    name: string;
    pinnedApps: GLib.Variant;
}

export interface RestorePlan {
    /** Validated values of the keys the file sets; every other restorable key is reset to its default. */
    values: Map<string, GLib.Variant>;
    folders: Map<string, PlannedFolder>;
    /** Titles of the settings whose value in the file cannot be used. */
    unusable: string[];
    /** The lists that lost damaged entries, with the number of them: `Pinned apps and folders (2)`. */
    damaged: string[];
    /** Titles of the settings in the file that are locked on this computer. */
    locked: string[];
    /** Keys in the file that this version does not know. */
    ignored: string[];
    /** Known things in the file that are not restored on purpose: keys this computer keeps (BACKUP_EXCLUDED_KEYS) and `folder <id>` that no pinned entry points at. */
    skipped: string[];
    /** Folder ids the file's pinned list points at but the file does not hold (or only damaged); their entries are dropped from the plan. */
    missingFolders: string[];
    /** The same folders by the name their pinned entry carries (the id when it has none), quoted, for the confirmation. */
    missingFolderNames: string[];
    /** Display lines of the commands the restore adds to the menu (entries that run their id as a command line when clicked). */
    commands: string[];
    /** Display lines of the shortcuts it adds to a path where nothing is on this computer: what is there later may be a program. */
    absent: string[];
    extensionVersion: string | null;
}

export type ParseResult = {ok: true; plan: RestorePlan} | {ok: false; error: string};

export interface RestoreResult {
    undo: SettingsSnapshot;
    written: number;
    reset: number;
    folders: number;
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Folder ids the pinned list points at. */
function folderIds(pinned: readonly {id: string; isFolder?: string}[]): string[] {
    return pinned.filter(e => e.isFolder === 'true' && isValidFolderId(e.id)).map(e => e.id);
}

function restorableKeys(settings: SpawnSettings): SettingKey[] {
    const schema = settings.raw.settings_schema;
    if (!schema)
        throw new Error('settings have no schema');
    return schema.list_keys().filter(k => !excluded(k)) as SettingKey[];
}

/** The entries of a list without the damaged ones, and how many those are. */
function usableEntries(list: GLib.Variant): {entries: GLib.Variant; damaged: number} {
    const all = list.recursiveUnpack() as unknown[];
    const good = sanitizeEntries(all);
    return {entries: new GLib.Variant('aa{ss}', good as never), damaged: all.length - good.length};
}

export function createBackup(settings: SpawnSettings, extensionVersion: string): string {
    const schema = settings.raw.settings_schema;
    if (!schema)
        throw new Error('settings have no schema');
    const values: Record<string, string> = {};
    for (const key of restorableKeys(settings)) {
        const user = settings.raw.get_user_value(key);
        if (user === null || user.equal(schema.get_key(key).get_default_value()))
            continue;
        values[key] = (isEntryList(key) ? usableEntries(user).entries : user).print(false);
    }
    const folders: Record<string, {name: string; 'pinned-apps': string}> = {};
    for (const id of folderIds(settings.get('pinned-apps'))) {
        const raw = settings.folder(id).raw;
        folders[id] = {name: raw.get_string('name'), 'pinned-apps': usableEntries(raw.get_value('pinned-apps')).entries.print(false)};
    }
    return `${JSON.stringify({
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        extensionVersion,
        settings: values,
        folders,
    }, null, 2)}\n`;
}

/** Parses `text` as the value of `schemaKey` and checks its range; throws a short reason. */
function parseValue(schemaKey: Gio.SettingsSchemaKey, text: unknown): GLib.Variant {
    if (typeof text !== 'string')
        throw new Error('the value is not text');
    const variant = GLib.Variant.parse(schemaKey.get_value_type(), text, null, null);
    if (!schemaKey.range_check(variant))
        throw new Error('the value is out of range or not one of the allowed choices');
    return variant;
}

// Blanks, and everything that is drawn as nothing or changes how the text around it is drawn.
const UNSEEN = /[\s\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800\u{1d159}]+/gu;

/** A text from the file on one line, where nothing hides: a mark stands for anything unseen but a single space. */
function visible(text: string): string[] {
    return [...text.replace(UNSEEN, run => run === ' ' ? run : '\ufffd')];
}

function oneLine(text: string, max: number): string {
    const chars = visible(text);
    return chars.length > max ? `${chars.slice(0, max).join('')}…` : chars.join('');
}

/**
 * What a shortcut runs. Of a very long one the start and the end, and between them how much is not shown: on a line of
 * its own, which no command can imitate, because its line breaks are marked.
 */
function wholeCommand(id: string): string {
    const chars = visible(id);
    const left = chars.length - 2 * MAX_COMMAND_PART;
    return left <= 0 ? chars.join('')
        : `${chars.slice(0, MAX_COMMAND_PART).join('')}\n[… ${left} characters not shown …]\n${chars.slice(-MAX_COMMAND_PART).join('')}`;
}

/** The first bytes of a file; null when it cannot be read. */
function headOf(path: string): Uint8Array | null {
    try {
        const stream = Gio.File.new_for_path(path).read(null);
        const head = stream.read_bytes(4, null);
        stream.close(null);
        return head.toArray();
    } catch {
        return null;
    }
}

/** What is at `path` on this computer. */
function lookAt(path: string): PathKind {
    const is = (test: GLib.FileTest): boolean => GLib.file_test(path, test);
    if (!is(GLib.FileTest.EXISTS))
        return 'missing';
    if (is(GLib.FileTest.IS_DIR))
        return 'folder';
    return is(GLib.FileTest.IS_REGULAR) && is(GLib.FileTest.IS_EXECUTABLE) && startsProgram(headOf(path)) ? 'program' : 'file';
}

function parseArgv(line: string): string[] | null {
    try {
        return GLib.shell_parse_argv(line)[1];
    } catch {
        return null;
    }
}

/** What the id of a shortcut that starts with / or ~/ leads to, decided as on a click (ui/openShortcut.ts openPath). */
function follow(id: string): PathKind {
    const home = GLib.get_home_dir();
    const at = lookAt(expandHome(id, home));
    if (at !== 'missing')
        return at;
    const program = programOf(id, {parseArgv, home});
    return program !== null && lookAt(program) === 'program' ? 'command' : 'missing';
}

/**
 * The entries the restore would add that run something when clicked, or may do so once there is something at their
 * path, as display lines. Entries already in the menu today are left out (restoring your own backup shows nothing
 * new). Folder contents never run (they show as ghost tiles), so they are not looked at.
 */
function commandsAdded(values: ReadonlyMap<string, GLib.Variant>, settings: SpawnSettings): Pick<RestorePlan, 'commands' | 'absent'> {
    const current = new Set<string>();
    for (const key of ENTRY_LIST_KEYS)
        for (const e of settings.get(key) as RawEntry[])
            if (clickEffect(e, key, follow) !== 'opens') // the same path in the folder list is no command yet
                current.add(e.id);
    // One line for each different shortcut, also where two look the same.
    const commands = new Map<string, string>();
    const absent = new Map<string, string>();
    for (const key of ENTRY_LIST_KEYS) {
        const v = values.get(key);
        if (!v)
            continue;
        for (const e of sanitizeEntries(v.recursiveUnpack())) {
            const effect = clickEffect(e, key, follow);
            if (effect === 'opens' || current.has(e.id))
                continue;
            const line = wholeCommand(e.id);
            const named = e.name && e.name !== e.id;
            const verb = effect === 'runs' ? 'runs' : 'points to';
            (effect === 'runs' ? commands : absent)
                .set(JSON.stringify([e.id, named ? e.name : '']), named ? `“${oneLine(e.name as string, 60)}” ${verb} ${line}` : line);
        }
    }
    return {commands: [...commands.values()], absent: [...absent.values()]};
}

export function parseBackup(text: string, settings: SpawnSettings): ParseResult {
    const schema = settings.raw.settings_schema;
    if (!schema)
        return {ok: false, error: 'The settings schema could not be loaded.'};
    const folderSchema = settings.folderSchema();
    let doc: unknown;
    try {
        doc = JSON.parse(text);
    } catch {
        return {ok: false, error: 'This is not a Spawn settings backup (the file is not valid JSON).'};
    }
    if (!isRecord(doc) || doc['format'] !== BACKUP_FORMAT)
        return {ok: false, error: 'This is not a Spawn settings backup.'};
    const version = doc['version'];
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1)
        return {ok: false, error: 'The backup has no valid format version.'};
    if (version > BACKUP_VERSION)
        return {ok: false, error: 'This backup was made by a newer version of Spawn. Update Spawn to restore it.'};
    const rawSettings = doc['settings'];
    const rawFolders = doc['folders'] ?? {};
    if (!isRecord(rawSettings) || !isRecord(rawFolders))
        return {ok: false, error: 'The backup is damaged (settings or folders missing).'};

    const ignored: string[] = [];
    const skipped: string[] = [];
    const unusable: string[] = [];
    const damaged: string[] = [];
    const locked: string[] = [];
    const missingFolders: string[] = [];
    const values = new Map<string, GLib.Variant>();
    const usable = (list: GLib.Variant, name: string): GLib.Variant => {
        const {entries, damaged: count} = usableEntries(list);
        if (count > 0)
            damaged.push(`${name} (${count})`);
        return entries;
    };
    const known = new Set(schema.list_keys());
    for (const [key, text] of Object.entries(rawSettings)) {
        if (!known.has(key)) {
            ignored.push(oneLine(key, 60));
            continue;
        }
        if (excluded(key)) {
            skipped.push(key);
            continue;
        }
        const title = settingTitle(settings, key);
        if (!settings.raw.is_writable(key)) {
            locked.push(title);
            continue;
        }
        try {
            const variant = parseValue(schema.get_key(key), text);
            values.set(key, isEntryList(key) ? usable(variant, title) : variant);
        } catch {
            unusable.push(title);
        }
    }

    // Folders: only those the restored pinned list points at, so a file cannot create stray dconf paths.
    let pinned = values.has('pinned-apps') ? sanitizeEntries<{id: string; isFolder?: string}>(values.get('pinned-apps')?.recursiveUnpack()) : [];
    const wanted = new Set(folderIds(pinned));
    const entries = Object.entries(rawFolders);
    if (entries.length > MAX_FOLDERS)
        return {ok: false, error: 'The backup holds an unreasonable number of folders.'};
    const folders = new Map<string, PlannedFolder>();
    for (const [id, folder] of entries) {
        if (!isValidFolderId(id)) {
            return {ok: false, error: 'The backup holds a folder with an invalid id.'};
        }
        if (!wanted.has(id)) {
            skipped.push(`folder ${id}`);
            continue;
        }
        if (!isRecord(folder) || typeof folder['name'] !== 'string')
            continue; // counts as missing
        const name = [...folder['name']].slice(0, MAX_NAME_LENGTH).join('');
        try {
            const apps = parseValue(folderSchema.get_key('pinned-apps'), folder['pinned-apps']);
            folders.set(id, {name, pinnedApps: usable(apps, `“${oneLine(name || id, 60)}”`)});
        } catch {
            continue; // counts as missing
        }
    }
    // A folder entry whose folder the file does not hold would restore as an empty, nameless folder (and delete a
    // local one): leave the entry out instead.
    for (const id of wanted) {
        if (!folders.has(id))
            missingFolders.push(id);
    }
    const missingFolderNames = missingFolders.map(id => {
        const entry = (pinned as RawEntry[]).find(e => e.isFolder === 'true' && e.id === id);
        return `“${oneLine(entry?.name || id, 60)}”`;
    });
    if (missingFolders.length > 0) {
        pinned = pinned.filter(e => !(e.isFolder === 'true' && missingFolders.includes(e.id)));
        values.set('pinned-apps', new GLib.Variant('aa{ss}', pinned as never));
    }
    // Repair a damaged pinned structure the way the ArcMenu import does (an app once, a folder once, no nested
    // folders): the menu's operations rely on it. Silent: what goes are exact duplicates the menu never shows.
    if (values.has('pinned-apps')) {
        const original = {
            top: pinned as Entry[],
            folders: Object.fromEntries([...folders].map(([id, f]) => [id, sanitizeEntries<Entry>(f.pinnedApps.recursiveUnpack())])),
        };
        const fixed = ops.normalizeSnapshot(original);
        if (fixed !== original) {
            values.set('pinned-apps', new GLib.Variant('aa{ss}', fixed.top as never));
            for (const [id, f] of folders)
                f.pinnedApps = new GLib.Variant('aa{ss}', (fixed.folders[id] ?? []) as never);
        }
    }
    const ext = doc['extensionVersion'];
    return {ok: true, plan: {values, folders, unusable, damaged, locked, ignored, skipped, missingFolders, missingFolderNames, ...commandsAdded(values, settings), extensionVersion: typeof ext === 'string' ? oneLine(ext, 40) : null}};
}

export interface PlanNote {
    title: string;
    detail: string;
    /** The shortcuts it is about, when each has to be read: they can run something. */
    lines?: string[];
}

/** At most `max` names, then "and N more". */
function firstFew(names: readonly string[], max: number): string[] {
    return names.length > max ? [...names.slice(0, max), `and ${names.length - max} more`] : [...names];
}

export function planNotes(plan: RestorePlan): PlanNote[] {
    const notes: ReadonlyArray<readonly [title: string, names: readonly string[], more?: string]> = [
        ['Adds commands to the menu', plan.commands, 'They run when clicked. Restore only a backup you trust.'],
        ['Not on this computer', plan.absent, 'Once something is there, a click opens it, or runs it if it is a program.'],
        ['Back to the default', plan.unusable, 'The backup holds no usable value.'],
        ['Damaged entries left out', plan.damaged],
        ['Folders left out', plan.missingFolderNames, 'Missing or damaged in the backup.'],
        ['Not changed', plan.locked, 'Locked on this computer.'],
        ['Not restored', plan.skipped],
        ['Not known to this version', plan.ignored],
    ];
    return notes.filter(([, names]) => names.length > 0).map(([title, names, more]) => {
        if (more && (names === plan.commands || names === plan.absent))
            return {title, detail: more, lines: firstFew(names, MAX_NAMED_COMMANDS)};
        const list = firstFew(names, 8).join(', ');
        return {title, detail: more ? `${list}\n${more}` : list};
    });
}

export function describePlan(plan: RestorePlan): string {
    const n = plan.values.size;
    const f = plan.folders.size;
    const parts = [`${n} ${n === 1 ? 'setting' : 'settings'}`, `${f} ${f === 1 ? 'folder' : 'folders'}`];
    return `The backup holds ${parts.join(' and ')}${plan.extensionVersion ? ` (made with Spawn ${plan.extensionVersion})` : ''}. Everything else returns to its default.`;
}

/** A plan that sets nothing and brings no folders: applying it resets every key that is not locked and removes all folders. */
export function emptyPlan(settings: SpawnSettings): RestorePlan {
    const locked = restorableKeys(settings).filter(key => !settings.raw.is_writable(key)).map(key => settingTitle(settings, key))
        .sort((a, b) => a.localeCompare(b));
    return {
        values: new Map(), folders: new Map(), unusable: [], damaged: [], locked, ignored: [], skipped: [],
        missingFolders: [], missingFolderNames: [], commands: [], absent: [], extensionVersion: null,
    };
}

/**
 * Replaces the current settings with the plan: keys the file sets are written, every other restorable key is
 * reset, folders of the old pinned list that the backup does not bring back are removed. Locked keys (and with a
 * locked pinned list its folders) stay as they are. All-or-nothing: on any failure the previous state is restored and
 * the error rethrown.
 */
export function applyBackup(settings: SpawnSettings, plan: RestorePlan): RestoreResult {
    const schema = settings.raw.settings_schema as Gio.SettingsSchema; // restorableKeys() has checked it
    const keys = restorableKeys(settings).filter(key => settings.raw.is_writable(key));
    const oldFolders = keys.includes('pinned-apps') ? folderIds(settings.get('pinned-apps')) : [];
    const undo = settings.snapshot(keys, [...oldFolders, ...plan.folders.keys()]);
    const result: RestoreResult = {undo, written: 0, reset: 0, folders: plan.folders.size};
    try {
        settings.batch(tx => {
            for (const key of keys) {
                const value = plan.values.get(key) ?? null;
                if (value !== null && !value.get_type().equal(schema.get_key(key).get_value_type()))
                    throw new Error(`the setting '${key}' has the wrong type`);
                if (!tx.setVariant(key, value))
                    throw new Error(`the setting '${key}' was rejected`);
                if (value === null)
                    result.reset++;
                else
                    result.written++;
            }
        });
        for (const id of oldFolders) {
            if (!plan.folders.has(id))
                settings.deleteFolder(id);
        }
        for (const [id, f] of plan.folders) {
            const folder = settings.privateFolder(id);
            folder.raw.delay();
            folder.name = f.name;
            folder.raw.set_value('pinned-apps', f.pinnedApps);
            folder.raw.apply();
        }
    } catch (e) {
        settings.restore(undo);
        throw e;
    }
    return result;
}

const TOO_LARGE = 'The file is too large to be a Spawn backup (over 1 MiB).';

function checkInfo(info: Gio.FileInfo): void {
    if (info.get_file_type() !== Gio.FileType.REGULAR)
        throw new Error('This is not a regular file.');
    if (info.get_size() > MAX_BACKUP_BYTES)
        throw new Error(TOO_LARGE);
}

function decodeBackup(bytes: Uint8Array): string {
    if (bytes.length > MAX_BACKUP_BYTES)
        throw new Error(TOO_LARGE);
    try {
        return new TextDecoder('utf-8', {fatal: true}).decode(bytes);
    } catch (e) {
        if (e instanceof TypeError)
            throw new Error('The file is not text.', {cause: e});
        throw e;
    }
}

export function readBackupFile(file: Gio.File): string {
    checkInfo(file.query_info('standard::type,standard::size', Gio.FileQueryInfoFlags.NONE, null));
    const stream = file.read(null);
    try {
        // One byte more than allowed: a file that grew since the size check is still caught.
        return decodeBackup(stream.read_bytes(MAX_BACKUP_BYTES + 1, null).toArray());
    } finally {
        stream.close(null);
    }
}

/** Wraps a Gio async call (start(callback)) in a promise; `finish` runs inside the callback. */
function gio<T>(start: (done: (_source: GObject.Object | null, res: Gio.AsyncResult) => void) => void, finish: (res: Gio.AsyncResult) => T): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        start((_source, res) => {
            try {
                resolve(finish(res));
            } catch (e) {
                reject(e);
            }
        });
    });
}

/** readBackupFile() without blocking: the same checks, the same errors. */
export async function readBackupFileAsync(file: Gio.File): Promise<string> {
    checkInfo(await gio(done => file.query_info_async('standard::type,standard::size', Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, null, done),
        res => file.query_info_finish(res)));
    const stream = await gio(done => file.read_async(GLib.PRIORITY_DEFAULT, null, done), res => file.read_finish(res));
    try {
        const bytes = await gio(done => stream.read_bytes_async(MAX_BACKUP_BYTES + 1, GLib.PRIORITY_DEFAULT, null, done),
            res => stream.read_bytes_finish(res));
        return decodeBackup(bytes.toArray());
    } finally {
        await gio(done => stream.close_async(GLib.PRIORITY_DEFAULT, null, done), res => stream.close_finish(res));
    }
}

const WRITE_FLAGS = Gio.FileCreateFlags.PRIVATE | Gio.FileCreateFlags.REPLACE_DESTINATION;

export function writeBackupFile(file: Gio.File, text: string): void {
    // PRIVATE: created with mode 0600; replace() writes a temporary file and renames it over the target.
    file.replace_contents(new TextEncoder().encode(text), null, false, WRITE_FLAGS, null);
}

/** writeBackupFile() without blocking. */
export async function writeBackupFileAsync(file: Gio.File, text: string): Promise<void> {
    await gio(done => file.replace_contents_async(new TextEncoder().encode(text), null, false, WRITE_FLAGS, null, done),
        res => file.replace_contents_finish(res));
}
