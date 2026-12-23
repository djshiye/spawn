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
//   ENTRY_LIST_KEYS                       the setting keys whose values are entry lists
//   sanitizeEntries(raw, onSkip?): Entry[]  the entries of `raw` that are plain objects with a non-empty string
//                                         `id` (kept as they are, in order); onSkip(entry, why) is called once for
//                                         each dropped one
//   targetOf(id): 'link' | 'path' | 'command'   what an id the user typed in stands for (one that is no built-in item and
//                                         no app): scheme://… is opened; /… and ~/… are opened or run, whatever is there
//                                         decides (pathRuns); anything else is a command
//   pathRuns(id, at): boolean             true when a 'path' id is run, not opened. at: what is at exactly that path
//   isCommandEntry(entry, inPinned, look?): boolean  true when clicking the entry would run its id as a command line
//                                         (the restore dialog lists such entries before they are added); look(path)
//                                         tells what is at a path (default: nothing)
//   locateEntry(list, entry, index): number   where `entry` is in `list` now: at `index` when it has not moved, else the
//                                         first equal entry, else the only one with its id, else -1. Lists may hold
//                                         two entries with one id (separators, hand edits), so an id alone is not enough
//   reinsertAt(list, item, index): T[]    a copy of `list` with `item` inserted at `index`, clamped to 0..length

export interface RawEntry {
    id: string;
    [key: string]: string | undefined;
}

export const ENTRY_LIST_KEYS: readonly string[] = [
    'pinned-apps', 'directory-shortcuts', 'application-shortcuts', 'context-menu-items',
];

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

/** What is at a path. A 'program' can be started; 'file' is any other file. */
export type PathKind = 'folder' | 'program' | 'file' | 'missing';

export function targetOf(id: string): 'link' | 'path' | 'command' {
    if (LINK.test(id))
        return 'link';
    return id.startsWith('/') || id === '~' || id.startsWith('~/') ? 'path' : 'command';
}

/** "/opt/tool --flag" is not a path itself, but a program with its arguments; "/home/me/My Music" is a folder. */
export function pathRuns(id: string, at: PathKind): boolean {
    return at === 'program' || (at === 'missing' && /\s/.test(id.trim()));
}

/** Desktop-file ids (what Shell.AppSystem looks up); anything with a space or shell syntax is not one. */
const DESKTOP_ID = /^[A-Za-z0-9_.+-]+\.desktop$/;

/**
 * True when clicking the entry would run its id as a command line (ui/openShortcut.ts, or pinnedView._runCustom for an
 * id that only looks like an app's). Keep in step with those.
 * `inPinned`: the entry is in the top-level pinned-apps, where {isFolder: 'true'} entries are folders and never
 * run (resolveShortcut ignores isFolder).
 */
export function isCommandEntry(entry: RawEntry, inPinned: boolean, look: (path: string) => PathKind = () => 'missing'): boolean {
    const id = entry.id;
    if (id.trim() === '')
        return false;
    if (inPinned && entry.isFolder === 'true')
        return false;
    if (id.startsWith('Spawn_') || id.startsWith('ArcMenu_'))
        return false; // built-ins, or nothing (unknown ones resolve to null)
    // Decided before the path / URI check, in launch order: in a shortcut list a '.desktop' id only goes to the app
    // lookup and never runs; in pinned-apps one that is not a plain desktop id falls through to the shell.
    if (id.endsWith('.desktop'))
        return inPinned && !DESKTOP_ID.test(id);
    const target = targetOf(id);
    return target === 'command' || (target === 'path' && pathRuns(id, look(id)));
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
