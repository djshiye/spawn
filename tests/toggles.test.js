// The (id, enabled) lists behind the power buttons and the quick links (build/core/toggles.js): the menu and the
// settings window must read a list written by an import, a script or another version of Spawn the same way.
import {enabledIds, listToggles, mergeToggles} from '../build/core/toggles.js';
import {assertEquals, run, test} from './harness.js';

const KNOWN = [0, 1, 2];

test('the menu shows an enabled id once, the first entry counts, unknown ids are left out', () => {
    assertEquals(enabledIds([[2, true], [0, true], [2, true]], KNOWN), [2, 0]);
    assertEquals(enabledIds([[1, false], [1, true], [99, true], [-1, true]], KNOWN), []);
    assertEquals(enabledIds([], KNOWN), []);
});

test('Settings lists every known id once; ids the list does not have come last, switched off', () => {
    assertEquals(listToggles([[2, true], [99, true], [2, false]], KNOWN), [[2, true], [0, false], [1, false]]);
    assertEquals(listToggles([], KNOWN), [[0, false], [1, false], [2, false]]);
});

test('an edit keeps the entries of another version and drops the repeats', () => {
    const stored = [[99, true], [2, true], [2, false], [99, false]];
    const listed = listToggles(stored, KNOWN);
    listed[1][1] = true;
    const next = mergeToggles(stored, listed, KNOWN);
    assertEquals(next, [[2, true], [0, true], [1, false], [99, true]]);
    assertEquals(enabledIds(next, KNOWN), [2, 0]);
    assertEquals(stored, [[99, true], [2, true], [2, false], [99, false]], 'the stored list is not changed in place');
});

run();
