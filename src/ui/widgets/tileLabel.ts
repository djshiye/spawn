// TileLabel: the name under a tile's icon (pinned tiles, All apps tiles, folder tiles).
//
// With `multi-lined-labels` the label always takes exactly two lines of height, so the tiles of a row
// stay the same height and a long name wraps once before its ellipsis. Clutter.Text measures a wrapped
// AND ellipsized text as one line, so a fixed em height (which depends on the font and the scale) cannot
// be right everywhere; TwoLineLabel doubles the measured line height instead. Lines break between words while every
// word fits the width, so a short name is never chopped into pieces ("Bottl-es"). A name that does not fit its two lines
// that way is set a little smaller if the whole name then fits (down to smallestName(): "Characters" at 150 % text, "Visual
// Studio Code" at 200 %). Otherwise it ends in "…"; Pango does not ellipsize a word that is wider than a wrapped line (it
// would draw over the next tile), so such a word is broken, without a made-up hyphen. Both are markup around the name:
// St replaces clutter_text.attributes with the style's own at every style change, so attributes set there do not last.
//
// Public API:
//   makeTileLabel(text, multiLine): St.Label   a TwoLineLabel when multiLine, else a plain one-line St.Label
//   styleTileLabel(label, multiLine)           ellipsis, and the wrapping setup when multiLine
//   trimRow(tiles)                             two lines of height for the tiles' names, or one when every name fits it:
//                                              the rows of the folder card

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {smallestName, THEME_FONT_SIZE} from '../../core/textScale.js';
import {directText, makeLabel} from './label.js';

/** The size of .spawn-tile-label (stylesheet.css, 0.92em) at 100 % text size, px. */
const NORMAL_SIZE = 0.92 * THEME_FONT_SIZE * 96 / 72;

/** What is left of `width` inside the actor's padding and borders. */
function contentWidth(actor: St.Widget, width: number): number {
    const node = actor.get_theme_node();
    return width - node.get_horizontal_padding() - node.get_border_width(St.Side.LEFT) - node.get_border_width(St.Side.RIGHT);
}

class TwoLineLabel extends St.Label {
    static {
        GObject.registerClass(this);
    }

    private _wrapIdle = 0;
    /** The room, and the name (_nameKey), the wrapping was last decided for. */
    private _wrapRoom = 0;
    private _wrapName = '';
    /** One line of the name at full size, px, while it is set smaller; 0: measure. */
    private _fullLine = 0;
    private _lines = 2;

    constructor(params: Partial<St.Label.ConstructorProps>) {
        super(directText(params));
        this.connect('notify::allocation', () => {
            if (this._wrapRoom !== this._room() || this._wrapName !== this._nameKey())
                this._queueWrap();
        });
        this.connect('destroy', () => {
            if (this._wrapIdle)
                GLib.source_remove(this._wrapIdle);
            this._wrapIdle = 0;
        });
    }

    /** The widest the name can be: the tile's room, not the label's own width (a name set smaller has a narrower label). */
    private _room(): number {
        const parent = this.get_parent();
        if (!(parent instanceof St.Widget) || !this.get_stage())
            return 0;
        return contentWidth(parent, parent.width) - this.get_theme_node().get_horizontal_padding();
    }

    /** How much larger than at 100 % the name's font is, whether by GNOME's text size or by our own font size. */
    private _textFactor(): number {
        // (from its name: a description of our own, not one that the style owns)
        const font = Pango.FontDescription.from_string(this.clutter_text.font_name ?? '');
        const scale = St.ThemeContext.get_for_stage(global.stage as Clutter.Stage).scale_factor;
        return font.get_size_is_absolute() ? font.get_size() / Pango.SCALE / scale / NORMAL_SIZE : 1;
    }

    /** What the size of the name depends on. */
    private _nameKey(): string {
        const ct = this.clutter_text;
        return `${ct.text}\n${ct.font_name}\n${ct.get_resource_scale()}`;
    }

