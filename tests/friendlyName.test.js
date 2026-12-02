// friendlyAppName: readable names for apps that are not installed.
import {friendlyAppName} from '../build/core/friendlyName.js';
import {assertEquals, run, test} from './harness.js';

test('reverse-DNS ids use the meaningful segment', () => {
    assertEquals(friendlyAppName('com.spotify.Client.desktop'), 'Spotify');
    assertEquals(friendlyAppName('com.spotify.Client'), 'Spotify');
    assertEquals(friendlyAppName('org.signal.Signal.desktop'), 'Signal');
    assertEquals(friendlyAppName('org.gnome.Extensions.desktop'), 'Extensions');
    assertEquals(friendlyAppName('com.heroicgameslauncher.hgl'), 'Heroicgameslauncher');
    assertEquals(friendlyAppName('io.github.Foo.App'), 'Foo');
});

test('plain ids are capitalised', () => {
    assertEquals(friendlyAppName('firefox.desktop'), 'Firefox');
    assertEquals(friendlyAppName('visual-studio-code.desktop'), 'Visual Studio Code');
    assertEquals(friendlyAppName('firefox_firefox.desktop'), 'Firefox');
});

test('odd input never throws or comes back empty', () => {
    assertEquals(friendlyAppName('.desktop'), '.desktop');
    assertEquals(friendlyAppName('x'), 'X');
});
run();
