// What the user reads of an error (build/core/errorText.js).
import GLib from 'gi://GLib';

import {errorText} from '../build/core/errorText.js';
import {assertEquals, run, test} from './harness.js';

test('an error is told by its message, without the name of its class', () => {
    assertEquals(errorText(new Error('It broke')), 'It broke');
    let failure = null;
    try {
        GLib.spawn_async(null, ['/no/such/program'], null, GLib.SpawnFlags.DEFAULT, null);
    } catch (e) {
        failure = e;
    }
    assertEquals([errorText(failure).includes('/no/such/program'), errorText(failure).includes('SpawnError')], [true, false]);
});

test('anything else that is thrown is written out', () => {
    assertEquals(['plain text', null, undefined, new Error('')].map(errorText), ['plain text', 'null', 'undefined', 'Error']);
});

run();
