// Leaves the rows of a long list that are scrolled out of sight out of the painting.
//
// The menu is drawn into offscreen pictures (GNOME's popup, the scroll fade), and inside those Clutter does not skip
// what is outside the visible part: with 300 rows built, every frame drew all 300. A fully transparent actor is
// skipped by Clutter's painting but keeps its place, its size and its input, so the rows out of sight get opacity 0.
//
// Public API:
//   visibleSpan(count, boundsOf, top, bottom): [first, end)   PURE; the items that touch top..bottom. Items are in
//                              order from top to bottom; an item with no place yet (not laid out) counts as visible
//   paintOnlyVisible(items, boundsOf, top, bottom): void      apply it: opacity 255 for those, 0 for the others
//   allocatedBounds(actor): Bounds | null                     where the last layout put it in its parent; null = not laid out

import type Clutter from 'gi://Clutter';

export interface Bounds {
    y1: number;
    y2: number;
}

export type BoundsOf = (index: number) => Bounds | null;

export function allocatedBounds(actor: Clutter.Actor): Bounds | null {
    const box = actor.allocation;
    return Number.isFinite(box.y1) && Number.isFinite(box.y2) && box.y2 > box.y1 ? {y1: box.y1, y2: box.y2} : null;
}

/** The first index in 0..count for which `after` holds (it must hold for every later one too); `count` when none. */
function firstWhere(count: number, after: (index: number) => boolean): number {
    let lo = 0;
    let hi = count;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (after(mid))
            hi = mid;
        else
            lo = mid + 1;
    }
    return lo;
}

export function visibleSpan(count: number, boundsOf: BoundsOf, top: number, bottom: number): [number, number] {
    // Items are appended, so the ones without a place are the last ones.
    const placed = firstWhere(count, i => boundsOf(i) === null);
    const first = firstWhere(placed, i => (boundsOf(i)?.y2 ?? Infinity) > top);
    const end = firstWhere(placed, i => (boundsOf(i)?.y1 ?? Infinity) >= bottom);
    return [first, end === placed ? count : end];
}

export function paintOnlyVisible(items: readonly Clutter.Actor[], boundsOf: BoundsOf, top: number, bottom: number): void {
    const [first, end] = visibleSpan(items.length, boundsOf, top, bottom);
    // The opacity itself is the state: nothing to keep in step with lists that are trimmed, put aside or rebuilt.
    items.forEach((item, i) => {
        const opacity = i >= first && i < end ? 255 : 0;
        if (item.opacity !== opacity)
            item.opacity = opacity;
    });
}
