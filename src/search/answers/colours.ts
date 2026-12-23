// Colour conversion for the search box: "#3584e4", "rgb(53, 132, 228)", "hsl(213, 77%, 55%)", "colour rebeccapurple".
// Pure (the parser is core/colour.ts); unit-testable with gjs -m (tests/colours.test.js).
//
// Text forms (case-insensitive):
//   #rgb #rgba #rrggbb #rrggbbaa            hex with a "#"
//   rgb(r, g, b) rgba(r, g, b, a)           also space separated, "rgb 53 132 228", "rgb(53 132 228 / 0.8)";
//                                           r g b 0..255 (or 0%..100%), alpha 0..1 or 0%..100%
//   hsl(h, s%, l%) hsla(h, s%, l%, a)       also "hsl 213 77 55"; hue is any number (modulo 360), s l 0..100
//   colour <anything above> | <hex without #> | <CSS name>     "colour rebeccapurple", "color dark slate grey",
//                                           "colour 3584e4". A bare "3584e4" or "red" is not a colour.
// Rows: Hex colour, RGB, HSL (with " · <name>" on the hex row when the colour is exactly a CSS name);
// the format the user typed goes last. Every row carries `swatch`.
//
// Public API:
//   colourAnswers(query): Answer[]      [] unless the whole query is a valid colour

import {type Colour, colourName, parseColour} from '../../core/colour.js';
import type {Answer} from './types.js';

const ICON = 'color-select-symbolic';
const MAX_LENGTH = 80;
const KEYWORD = /^colou?r +(\S.*)$/;

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
    const rr = r / 255, gg = g / 255, bb = b / 255;
    const max = Math.max(rr, gg, bb), min = Math.min(rr, gg, bb);
    const l = (max + min) / 2;
    const d = max - min;
    if (d === 0)
        return [0, 0, Math.round(l * 100)];
    const s = d / (1 - Math.abs(2 * l - 1));
    let h: number;
    if (max === rr)
        h = ((gg - bb) / d + 6) % 6;
    else if (max === gg)
        h = (bb - rr) / d + 2;
    else
        h = (rr - gg) / d + 4;
    return [Math.round(h * 60) % 360, Math.round(s * 100), Math.round(l * 100)];
}

function hex2(n: number): string {
    return (n < 16 ? '0' : '') + n.toString(16);
}

function alphaText(a: number): string {
    return String(parseFloat(a.toFixed(2)));
}

function rows(c: Colour): Answer[] {
    const base = `${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
    const swatch = `#${base}`;
    const hexTitle = `#${(base + (c.a === null ? '' : hex2(Math.round(c.a * 255)))).toUpperCase()}`;
    const [h, s, l] = rgbToHsl(c.r, c.g, c.b);
    const al = c.a === null ? '' : `, ${alphaText(c.a)}`;
    const rgbTitle = c.a === null ? `rgb(${c.r}, ${c.g}, ${c.b})` : `rgba(${c.r}, ${c.g}, ${c.b}${al})`;
    const hslTitle = c.a === null ? `hsl(${h}, ${s}%, ${l}%)` : `hsla(${h}, ${s}%, ${l}%${al})`;
    let hexDesc = 'Hex colour';
    if (c.a === null) {
        const name = c.name ?? colourName(c.r, c.g, c.b);
        if (name)
            hexDesc += ` · ${name}`;
    }
    const all: Array<[string, string, string]> = [
        ['hex', hexTitle, hexDesc], ['rgb', rgbTitle, 'RGB'], ['hsl', hslTitle, 'HSL'],
    ];
    const typedIndex = all.findIndex(r => r[0] === c.typed);
    if (typedIndex >= 0)
        all.push(all.splice(typedIndex, 1)[0]);
    return all.map(([id, title, description]) => ({id, title, copy: title, description, icon: ICON, swatch}));
}

export function colourAnswers(query: string): Answer[] {
    if (query.length > MAX_LENGTH || query.length < 4)
        return [];
    // Cheap reject: a colour starts with "#", "rgb", "hsl" or "colo(u)r".
    const c = query.charCodeAt(0) | 32;
    if (c !== 35 && c !== 114 && c !== 104 && c !== 99)
        return [];
    try {
        let text = query.trim().toLowerCase();
        let keyword = false;
        const k = KEYWORD.exec(text);
        if (k) {
            keyword = true;
            text = k[1].trim();
        }
        const colour = parseColour(text, keyword);
        return colour ? rows(colour) : [];
    } catch {
        return [];
    }
}
