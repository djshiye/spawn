// Large text: when the menu grows and by how much.
import {categoryColumnGrow, categoryColumnMax, isLargeText, textGrow, tileGrow} from '../build/core/textScale.js';
import {assert, assertEquals, run, test} from './harness.js';

test('100 % and 125 % below the threshold change nothing', () => {
    assertEquals(textGrow(1), 1);
    assertEquals(textGrow(1.2), 1);
    assertEquals(isLargeText(1.2), false);
});

test('large text grows by half of the extra scale, capped at 2.0', () => {
    assertEquals(textGrow(1.25), 1.125);
    assertEquals(textGrow(1.5), 1.25);
    assertEquals(textGrow(2), 1.5);
    assertEquals(textGrow(3), 1.5);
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
    for (let factor = 1.25; factor <= 2; factor += 0.05)
        assert(room(factor) >= 0.8 * room(1), `${Math.round(factor * 100)} %: ${room(factor)} of ${room(1)} px`);
});

test('the default Classic pane keeps three tile columns with large text', () => {
    for (let factor = 1.25; factor <= 2; factor += 0.05)
        assertEquals(Math.floor((420 + categoryColumnGrow(factor) - 32) / (88 + tileGrow(factor))), 3);
});

test('nonsense factors are treated as 100 %', () => {
    assertEquals(textGrow(NaN), 1);
    assertEquals(textGrow(Infinity), 1);
    assertEquals(tileGrow(NaN), 0);
});
run();
