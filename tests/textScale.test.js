// Large text: when the menu grows and by how much.
import {categoryColumnGrow, categoryColumnMax, fontFactor, isLargeText, smallestName, textGrow, tileGrow} from '../build/core/textScale.js';
import {assert, assertEquals, run, test} from './harness.js';

test('100 % and 125 % below the threshold change nothing', () => {
    assertEquals(textGrow(1), 1);
    assertEquals(textGrow(1.2), 1);
    assertEquals(isLargeText(1.2), false);
});

test('large text grows by half of the extra scale, up to 300 %', () => {
    assertEquals(textGrow(1.25), 1.125);
    assertEquals(textGrow(1.5), 1.25);
    assertEquals(textGrow(2), 1.5);
    assertEquals(textGrow(3), 2);
    assertEquals(textGrow(5), 2);
});

test('the category column and the left pane grow together, not at all below 125 %', () => {
    assertEquals(categoryColumnGrow(1), 0);
    assertEquals(categoryColumnGrow(1.2), 0);
    assertEquals(categoryColumnGrow(1.25), 23);
    assertEquals(categoryColumnGrow(2), 92);
});

test('a wide left pane has room for the category names even where the screen lets it grow no further', () => {
    assertEquals(categoryColumnMax(1, 420, 420), 184);
    assertEquals(categoryColumnMax(1, 700, 700), 184);
    assertEquals(categoryColumnMax(2, 420, 512), 276);
    assertEquals(categoryColumnMax(2, 700, 692), 276);
    // the apps beside it lose nothing in a pane that could not grow, or only by a little
    assertEquals(categoryColumnMax(2, 420, 420), 184);
    assertEquals(categoryColumnMax(2, 420, 450), 214);
    assertEquals(categoryColumnMax(2, 420, 380), 184);
    assertEquals(categoryColumnMax(2, 340, 432), 276);
});

test('large text makes tiles wider: a name keeps four fifths of its room at 100 %', () => {
    const grid = 640 - 32;                    // the Grid layout's pane without its gutters
    const room = factor => {
        const columns = Math.floor(grid / (88 + tileGrow(factor)));
        return (Math.floor(grid / columns) - 18) / factor;   // (less the tile's margin and padding)
    };
    assertEquals(tileGrow(1), 0);
    assertEquals(tileGrow(1.2), 0);
    for (let factor = 1.25; factor <= 2.5; factor += 0.05)
        assert(room(factor) >= 0.8 * room(1), `${Math.round(factor * 100)} %: ${room(factor)} of ${room(1)} px`);
});

test('the default Classic pane keeps three tile columns with large text', () => {
    for (let factor = 1.25; factor <= 2; factor += 0.05)
        assertEquals(Math.floor((420 + categoryColumnGrow(factor) - 32) / (88 + tileGrow(factor))), 3);
});

test("Spawn's own font size counts against the theme's 11 pt", () => {
    assertEquals(fontFactor(0), 1);
    assertEquals(fontFactor(11), 1);
    assertEquals(fontFactor(22), 2);
    assert(isLargeText(fontFactor(14)) && !isLargeText(fontFactor(13)), '14 pt is large text, 13 pt is not');
});

test('a name that is whole at 100 % is whole up to 125 %, where the tiles start to grow', () => {
    assertEquals(smallestName(1), 0.8);
    assertEquals(smallestName(0.7), 0.8);
    for (let factor = 1.05; factor < 1.25; factor += 0.05)
        assert(Math.abs(smallestName(factor) * factor - 0.8) < 1e-9, `${factor}: ${smallestName(factor)}`);
    assertEquals(smallestName(1.25), 0.8);
    assertEquals(smallestName(2), 0.8);
    assertEquals(smallestName(NaN), 0.8);
});

test('nonsense factors are treated as 100 %', () => {
    assertEquals(textGrow(NaN), 1);
    assertEquals(textGrow(Infinity), 1);
    assertEquals(tileGrow(NaN), 0);
});
run();