    /** Decide the wrapping after the layout pass (changing it during allocation would queue a relayout there). */
    private _queueWrap(): void {
        if (this._wrapIdle !== 0)
            return;
        this._wrapIdle = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._wrapIdle = 0;
            this._syncWrap(this._room());
            return GLib.SOURCE_REMOVE;
        });
    }

    /** Fit the name to `width` px now; true when it takes one line. */
    fit(width: number): boolean {
        this.ensure_style();   // a new tile has no font yet
        if (this._wrapRoom !== width || this._wrapName !== this._nameKey())
            this._syncWrap(width);
        return this.clutter_text.get_preferred_width(-1)[1] <= width;
    }

    /** Lines of height the label takes (two, whatever the name needs, unless its row was trimmed). */
    setLines(lines: 1 | 2): void {
        if (lines === this._lines)
            return;
        this._lines = lines;
        this.queue_relayout();
    }

    /** Wrap at words, a little smaller if the whole name fits that way; otherwise also inside words. */
    private _syncWrap(width: number): void {
        const ct = this.clutter_text;
        if (!ct.get_stage())
            return;
        this._wrapRoom = width;
        this._wrapName = this._nameKey();
        if (width <= 0)
            return;
        const text = ct.text ?? '';
        // measured at full size, by the actor itself: on a high-resolution screen it lays its text out at the screen's
        // scale, which is up to 7 % narrower than the same text in a layout of its own
        if (ct.use_markup)
            ct.set_text(text);
        const full = ct.get_preferred_width(-1)[1];
        const lineHeight = ct.get_preferred_height(-1)[1];
        const fitted = full > width ? this._fitName(text, width, full) : null;
        const markup = fitted?.markup ?? null;
        const mode = fitted?.mode ?? Pango.WrapMode.WORD;
        // a name set smaller keeps the height of its neighbours: the row's icons and names stay aligned
        this._fullLine = markup ? lineHeight : 0;
        if (ct.line_wrap_mode !== mode)
            ct.line_wrap_mode = mode;
        if (markup)
            ct.set_markup(markup);
    }

    /** The markup and wrapping that `text` (`full` px wide on one line) needs in two lines of `width` px; null: none. */
    private _fitName(text: string, width: number, full: number): {markup: string; mode: Pango.WrapMode} | null {
        // a copy of the text's own layout (its font, at full size), unwrapped, measures one word at a time
        const layout = this.clutter_text.get_layout()?.copy();
        if (!layout)
            return null;
        layout.set_width(-1);
        layout.set_height(-1);
        layout.set_ellipsize(Pango.EllipsizeMode.NONE);
        layout.set_attributes(null);
        layout.set_text(text, -1);
        // the room in the copy's own pixels (see _syncWrap)
        const room = width * layout.get_pixel_size()[0] / full;
        let widest = 0;
        for (const word of text.split(/\s+/)) {
            if (word === '')
                continue;
            layout.set_text(word, -1);
            widest = Math.max(widest, layout.get_pixel_size()[0]);
        }
        const name = GLib.markup_escape_text(text, -1);
        layout.set_width(room * Pango.SCALE);
        layout.set_wrap(Pango.WrapMode.WORD);
        const at = (percent: number) => `<span size="${percent}%">${name}</span>`;
        const fits = (percent: number) => {
            layout.set_markup(at(percent), -1);
            // (a word wider than the room still takes one line, and glyph widths do not shrink evenly with the size)
            return layout.get_line_count() <= 2 && layout.get_pixel_size()[0] <= room;
        };
        // the largest its widest word allows: a hair under the exact ratio, the widths are rounded
        let largest = widest <= room ? 100 : Math.floor(room / widest * 98);
        let smallest = Math.floor(smallestName(this._textFactor()) * 100);
        if (largest >= smallest && fits(largest))
            return largest === 100 ? null : {markup: at(largest), mode: Pango.WrapMode.WORD};
        if (largest < smallest || !fits(smallest))
            return widest <= room ? null : {markup: `<span insert_hyphens="no">${name}</span>`, mode: Pango.WrapMode.WORD_CHAR};
        while (smallest < largest) {
            const middle = Math.ceil((smallest + largest) / 2);
            if (fits(middle))
                smallest = middle;
            else
                largest = middle - 1;
        }
        return {markup: at(smallest), mode: Pango.WrapMode.WORD};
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
        // Another text, font or text size since the name was fitted. Its box may stay the same (then there is no
        // notify::allocation), but it is always measured again, so have it fitted again from here.
        const stale = this._wrapName !== this._nameKey();
        if (stale)
            this._queueWrap();
        const height = Math.ceil(this._lines * (!stale && this._fullLine || Math.max(0, nat - pad)) + pad);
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
    const label = multiLine ? new TwoLineLabel(props) : makeLabel(props);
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
            room = contentWidth(a, room);
            if (a === tile)
                break;
        }
        one = label.fit(contentWidth(label, room)) && one;
    }
    for (const label of labels)
        label.setLines(one ? 1 : 2);
}
