// What the menu does with a large text-scaling-factor (GNOME Settings > Accessibility > Large Text, 1.25 / 1.5 / 2.0).
// No imports: unit-testable (tests/textScale.test.js).
//
// Public API:
//   LARGE_TEXT_FACTOR = 1.25       from here on the menu tags itself "spawn-large-text" and grows its panes
//   isLargeText(factor): boolean
//   textGrow(factor): number       1 up to 1.24; then half of the extra scale (1.5 -> 1.25, 2 -> 1.5, capped at 2.0 -> 1.5):
//                                  what the right pane's width and the grid's tile width are multiplied by, so names fit
//                                  without the popup growing as fast as the font
//   CATEGORY_COLUMN_MAX = 184      px: the widest the category column of Classic's All Apps gets at 100 % text
//   categoryColumnGrow(factor): number   px that column may be wider with large text; the left pane grows by as much, so
//                                  the category names get their room and the app names beside them lose none

export const LARGE_TEXT_FACTOR = 1.25;

export function isLargeText(factor: number): boolean {
    return Number.isFinite(factor) && factor >= LARGE_TEXT_FACTOR;
}

export const CATEGORY_COLUMN_MAX = 184;

export function textGrow(factor: number): number {
    if (!isLargeText(factor))
        return 1;
    return 1 + (Math.min(factor, 2) - 1) * 0.5;
}

export function categoryColumnGrow(factor: number): number {
    return Math.round(CATEGORY_COLUMN_MAX * (textGrow(factor) - 1));
}
