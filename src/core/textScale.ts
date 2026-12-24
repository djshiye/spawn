// What the menu does with large text: GNOME's text-scaling-factor (Settings > Accessibility > Large Text, 1.25 / 1.5 / 2.0)
// times what Spawn's own font size adds. `factor` below is that product (ui/util.ts menuTextFactor).
// No imports: unit-testable (tests/textScale.test.js).
//
// Public API:
//   LARGE_TEXT_FACTOR = 1.25       from here on the menu tags itself "spawn-large-text" and grows its panes
//   isLargeText(factor): boolean
//   THEME_FONT_SIZE = 11           pt, of GNOME's own theme
//   fontFactor(points): number     a font size against the 11 pt of GNOME's own theme (18 -> 1.64); 1 for 0, the theme's own
//   textGrow(factor): number       1 up to 1.24; then half of the extra scale (1.5 -> 1.25, 2 -> 1.5, 3 -> 2, no more after that):
//                                  what the right pane's width is multiplied by, so names fit without the popup growing as
//                                  fast as the font
//   tileGrow(factor): number       px a tile's column aims to be wider with large text. Fewer columns then: a name keeps at
//                                  least the four fifths of its room at 100 % that it can be set smaller to (tileLabel.ts)
//   smallestName(factor): number   how small a tile's name may be set, relative to its full size, so that all of it shows: 0.8,
//                                  and between 100 % and 125 %, where the tiles have not grown yet, the size it has at 100 %
//   categoryColumnGrow(factor): number   px the category column of Classic's All Apps may be wider with large text; the left
//                                  pane grows by as much, so the names get their room and the app names beside them lose none
//   categoryColumnMax(factor, wanted, left): number   px: the widest that column may be in a left pane of `left` px that
//                                  the settings want `wanted` px wide (a small screen may leave it less than both)

export const LARGE_TEXT_FACTOR = 1.25;
/** Beyond this the menu grows no further. */
const MAX_TEXT_FACTOR = 3;
/** The font size of GNOME's theme (and of Orchis), pt. */
export const THEME_FONT_SIZE = 11;

export function isLargeText(factor: number): boolean {
    return Number.isFinite(factor) && factor >= LARGE_TEXT_FACTOR;
}

/** The widest the category column gets at 100 % text. */
const CATEGORY_COLUMN_MAX = 184;
/** `left-panel-width`'s default: a wider pane has room to spare for the category names. */
const DEFAULT_LEFT_WIDTH = 420;
/** What a tile's column grows by for each 100 % of extra text size. */
const TILE_GROW = 62;

const SMALLEST_NAME = 0.8;

export function textGrow(factor: number): number {
    if (!isLargeText(factor))
        return 1;
    return 1 + (Math.min(factor, MAX_TEXT_FACTOR) - 1) * 0.5;
}

export function fontFactor(points: number): number {
    return points > 0 ? points / THEME_FONT_SIZE : 1;
}

export function tileGrow(factor: number): number {
    return Math.round(TILE_GROW * 2 * (textGrow(factor) - 1));
}

export function smallestName(factor: number): number {
    return factor > 1 && !isLargeText(factor) ? SMALLEST_NAME / factor : SMALLEST_NAME;
}

export function categoryColumnGrow(factor: number): number {
    return Math.round(CATEGORY_COLUMN_MAX * (textGrow(factor) - 1));
}

export function categoryColumnMax(factor: number, wanted: number, left: number): number {
    const spare = Math.max(0, left - Math.min(wanted, DEFAULT_LEFT_WIDTH));
    return CATEGORY_COLUMN_MAX + Math.min(categoryColumnGrow(factor), spare);
}
