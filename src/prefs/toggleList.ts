// A list of switches for an a(ib) setting ((id, enabled) pairs, read as core/toggles.ts describes): the category quick
// links, which can be moved (the order of the list is the order on screen), and the power buttons, which cannot (the
// menu always shows them from harmless to drastic).
//
// Public API:
//   toggleListGroup(ctx, spec): Adw.PreferencesGroup
//   ToggleListSpec: {key ('power-options' | 'arcmenu-extra-categories-links'), title, description,
//                    items: [id, title, icon][], fallbackIcon, resetKeys (the group's Reset button),
//                    resetMessage (its Undo toast), fixedOrder? (ids: listed in this order, without arrows),
//                    subtitles? (by id), extraRows? (rows appended after the toggles)}
//   Rows are rebuilt on every change; the focus returns to the switch / arrow button that was used.

import Adw from 'gi://Adw';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';

import type {SettingKey} from '../core/settings.js';
import {listToggles, mergeToggles, type Toggle} from '../core/toggles.js';
import type {PrefsContext} from './context.js';
import {label, listIcon, lockWith, resetButton, resetWithUndo, watch} from './widgets.js';

export interface ToggleListSpec {
    key: 'power-options' | 'arcmenu-extra-categories-links';
    title: string;
    description: string;
    items: ReadonlyArray<readonly [number, string, string]>;
    /** Shown for an item whose icon the icon theme lacks. */
    fallbackIcon: string;
    /** The menu always shows the items in this order (ids), whatever the stored one is. */
    fixedOrder?: readonly number[];
    /** One-line explanations shown under the title of some items, by item id. */
    subtitles?: Readonly<Record<number, string>>;
    resetKeys: readonly SettingKey[];
    resetMessage: string;
    /** Extra rows appended to the group after the toggle rows (covered by the Reset button via resetKeys). */
    extraRows?: Gtk.Widget[];
}

export function toggleListGroup(ctx: PrefsContext, spec: ToggleListSpec): Adw.PreferencesGroup {
    const {key, fixedOrder} = spec;
    const known = spec.items.map(([id]) => id);
    const g = new Adw.PreferencesGroup({title: spec.title, description: spec.description});
    let rows: Adw.ActionRow[] = [];
    // Rows are rebuilt on every change; remember which button to focus again afterwards.
    const buttons = new Map<string, Gtk.Widget>();
    let pendingFocus: string[] | null = null;
    const current = (): Toggle[] => listToggles(ctx.settings.get(key), known);
    const store = (next: Toggle[]): boolean => ctx.settings.set(key, mergeToggles(ctx.settings.get(key), next, known));

    const build = (): void => {
        for (const row of rows)
            g.remove(row);
        for (const row of spec.extraRows ?? []) {
            if (row.get_parent())
                g.remove(row);
        }
        rows = [];
        buttons.clear();
        const list = current();
        if (fixedOrder)
            list.sort(([a], [b]) => fixedOrder.indexOf(a) - fixedOrder.indexOf(b));
        list.forEach(([id, enabled], index) => {
            const [, title, icon] = spec.items[known.indexOf(id)] as readonly [number, string, string];
            const row = new Adw.ActionRow({title});
            const hint = spec.subtitles?.[id];
            if (hint)
                row.set_subtitle(hint);
            row.add_prefix(listIcon(icon, spec.fallbackIcon));
            const toggle = new Gtk.Switch({valign: Gtk.Align.CENTER, active: enabled});
            label(toggle, `Show ${title}`);
            toggle.connect('notify::active', () => {
                pendingFocus = [`sw:${index}`]; // storing it rebuilds the rows, this very switch included
                store(current().map(([i, on]): Toggle => [i, i === id ? toggle.active : on]));
            });
            buttons.set(`sw:${index}`, toggle);
            if (!fixedOrder) {
                const move = (delta: number): void => {
                    const next = current();
                    const [item] = next.splice(index, 1);
                    next.splice(index + delta, 0, item as Toggle);
                    pendingFocus = delta < 0 ? [`up:${index + delta}`, `down:${index + delta}`] : [`down:${index + delta}`, `up:${index + delta}`];
                    store(next);
                };
                const up = new Gtk.Button({icon_name: 'go-up-symbolic', valign: Gtk.Align.CENTER, css_classes: ['flat'], tooltip_text: 'Move up', sensitive: index > 0});
                label(up, `Move ${title} up`);
                up.connect('clicked', () => move(-1));
                const down = new Gtk.Button({icon_name: 'go-down-symbolic', valign: Gtk.Align.CENTER, css_classes: ['flat'], tooltip_text: 'Move down', sensitive: index < list.length - 1});
                label(down, `Move ${title} down`);
                down.connect('clicked', () => move(1));
                buttons.set(`up:${index}`, up);
                buttons.set(`down:${index}`, down);
                row.add_suffix(up);
                row.add_suffix(down);
            }
            row.add_suffix(toggle);
            row.set_activatable_widget(toggle);
            lockWith(ctx, row, key);
            g.add(row);
            rows.push(row);
        });
        for (const row of spec.extraRows ?? [])
            g.add(row);
        const wanted = pendingFocus;
        pendingFocus = null;
        const target = wanted?.map(k => buttons.get(k)).find(b => b?.get_sensitive());
        if (target)
            GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                target.grab_focus();
                return GLib.SOURCE_REMOVE;
            });
    };
    build();
    watch(ctx, g, [key], build);

    const reset = resetButton(ctx, spec.title, spec.resetKeys, () => resetWithUndo(ctx, spec.resetKeys, spec.resetMessage));
    g.set_header_suffix(reset);
    return g;
}
