// Shared context handed to every preferences page. Prefs run in a separate process (no
// Main, no global): only gi:// and the prefs resource modules may be imported from prefs/.
//
// Public API:
//   PrefsContext: {settings: SpawnSettings, extensionDir: string, window: Adw.PreferencesWindow,
//                  metadata: Record<string, unknown>,     (metadata.json fields)
//                  previous: PreviousSettings,            (what a restore, reset or import replaced)
//                  toasts?: ToastHost}                    (set by dialogContext() in widgets.ts for a dialog's content)

import type Adw from 'gi://Adw';

import type {SpawnSettings} from '../core/settings.js';
import type {PreviousSettings} from './previousSettings.js';

/** Where toast() shows its toasts while a dialog is open (a toast on the window is drawn under the dialog). */
export interface ToastHost {
    show(toast: Adw.Toast, message: string, undo?: () => void): void;
}

export interface PrefsContext {
    settings: SpawnSettings;
    extensionDir: string;
    window: Adw.PreferencesWindow;
    metadata: Record<string, unknown>;
    previous: PreviousSettings;
    toasts?: ToastHost;
}
