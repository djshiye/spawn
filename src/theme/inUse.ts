// The menu colours and sizes in use, from what is stored.
//
// The colour and shape keys can hold anything a person, a script or an old import wrote: a text that is no colour,
// a border 400 px wide. The menu then draws the key's default colour and the nearest size it supports, and Settings
// must show exactly that: a row that shows something else misleads, and the first click on it would store it.
// Both sides therefore read the settings through this module.
//
// Pure apart from the settings object it is given; unit-tested in tests/theme.test.js.
//
// Public API:
//   MENU_COLOR_KEYS: Record<field, key>              the eight colour fields of ThemeColors and their settings keys
//   MenuColorKey                                     the keys of that table
//   colorInUse(settings, key): string                the stored colour, or the key's default when it is not a colour
//   menuColorsInUse(settings): ThemeColors           the eleven values the custom colours consist of

import {MENU_BORDER_RADIUS, MENU_BORDER_WIDTH, menuFontSize, within} from '../core/limits.js';
import type {SettingKey, SettingsMap} from '../core/settings.js';
import {sanitizeColor, type ThemeColors} from './css.js';

/** The part of SpawnSettings this module needs. */
export interface StoredSettings {
    get<K extends SettingKey>(key: K): SettingsMap[K];
    getDefault<K extends SettingKey>(key: K): SettingsMap[K];
}

export const MENU_COLOR_KEYS = {
    background: 'menu-background-color',
    foreground: 'menu-foreground-color',
    border: 'menu-border-color',
    separator: 'menu-separator-color',
    itemHoverBg: 'menu-item-hover-bg-color',
    itemHoverFg: 'menu-item-hover-fg-color',
    itemActiveBg: 'menu-item-active-bg-color',
    itemActiveFg: 'menu-item-active-fg-color',
} as const;

export type MenuColorKey = (typeof MENU_COLOR_KEYS)[keyof typeof MENU_COLOR_KEYS];

export function colorInUse(settings: StoredSettings, key: MenuColorKey): string {
    return sanitizeColor(settings.get(key)) ?? settings.getDefault(key);
}

export function menuColorsInUse(settings: StoredSettings): ThemeColors {
    const color = (field: keyof typeof MENU_COLOR_KEYS): string => colorInUse(settings, MENU_COLOR_KEYS[field]);
    return {
        background: color('background'),
        foreground: color('foreground'),
        border: color('border'),
        borderWidth: within(settings.get('menu-border-width'), MENU_BORDER_WIDTH, 1),
        borderRadius: within(settings.get('menu-border-radius'), MENU_BORDER_RADIUS, 14),
        fontSize: menuFontSize(settings.get('menu-font-size')),
        separator: color('separator'),
        itemHoverBg: color('itemHoverBg'),
        itemHoverFg: color('itemHoverFg'),
        itemActiveBg: color('itemActiveBg'),
        itemActiveFg: color('itemActiveFg'),
    };
}
