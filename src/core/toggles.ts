// The (id, enabled) lists: the power buttons and the category quick links. The order of a list is the order on
// screen. The menu and the settings window both read them through here, so a list written by an import, a script or
// another version of Spawn means the same in both.
//
// This module has no imports so it is usable from unit tests under gjs -m.
//
// Public API:
//   type Toggle = [id: number, enabled: boolean]
//   enabledIds(stored, known): number[]      what the menu shows: the enabled ids it knows, each once (the first entry counts)
//   listToggles(stored, known): Toggle[]     what Settings lists: every known id once; ids the list does not have
//                                            (added by a later version) come last, switched off
//   mergeToggles(stored, listed, known): Toggle[]  what Settings writes: `listed`, then the entries of `stored` whose
//                                            id is unknown here (they belong to another version and are kept)

export type Toggle = [id: number, enabled: boolean];

/** The first entry of every id. */
function firstOfEach(stored: ReadonlyArray<readonly [number, boolean]>): Toggle[] {
    const seen = new Set<number>();
    return stored.filter(([id]) => !seen.has(id) && Boolean(seen.add(id))).map(([id, on]): Toggle => [id, on]);
}

export function enabledIds(stored: ReadonlyArray<readonly [number, boolean]>, known: readonly number[]): number[] {
    return firstOfEach(stored).filter(([id, on]) => on && known.includes(id)).map(([id]) => id);
}

export function listToggles(stored: ReadonlyArray<readonly [number, boolean]>, known: readonly number[]): Toggle[] {
    const listed = firstOfEach(stored).filter(([id]) => known.includes(id));
    const missing = known.filter(id => !listed.some(([i]) => i === id));
    return [...listed, ...missing.map((id): Toggle => [id, false])];
}

export function mergeToggles(
    stored: ReadonlyArray<readonly [number, boolean]>,
    listed: ReadonlyArray<readonly [number, boolean]>,
    known: readonly number[],
): Toggle[] {
    return [...listed.map(([id, on]): Toggle => [id, on]), ...firstOfEach(stored).filter(([id]) => !known.includes(id))];
}
