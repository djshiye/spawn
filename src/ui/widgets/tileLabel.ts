// TileLabel: the name under a tile's icon (pinned tiles, All apps tiles, folder tiles).
//
// With `multi-lined-labels` the label always takes exactly two lines of height, so the tiles of a row
// stay the same height and a long name wraps once before its ellipsis. Clutter.Text measures a wrapped
// AND ellipsized text as one line, so a fixed em height (which depends on the font and the scale) cannot
// be right everywhere; TwoLineLabel doubles the measured line height instead. Lines break between words while every
// word fits the width, so a short name is never chopped into pieces ("Bottl-es"). Pango does not ellipsize a word that
// is wider than a wrapped line (it would draw over the next tile), so when a word does not fit TwoLineLabel first sets
// that name a little smaller if the whole name then fits (down to MIN_SCALE: "Characters" at 150 % text), and otherwise
// breaks inside the word (still two lines, then "…") without a made-up hyphen. Both are markup around the name: St
// replaces clutter_text.attributes with the style's own at every style change, so attributes set there do not last.
//
// Public API:
//   makeTileLabel(text, multiLine): St.Label   a TwoLineLabel when multiLine, else a plain one-line St.Label
//   styleTileLabel(label, multiLine)           ellipsis, and the wrapping setup when multiLine
//   trimRow(tiles)                             two lines of height for the tiles' names, or one when every name fits it:
//                                              for a row with nothing below to line up with (the folder card's last)

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

/** The smallest a name is set to keep a long word whole, relative to its tile label size. */
const MIN_SCALE = 0.8;

class TwoLineLabel extends St.Label {
    static {
        GObject.registerClass(this);
    }

    private _wrapIdle = 0;
    private _wrapKey = '';
    /** One line of the name at full size, px, while it is set smaller; 0: measure. */
    private _fullLine = 0;
    private _lines = 2;

    constructor(params: Partial<St.Label.ConstructorProps>) {
        super(params);
        // Decide the wrapping after the layout pass (changing it during allocation would queue a relayout there).
        this.connect('notify::allocation', () => {
            if (this._wrapIdle !== 0 || this._wrapKey === this._measureKey())
                return;
            this._wrapIdle = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                this._wrapIdle = 0;
                this._syncWrap();
                return GLib.SOURCE_REMOVE;
            });
        });
        this.connect('destroy', () => {
            if (this._wrapIdle)
                GLib.source_remove(this._wrapIdle);
            this._wrapIdle = 0;
        });
    }

    private _measureKey(): string {
        const ct = this.clutter_text;
        return `${ct.get_allocation_box().get_width()}\n${ct.text}\n${ct.font_name}`;
    }

    /** Lines of height the label takes (two, whatever the name needs, unless its row was trimmed). */
    setLines(lines: 1 | 2): void {
        if (lines === this._lines)
            return;
        this._lines = lines;
        this.queue_relayout();
    }

    /** Wrap at words, a little smaller if that keeps a long word whole; otherwise also inside words. */
    private _syncWrap(): void {
        const ct = this.clutter_text;
        if (!ct.get_stage())
            return;
        const key = this._measureKey();
        this._wrapKey = key;
        const width = ct.get_allocation_box().get_width();
        if (width <= 0)
            return;
        // a copy of the text's own layout (its font, at full size), unwrapped, measures one word at a time
        const layout = ct.get_layout()?.copy();
        if (!layout)
            return;
        layout.set_width(-1);
        layout.set_height(-1);
        layout.set_ellipsize(Pango.EllipsizeMode.NONE);
        layout.set_attributes(null);
        const text = ct.text ?? '';
        let widest = 0;
        for (const word of text.split(/\s+/)) {
            if (word === '')
                continue;
            layout.set_text(word, -1);
            widest = Math.max(widest, layout.get_pixel_size()[0]);
        }
        const lineHeight = layout.get_pixel_size()[1];
        let markup: string | null = null;
        let mode = Pango.WrapMode.WORD;
        if (widest > width) {
            const name = GLib.markup_escape_text(text, -1);
            // a hair under the exact ratio: glyph widths are rounded at the smaller size
            const percent = Math.floor(width / widest * 98);
            markup = `<span size="${percent}%">${name}</span>`;
            layout.set_width(width * Pango.SCALE);
            layout.set_wrap(Pango.WrapMode.WORD);
            layout.set_markup(markup, -1);
            if (percent < MIN_SCALE * 100 || layout.get_line_count() > 2) {
                markup = `<span insert_hyphens="no">${name}</span>`;
                mode = Pango.WrapMode.WORD_CHAR;
            }
        }
        // a name set smaller keeps the height of its neighbours: the row's icons and names stay aligned
        this._fullLine = markup ? lineHeight : 0;
        if (ct.line_wrap_mode !== mode)
            ct.line_wrap_mode = mode;
        if (markup)
            ct.set_markup(markup);
        else if (ct.use_markup)
            ct.set_text(text);
    }

    override vfunc_get_preferred_height(forWidth: number): [number, number] {
        const [, nat] = super.vfunc_get_preferred_height(forWidth);
        let pad = 0;
        try {
            const node = this.get_theme_node();
            pad = node.get_vertical_padding() + node.get_border_width(St.Side.TOP) + node.get_border_width(St.Side.BOTTOM);
        } catch {
            // no theme node yet (not on the stage): measure without padding
        }
        const height = Math.ceil(this._lines * (this._fullLine || Math.max(0, nat - pad)) + pad);
        return [height, height];
    }
}

/**
 * One ellipsized line, or (multiLine) up to two wrapped lines, then an ellipsis.
 */
export function styleTileLabel(label: St.Label, multiLine: boolean): void {
    const ct = label.clutter_text;
    ct.ellipsize = Pango.EllipsizeMode.END;
    if (multiLine) {
        ct.line_alignment = Pango.Alignment.CENTER;
        ct.line_wrap = true;
        ct.line_wrap_mode = Pango.WrapMode.WORD;
    }
}

export function makeTileLabel(text: string, multiLine: boolean): St.Label {
    const props = {
        text,
        style_class: 'spawn-tile-label',
        x_align: Clutter.ActorAlign.CENTER,
        x_expand: true,
    };
    const label = multiLine ? new TwoLineLabel(props) : new St.Label(props);
    styleTileLabel(label, multiLine);
    return label;
}

function findLabel(actor: Clutter.Actor): TwoLineLabel | null {
    if (actor instanceof TwoLineLabel)
        return actor;
    for (const child of actor.get_children()) {
        const label = findLabel(child);
        if (label)
            return label;
    }
    return null;
}

export function trimRow(tiles: St.Widget[]): void {
    const labels: TwoLineLabel[] = [];
    let one = true;
    for (const tile of tiles) {
        const label = tile.get_stage() ? findLabel(tile) : null;
        if (!label)
            continue;
        labels.push(label);
        let room = tile.width;
        for (let a = label.get_parent(); a instanceof St.Widget; a = a.get_parent()) {
            const node = a.get_theme_node();
            room -= node.get_horizontal_padding() + node.get_border_width(St.Side.LEFT) + node.get_border_width(St.Side.RIGHT);
            if (a === tile)
                break;
        }
        one &&= label.clutter_text.get_preferred_width(-1)[1] <= room;
    }
    for (const label of labels)
        label.setLines(one ? 1 : 2);
}
