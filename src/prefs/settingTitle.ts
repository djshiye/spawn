// The title of a setting in lists that name many of them (the ArcMenu import, what a backup leaves out).
//
// Public API:
//   settingTitle(settings, key): string   the <summary> of the key in the compiled schema; a key the schema does not
//                                         have gets its own name, tidied up
//   prettyKey(key): string                "menu-button-icon-size" -> "Menu button icon size"

import type {SpawnSettings} from '../core/settings.js';

export function prettyKey(key: string): string {
    const words = key.replace(/[-_]+/g, ' ').trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

export function settingTitle(settings: SpawnSettings, key: string): string {
    const schema = settings.raw.settings_schema;
    return (schema?.has_key(key) ? schema.get_key(key).get_summary() : null) || prettyKey(key);
}
