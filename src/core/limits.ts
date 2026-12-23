// Sane bounds for the numeric settings a hand-edit (dconf-editor, a script) can push to absurd values: a huge
// panel button icon or padding takes over the top bar, an enormous app icon size leaves no room for a single
// pinned row. The schema has the same bounds as <range>s (GSettings then falls back to the default for a stored
// value outside them); the code clamps as well, because a dictionary value (icon-size-grid) has no range and
// because a clamp costs nothing.
//
// This module has no imports so it is usable from unit tests under gjs -m.
//
// Public API:
//   BUTTON_ICON_SIZE / BUTTON_PADDING / ICON_SIZE / GRID_ICON_SIZE   {min, max} bounds
//   SMALLEST_ICON                                  the smallest icon the buttons of an icon-size-* row in Settings lead to
//   MENU_BORDER_WIDTH / MENU_BORDER_RADIUS / MENU_FONT_SIZE / SEARCH_RADIUS / ARROW_RISE /
//   BUTTON_BORDER_WIDTH / BUTTON_BORDER_RADIUS     the same for the shape settings, whose keys have no <range> in the
//                                                  schema: the theme CSS, the presets and Settings all use these
//   within(value, bounds, fallback): number        `value` as the menu uses it: rounded, limited to `bounds`
//   menuFontSize(value): number                    menu-font-size: 0 or less = the theme's own size (0), else 6 to 30 pt
//   clampInt(value, min, max, fallback): number    `value` rounded and limited to [min, max]; `fallback` for NaN
//   buttonIconSize(value): number                  panel button icon size, 8 to 64 px
//   buttonPadding(value): number                   panel button horizontal padding, -1 (theme default) or 0 to 64 px
//   iconSize(value, fallback): number              an icon-size-* setting: <= 0 means `fallback`, else at most 128 px
//   gridIconSize(value, fallback): number          the pinned grid's icon size: <= 0 means `fallback`, else 16 to 128 px

export const BUTTON_ICON_SIZE = {min: 8, max: 64} as const;
export const BUTTON_PADDING = {min: -1, max: 64} as const;
export const ICON_SIZE = {min: -1, max: 128} as const;
export const GRID_ICON_SIZE = {min: 16, max: 128} as const;
/** Settings goes from "Default" or "Hidden" straight to this size: a smaller icon is only a dot. One stored elsewhere is still used. */
export const SMALLEST_ICON = BUTTON_ICON_SIZE.min;

export interface Bounds {readonly min: number; readonly max: number}

export const MENU_BORDER_WIDTH: Bounds = {min: 0, max: 20};
export const MENU_BORDER_RADIUS: Bounds = {min: 0, max: 60};
export const MENU_FONT_SIZE: Bounds = {min: 6, max: 30};
export const SEARCH_RADIUS: Bounds = {min: 0, max: 60};
/** The popup's distance from the panel: a negative one would pull the menu over the panel and off the screen edge. */
export const ARROW_RISE: Bounds = {min: 0, max: 50};
export const BUTTON_BORDER_WIDTH: Bounds = {min: 0, max: 20};
export const BUTTON_BORDER_RADIUS: Bounds = {min: 0, max: 100};

export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
    const n = typeof value === 'number' ? value : Number.NaN;
    if (!Number.isFinite(n))
        return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
}

export function within(value: unknown, bounds: Bounds, fallback: number): number {
    return clampInt(value, bounds.min, bounds.max, fallback);
}

export function menuFontSize(value: unknown): number {
    return typeof value === 'number' && value > 0 ? within(value, MENU_FONT_SIZE, 0) : 0;
}

export function buttonIconSize(value: unknown): number {
    return clampInt(value, BUTTON_ICON_SIZE.min, BUTTON_ICON_SIZE.max, 20);
}

export function buttonPadding(value: unknown): number {
    const v = clampInt(value, BUTTON_PADDING.min, BUTTON_PADDING.max, -1);
    return v < 0 ? -1 : v;
}

export function iconSize(value: unknown, fallback: number): number {
    const v = clampInt(value, ICON_SIZE.min, ICON_SIZE.max, -1);
    return v > 0 ? v : fallback;
}

export function gridIconSize(value: unknown, fallback: number): number {
    const v = clampInt(value, -1, GRID_ICON_SIZE.max, -1);
    return v > 0 ? Math.max(GRID_ICON_SIZE.min, v) : fallback;
}
