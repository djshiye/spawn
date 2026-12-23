// The "Back up and restore" group (shown as "Your settings" on the About page): two buttons with a file chooser each, a confirmation
// dialog before anything is replaced, and a toast with Undo afterwards. The logic and the file format live in
// backup.ts. "Bring Back" does the same as that Undo once the toast has gone (previousSettings.ts).
//
// Public API:
//   backupGroup(ctx: PrefsContext): Adw.PreferencesGroup   Back up, Restore, Reset all settings and Bring back
//   replacedAll(ctx, message, by, undo): void   say that all settings were replaced (by a "restore", "reset" or "import")
//                                           and offer the way back
//   restoreFrom(ctx, file): Promise<void>   read (asynchronously), validate, confirm and apply one backup file (also used by the dev checks)
//   confirmRestore(ctx, plan, apply): void  the question before that; `apply` is called when the answer is yes

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import Pango from 'gi://Pango';

import {
    applyBackup,
    createBackup,
    DEFAULT_BACKUP_NAME,
    describePlan,
    emptyPlan,
    parseBackup,
    type PlanNote,
    planNotes,
    readBackupFileAsync,
    type RestorePlan,
    writeBackupFileAsync,
} from './backup.js';
import {freshPins} from '../core/firstRun.js';
import {realProbe} from '../core/firstRunSeed.js';
import type {PrefsContext} from './context.js';
import type {WayBack} from './previousSettings.js';
import {label, toast} from './widgets.js';

function version(ctx: PrefsContext): string {
    return String(ctx.metadata['version-name'] ?? ctx.metadata['version'] ?? '');
}

function jsonFilters(): Gio.ListStore {
    const json = new Gtk.FileFilter({name: 'Spawn settings (*.json)'});
    json.add_suffix('json');
    json.add_mime_type('application/json');
    const store = new Gio.ListStore({item_type: Gtk.FileFilter.$gtype});
    store.append(json);
    return store;
}

function failure(ctx: PrefsContext, heading: string, body: string): void {
    const dialog = new Adw.AlertDialog({heading, body});
    dialog.add_response('close', 'Close');
    dialog.set_close_response('close');
    dialog.present(ctx.window);
}

function backUp(ctx: PrefsContext, onSaved?: () => void): void {
    const dialog = new Gtk.FileDialog({
        title: 'Back Up Settings',
        accept_label: 'Save',
        initial_name: DEFAULT_BACKUP_NAME,
        filters: jsonFilters(),
    });
    dialog.save(ctx.window, null, (_d, res) => {
        let file: Gio.File | null;
        try {
            file = dialog.save_finish(res);
        } catch {
            return; // dismissed
        }
        if (!file)
            return;
        (async () => writeBackupFileAsync(file, createBackup(ctx.settings, version(ctx))))().then(
            () => {
                toast(ctx, 'Settings backed up');
                onSaved?.();
            },
            (e: unknown) => failure(ctx, 'Backing Up Failed', `The file could not be written: ${(e as Error).message}`));
    });
}

function goBack(ctx: PrefsContext, way: WayBack): void {
    try {
        if (way.goBack())
            toast(ctx, 'Previous settings brought back');
    } catch (e) {
        failure(ctx, 'Bringing Back Failed', (e as Error).message);
    }
}

export function replacedAll(ctx: PrefsContext, message: string, by: string, undo: () => void): void {
    const way = ctx.previous.add(by, undo);
    toast(ctx, message, () => goBack(ctx, way));
}

/**
 * Every shortcut has a row of its own: with all of them in one, a long list opened at its end, and the keyboard could not
 * reach its middle. The arrow keys go through the rows, Tab leads on to the buttons.
 */
function noteList(notes: readonly PlanNote[]): Gtk.ListBox {
    const list = new Gtk.ListBox({css_classes: ['boxed-list'], selection_mode: Gtk.SelectionMode.NONE, tab_behavior: Gtk.ListTabBehavior.ITEM});
    for (const {title, detail, lines = []} of notes) {
        list.append(new Adw.ActionRow({use_markup: false, title, subtitle: detail}));
        for (const line of lines) {
            const text = new Gtk.Label({
                label: line, xalign: 0, wrap: true, wrap_mode: Pango.WrapMode.WORD_CHAR, css_classes: ['caption'],
                margin_top: 6, margin_bottom: 6, margin_start: 12, margin_end: 12,
            });
            const row = new Gtk.ListBoxRow({child: text, activatable: false});
            label(row, line);
            list.append(row);
        }
    }
    return list;
}

/** A question whose list names what the plan adds that can run, and what it leaves out. */
function planDialog(plan: RestorePlan, heading: string, body: string): Adw.AlertDialog {
    const dialog = new Adw.AlertDialog({heading, body});
    const notes = planNotes(plan);
    if (notes.length > 0)
        dialog.set_extra_child(noteList(notes));
    return dialog;
}

