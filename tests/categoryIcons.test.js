// Category icons: every known category has its own glyph.
import {categoryIconFor} from '../build/core/categoryIcons.js';
import {assertEquals, run, test} from './harness.js';

const KNOWN = [
    ['AudioVideo', 'Sound & Video'], ['Development', 'Programming'], ['Education', 'Education'], ['Game', 'Games'],
    ['Graphics', 'Graphics'], ['Network', 'Internet'], ['Office', 'Office'], ['System', 'System Tools'],
    ['Accessories', 'Accessories'], ['Utility', 'Utilities'],
];

test('no two categories share an icon', () => {
    const icons = KNOWN.map(([id, name]) => categoryIconFor(id, name));
    assertEquals(new Set(icons).size, icons.length, icons.join(' '));
});

test('Accessories has its own icon, with a fallback when the theme lacks it', () => {
    assertEquals(categoryIconFor('Accessories', 'Accessories'), 'applications-accessories-symbolic');
    assertEquals(categoryIconFor('Utility', 'Utilities'), 'applications-utilities-symbolic');
    assertEquals(categoryIconFor('Accessories', 'Accessories', i => i !== 'applications-accessories-symbolic'), 'applications-utilities-symbolic');
});

test('an unknown category gets the generic icon', () => {
    assertEquals(categoryIconFor('Zzz', 'Zzz'), 'view-more-symbolic');
});
run();
