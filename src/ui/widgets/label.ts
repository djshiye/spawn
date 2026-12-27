// makeLabel: a St.Label that paints its text straight into the menu.
//
// St.Label asks Clutter to draw every label into a picture of its own first (offscreen_redirect ALWAYS). That picture is
// as wide as the label's room, not its text, has a depth buffer on top, and stays for as long as the label lives: about
// 100 KB for each row of All Apps, and about 300 KB on a high-resolution screen at 200 %. Text is cheap to draw from the
// shared glyph cache, so Spawn's labels turn it off. tests/label.test.js keeps every label going through here.
//
// Public API:
//   makeLabel(props): St.Label      instead of new St.Label(props)
//   directText(props): props        the same for a subclass of St.Label (tileLabel.ts)

import type Clutter from 'gi://Clutter';
import St from 'gi://St';

type LabelProps = Partial<St.Label.ConstructorProps>;

/** No redirect at all (the enumeration has no name for 0). */
const DIRECT = 0 as Clutter.OffscreenRedirect;

export function directText(props: LabelProps): LabelProps {
    return {offscreen_redirect: DIRECT, ...props};
}

export function makeLabel(props: LabelProps): St.Label {
    return new St.Label(directText(props));
}
