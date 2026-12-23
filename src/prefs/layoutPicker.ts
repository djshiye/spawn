// The layout setting as two pictures side by side (Classic / Grid) instead of a list of names, like the light / dark
// choice in GNOME Settings. The pictures are symbolic icons (data/layouts): they follow the text colour, so one file
// serves light, dark and high contrast.
//
// Public API:
//   layoutPickerRow(ctx: PrefsContext): Adw.PreferencesRow    bound to `layout-style`; titled "Menu layout" for the
//                                                             window's search

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk?version=4.0';

import type {PrefsContext} from './context.js';
import {lockWith, watch} from './widgets.js';

const LAYOUTS = [
    {value: 'Classic', title: 'Classic', caption: 'A list of apps, with your folders and power buttons beside it', picture: 'layout-classic-symbolic.svg'},
    {value: 'Grid', title: 'Grid', caption: 'Large icons in pages, with everything else in one row below', picture: 'layout-grid-symbolic.svg'},
] as const;

const PICTURE_SIZE = 112;

// The chosen card carries the accent colour as an outline and a tint, not the tint alone (too faint in the light style).
const CSS = `button.spawn-layout-card { padding: 12px; border-radius: 12px; font-weight: normal; }
button.spawn-layout-card:checked {
    background-color: alpha(@accent_bg_color, 0.12);
    box-shadow: inset 0 0 0 2px @accent_bg_color;
}`;
let css: Gtk.CssProvider | null = null;

function installCss(): void {
    const display = Gdk.Display.get_default();
    if (css || !display)
        return;
    css = new Gtk.CssProvider();
    css.load_from_string(CSS);
    Gtk.StyleContext.add_provider_for_display(display, css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
}

export function layoutPickerRow(ctx: PrefsContext): Adw.PreferencesRow {
    installCss();
    const row = new Adw.PreferencesRow({title: 'Menu layout', activatable: false, focusable: false});
    const box = new Gtk.Box({
        spacing: 12, homogeneous: true,
        margin_top: 12, margin_bottom: 12, margin_start: 12, margin_end: 12,
    });
    const cards = LAYOUTS.map(layout => {
        const content = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 6});
        const file = Gio.File.new_for_path(`${ctx.extensionDir}/data/layouts/${layout.picture}`);
        content.append(new Gtk.Image({gicon: Gio.FileIcon.new(file), pixel_size: PICTURE_SIZE, accessible_role: Gtk.AccessibleRole.PRESENTATION}));
        content.append(new Gtk.Label({label: layout.title, css_classes: ['heading']}));
        content.append(new Gtk.Label({
            label: layout.caption, css_classes: ['caption', 'dim-label'],
            wrap: true, justify: Gtk.Justification.CENTER, max_width_chars: 26,
        }));
        const card = new Gtk.ToggleButton({child: content, css_classes: ['flat', 'spawn-layout-card']});
        card.update_property([Gtk.AccessibleProperty.LABEL, Gtk.AccessibleProperty.DESCRIPTION], [layout.title, layout.caption]);
        box.append(card);
        return card;
    });
    // one group: choosing a card releases the other, and the chosen one cannot be switched off
    cards[1].set_group(cards[0]);
    const sync = (): void => {
        const i = LAYOUTS.findIndex(l => l.value === ctx.settings.get('layout-style'));
        cards[i]?.set_active(true);
    };
    sync();
    cards.forEach((card, i) => card.connect('toggled', () => {
        if (card.active && ctx.settings.get('layout-style') !== LAYOUTS[i].value)
            ctx.settings.set('layout-style', LAYOUTS[i].value);
    }));
    lockWith(ctx, row, 'layout-style');
    watch(ctx, row, ['layout-style'], sync);
    row.set_child(box);
    return row;
}
