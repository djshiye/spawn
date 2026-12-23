// prefs/previousSettings.ts: the ways back from a restore, a reset and an import, for as long as Settings is open.
import {assert, assertEquals, run, test} from './harness.js';
import {PreviousSettings} from '../build/prefs/previousSettings.js';

/** Settings that are one word; `replace` changes them like a restore does and returns the way back. */
function fixture() {
    const previous = new PreviousSettings();
    let changes = 0;
    previous.onChanged = () => changes++;
    const f = {
        previous,
        settings: 'mine',
        changes: () => changes,
        replace(by, settings) {
            const before = f.settings;
            f.settings = settings;
            return previous.add(by, () => {
                f.settings = before;
            });
        },
    };
    return f;
}

test('nothing is on offer until something was replaced; the newest change is undone first', () => {
    const f = fixture();
    assertEquals(f.previous.last, null);
    f.replace('restore', 'wrong file');
    f.replace('restore', 'another wrong file');
    f.replace('reset', 'defaults');
    assertEquals(f.previous.last.replacedBy, 'reset');
    assertEquals(f.previous.last.goBack(), true);
    assertEquals(f.settings, 'another wrong file');
    f.previous.last.goBack();
    f.previous.last.goBack();
    assertEquals(f.settings, 'mine');
    assertEquals(f.previous.last, null);
    assertEquals(f.changes(), 6);
});

test('going back to an older state drops the newer ones, and each way back works once', () => {
    const f = fixture();
    const first = f.replace('import', 'from ArcMenu');
    const second = f.replace('restore', 'from a file');
    assertEquals(first.goBack(), true);
    assertEquals(f.settings, 'mine');
    assertEquals(f.previous.last, null, 'the restore was undone with it');
    f.settings = 'changed since';
    assertEquals([first.goBack(), second.goBack()], [false, false]);
    assertEquals(f.settings, 'changed since');
});

test('a way back that fails stays on offer', () => {
    const f = fixture();
    let broken = true;
    const way = f.previous.add('restore', () => {
        if (broken)
            throw new Error('the disk is full');
    });
    let message = '';
    try {
        way.goBack();
    } catch (e) {
        message = e.message;
    }
    assertEquals(message, 'the disk is full');
    assert(f.previous.last === way);
    broken = false;
    assertEquals(way.goBack(), true);
    assertEquals(f.previous.last, null);
});

run();
