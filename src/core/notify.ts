// Tells the user that something could not be opened or run. The menu has closed by then, so nothing else would.
//
// Public API:
//   notifyFailure(title, detail): void     shows a notification; never throws
//
// Not Main.notifyError(): that also writes both texts to the system log, and they name the user's files, links and
// commands (a link or a command can hold a password).

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {error} from './log.js';

export function notifyFailure(title: string, detail: string): void {
    try {
        Main.notify(title, detail);
    } catch (e) {
        error('showing a notification failed', e);
    }
}
