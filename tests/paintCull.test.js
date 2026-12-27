// The rows of a long list that are painted (src/ui/paintCull.ts).
import {assertEquals, run, test} from './harness.js';
import {paintOnlyVisible, visibleSpan} from '../build/ui/paintCull.js';

/** `n` rows of 40 px; the last `fresh` ones have not been laid out yet. */
const rows = (n, fresh = 0) => i => i < n - fresh ? {y1: i * 40, y2: (i + 1) * 40} : null;
const span = (...args) => visibleSpan(...args).join('-');

test('the rows that touch the visible part', () => {
    assertEquals(span(100, rows(100), 0, 400), '0-10', 'at the top');
    assertEquals(span(100, rows(100), 390, 790), '9-20', 'partly visible rows count');
    assertEquals(span(100, rows(100), 3600, 4000), '90-100', 'at the end');
    assertEquals(span(3, rows(3), 0, 400), '0-3', 'a short list');
    assertEquals(span(0, rows(0), 0, 400), '0-0', 'an empty list');
});

test('rows of different heights', () => {
    const ys = [0, 30, 90, 100, 200];
    assertEquals(span(4, i => ({y1: ys[i], y2: ys[i + 1]}), 85, 95), '1-3');
});

test('rows without a place yet are visible when the visible part reaches them', () => {
    assertEquals(span(20, rows(20, 10), 200, 600), '5-20', 'just built below the last one');
    assertEquals(span(20, rows(20, 10), 0, 200), '0-5', 'far below: not needed');
    assertEquals(span(20, rows(20, 20), 0, 200), '0-20', 'nothing laid out: everything');
});

test('scrolling back shows a row again, and only changed rows are written', () => {
    let writes = 0;
    const items = Array.from({length: 50}, () => {
        let value = 255;
        return {get opacity() { return value; }, set opacity(v) { value = v; writes++; }};
    });
    const shown = () => items.map((r, i) => r.opacity === 255 ? i : -1).filter(i => i >= 0);
    paintOnlyVisible(items, rows(50), 0, 200);
    assertEquals(shown().join(), '0,1,2,3,4');
    writes = 0;
    paintOnlyVisible(items, rows(50), 0, 200);
    assertEquals(writes, 0, 'nothing changed');
    paintOnlyVisible(items, rows(50), 40, 240);
    assertEquals(writes, 2, 'one row out, one row in');
    paintOnlyVisible(items, rows(50), 0, 200);
    assertEquals(shown().join(), '0,1,2,3,4', 'back at the top');
});

await run();
