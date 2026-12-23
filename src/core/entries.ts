// Damaged list entries: skip the bad one, keep the rest.
//
// pinned-apps, the folders' pinned-apps, directory-shortcuts, application-shortcuts and context-menu-items are
// aa{ss} lists that a person can hand-edit (dconf-editor, a script, an old import). One entry without an `id`
// used to throw somewhere inside the code that walks the list, so the whole pinned list stopped updating or
// every shortcut disappeared. SpawnSettings now reads these lists through sanitizeEntries(), so the rest of the
// code only ever sees entries that have an id.
//
// This module has no imports so it is usable from unit tests under gjs -m.
//
// Public API:
//   ENTRY_LIST_KEYS / isEntryList(key)    the setting keys whose values are entry lists
//   sanitizeEntries(raw, onSkip?): Entry[]  the entries of `raw` that are plain objects with a non-empty string
//                                         `id` (kept as they are, in order); onSkip(entry, why) is called once for
//                                         each dropped one
//   targetOf(id): 'link' | 'path' | 'command'   what an id the user typed in stands for (one that is no built-in item and
//                                         no app): scheme://… is opened; /… and ~/… are opened or run, whatever is there
//                                         decides (PathKind); anything else is a command
//   startsProgram(head): boolean          whether a file with the executable bit is a program, by its first bytes
//   clickEffect(entry, list, look): 'runs' | 'opens' | 'missing'   what clicking an entry of that list does; look(id) tells
//                                         what a 'path' id leads to. The restore dialog lists what would run, and what is
//                                         missing
//   locateEntry(list, entry, index): number   where `entry` is in `list` now: at `index` when it has not moved, else the
//                                         first equal entry, else the only one with its id, else -1. Lists may hold
//                                         two entries with one id (separators, hand edits), so an id alone is not enough
//   reinsertAt(list, item, index): T[]    a copy of `list` with `item` inserted at `index`, clamped to 0..length

export interface RawEntry {
    id: string;
    [key: string]: string | undefined;
}

export const ENTRY_LIST_KEYS = ['pinned-apps', 'directory-shortcuts', 'application-shortcuts', 'context-menu-items'] as const;
export type EntryList = (typeof ENTRY_LIST_KEYS)[number];

export function isEntryList(key: string): key is EntryList {
    return (ENTRY_LIST_KEYS as readonly string[]).includes(key);
}

export function sanitizeEntries<T extends RawEntry = RawEntry>(raw: unknown, onSkip?: (entry: unknown, why: string) => void): T[] {
    if (!Array.isArray(raw))
        return [];
    const out: T[] = [];
    for (const entry of raw) {
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
            onSkip?.(entry, 'not an entry');
            continue;
        }
        const id = (entry as {id?: unknown}).id;
        if (typeof id !== 'string' || id.trim() === '') {
            onSkip?.(entry, 'no id');
            continue;
        }
        out.push(entry as T);
    }
    return out;
}

/** A link starts with its scheme: "xdg-open https://…" is a command. */
const LINK = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * What a 'path' id leads to. A 'program' can be started, 'file' is any other file. 'command': nothing is there, but its
 * first word is a program ("/opt/tool --flag"). Without that it is 'missing', such as a folder on a drive that is not
 * plugged in ("/run/media/me/My Disk/Music").
 */
export type PathKind = 'folder' | 'file' | 'program' | 'command' | 'missing';

export function targetOf(id: string): 'link' | 'path' | 'command' {
    if (LINK.test(id))
        return 'link';
    return id.startsWith('/') || id === '~' || id.startsWith('~/') ? 'path' : 'command';
}

/**
 * The kernel can start an ELF program, or a script with a #! line. The executable bit alone does not tell: on FAT and
 * NTFS drives every document has it. `head` is null when the file may be run but not read (like sudo): that is no document.
 */
export function startsProgram(head: Uint8Array | null): boolean {
    if (head === null)
        return true;
    const magic = String.fromCharCode(...head.subarray(0, 4));
    return magic === '\x7fELF' || magic.startsWith('#!');
}

/** Desktop-file ids (what Shell.AppSystem looks up); anything with a space or shell syntax is not one. */
const DESKTOP_ID = /^[A-Za-z0-9_.+-]+\.desktop$/;

/** 'runs': a program or command. 'missing': nothing is at the path now; a program that is put there later would run. */
export type ClickEffect = 'runs' | 'opens' | 'missing';

/**
 * What clicking the entry does (ui/openShortcut.ts, or pinnedView._runCustom for an id that only looks like an app's).
 * Keep in step with those. Everything that never runs counts as 'opens'. In the top-level pinned-apps {isFolder: 'true'}
 * entries are folders (resolveShortcut ignores isFolder); directory-shortcuts holds folders, so a path there is only opened.
 */
export function clickEffect(entry: RawEntry, list: EntryList, look: (id: string) => PathKind): ClickEffect {
    const id = entry.id;
    if (id.trim() === '')
        return 'opens';
    if (list === 'pinned-apps' && entry.isFolder === 'true')
        return 'opens';
    if (id.startsWith('Spawn_') || id.startsWith('ArcMenu_'))
        return 'opens'; // built-ins, or nothing (unknown ones resolve to null)
    // Decided before the path / URI check, in launch order: in a shortcut list a '.desktop' id only goes to the app
    // lookup and never runs; in pinned-apps one that is not a plain desktop id falls through to the shell.
    if (id.endsWith('.desktop'))
        return list === 'pinned-apps' && !DESKTOP_ID.test(id) ? 'runs' : 'opens';
    const target = targetOf(id);
    if (target !== 'path')
        return target === 'command' ? 'runs' : 'opens';
    if (list === 'directory-shortcuts')
        return 'opens';
    const at = look(id);
    if (at === 'missing')
        return 'missing';
    return at === 'program' || at === 'command' ? 'runs' : 'opens';
}

function sameEntry(a: RawEntry, b: RawEntry): boolean {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(key => a[key] === b[key]);
}

export function locateEntry(list: readonly RawEntry[], entry: RawEntry, index: number): number {
    const there = list[index];
    if (there && sameEntry(there, entry))
        return index;
    const equal = list.findIndex(e => sameEntry(e, entry));
    if (equal >= 0)
        return equal;
    const sameId = list.flatMap((e, i) => (e.id === entry.id ? [i] : []));
    return sameId.length === 1 ? sameId[0] as number : -1;
}

export function reinsertAt<T>(list: readonly T[], item: T, index: number): T[] {
    const out = [...list];
    out.splice(Math.max(0, Math.min(index, out.length)), 0, item);
    return out;
}
