// Large text: when the menu grows and by how much.
import {categoryColumnGrow, isLargeText, textGrow} from '../build/core/textScale.js';
import {assertEquals, run, test} from './harness.js';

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

test('nonsense factors are treated as 100 %', () => {
    assertEquals(textGrow(NaN), 1);
    assertEquals(textGrow(Infinity), 1);
});
run();