export function confirmRestore(ctx: PrefsContext, plan: RestorePlan, apply: () => void): void {
    const dialog = planDialog(plan, 'Restore Settings?',
        `This replaces your current Spawn settings, pinned apps and folders. ${describePlan(plan)}`);
    dialog.add_response('cancel', 'Cancel');
    dialog.add_response('restore', 'Restore');
    dialog.set_response_appearance('restore', Adw.ResponseAppearance.DESTRUCTIVE);
    dialog.set_default_response('cancel');
    dialog.set_close_response('cancel');
    dialog.connect('response', (_d: Adw.AlertDialog, id: string) => {
        if (id === 'restore')
            apply();
    });
    dialog.present(ctx.window);
}

/** About > Reset All Settings…: the same undoable apply path as a restore, with an empty plan. */
function resetAll(ctx: PrefsContext): void {
    const plan = emptyPlan(ctx.settings);
    const dialog = planDialog(plan, 'Reset All Settings?',
        'Pinned apps, folders, shortcuts and colours go back to the defaults. You can undo it until you close Settings.');
    dialog.add_response('cancel', 'Cancel');
    dialog.add_response('backup', 'Back Up First\u2026');
    dialog.add_response('reset', 'Reset');
    dialog.set_response_appearance('reset', Adw.ResponseAppearance.DESTRUCTIVE);
    dialog.set_default_response('cancel');
    dialog.set_close_response('cancel');
    dialog.connect('response', (_d: Adw.AlertDialog, id: string) => {
        if (id === 'backup') {
            // once the backup is saved, ask again: nothing is reset without a second, explicit answer
            backUp(ctx, () => resetAll(ctx));
            return;
        }
        if (id !== 'reset')
            return;
        try {
            // The pinned apps go back to what a brand-new profile gets (core/firstRun.ts), not to the schema's
            // fixed list, which can name apps this computer does not have.
            const pins = freshPins(realProbe);
            if (pins.length > 0)
                plan.values.set('pinned-apps', new GLib.Variant('aa{ss}', pins.map(id => ({id}))));
            const result = applyBackup(ctx.settings, plan);
            replacedAll(ctx, plan.locked.length > 0 ? 'Settings reset, except the locked ones' : 'All settings reset', 'reset',
                () => ctx.settings.restore(result.undo));
        } catch (e) {
            failure(ctx, 'Resetting Failed', `Your settings were kept: ${(e as Error).message}`);
        }
    });
    dialog.present(ctx.window);
}

export async function restoreFrom(ctx: PrefsContext, file: Gio.File): Promise<void> {
    let plan: RestorePlan;
    try {
        const parsed = parseBackup(await readBackupFileAsync(file), ctx.settings);
        if (!parsed.ok) {
            failure(ctx, 'Cannot Restore', `${parsed.error} Nothing was changed.`);
            return;
        }
        plan = parsed.plan;
    } catch (e) {
        failure(ctx, 'Cannot Restore', `${(e as Error).message} Nothing was changed.`);
        return;
    }
    confirmRestore(ctx, plan, () => {
        try {
            const result = applyBackup(ctx.settings, plan);
            replacedAll(ctx, 'Settings restored', 'restore', () => ctx.settings.restore(result.undo));
        } catch (e) {
            failure(ctx, 'Restoring Failed', `Your previous settings were kept: ${(e as Error).message}`);
        }
    });
}

function restore(ctx: PrefsContext): void {
    const dialog = new Gtk.FileDialog({title: 'Restore Settings', accept_label: 'Open', filters: jsonFilters()});
    dialog.open(ctx.window, null, (_d, res) => {
        let file: Gio.File | null;
        try {
            file = dialog.open_finish(res);
        } catch {
            return; // dismissed
        }
        if (file)
            void restoreFrom(ctx, file);
    });
}

export function backupGroup(ctx: PrefsContext): Adw.PreferencesGroup {
    const g = new Adw.PreferencesGroup({
        title: 'Back Up and Restore',
        description: 'Save your settings, pinned apps and folders to one file, for a new computer or a fresh install.',
    });
    const row = (title: string, subtitle: string, text: string, onClick: () => void, css: string[] = []): Adw.ActionRow => {
        const r = new Adw.ActionRow({title, subtitle});
        const button = new Gtk.Button({label: text, valign: Gtk.Align.CENTER, css_classes: css});
        label(button, title);
        button.connect('clicked', onClick);
        r.add_suffix(button);
        r.set_activatable_widget(button);
        return r;
    };
    g.add(row('Back up settings', 'Saves a backup file that only you can read', 'Back Up…', () => backUp(ctx)));
    const restoring = row('Restore settings', 'Replaces the current settings from a backup file; you can undo it afterwards', 'Restore…', () => restore(ctx));
    g.add(restoring);
    g.add(row('Reset all settings', 'Puts every setting, pinned app and folder back to the defaults', 'Reset…', () => resetAll(ctx), ['destructive-action']));

    const {previous} = ctx;
    const back = row('Bring back previous settings', '', 'Bring Back', () => {
        if (previous.last)
            goBack(ctx, previous.last);
        if (!back.visible)
            restoring.grab_focus(); // the focus was on the button that has just gone
    });
    const offer = (): void => {
        back.visible = previous.last !== null;
        if (previous.last)
            back.set_subtitle(`As they were before the ${previous.last.replacedBy}; kept until you close Settings`);
    };
    previous.onChanged = offer;
    offer();
    g.add(back);
    return g;
}
