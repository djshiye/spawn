// Opens what a shortcut the user typed in stands for (core/entries.ts targetOf): a link, a folder, a file or a command.
// Used by every place that shows such shortcuts: the right pane, the Grid footer, the pinned apps and the panel button's
// menu. A failure shows a notification: the menu has closed by then, so nothing else would tell.
//
// A command is started like one typed in the runner (runCommand.ts): never through a shell. What is at a path is asked
// asynchronously, so a network share that does not answer cannot freeze the shell.
//
// Public API:
//   openUri(uri, name): void                   open it with the default app; `name` is shown when that fails
//   openShortcutTarget(id, name, scope, folders?): void   open or run what `id` stands for; `folders`: an entry of the
//                                              folder list, where a path is only opened, whatever is there

import Gio from 'gi://Gio';
import type GObject from 'gi://GObject';
import GLib from 'gi://GLib';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {type PathKind, startsProgram, targetOf} from '../core/entries.js';
import {errorText} from '../core/errorText.js';
import {FileProbe} from '../core/fileProbe.js';
import {warn} from '../core/log.js';
import {notifyFailure} from '../core/notify.js';
import type {Scope} from '../core/scope.js';
import {expandHome, programOf} from '../search/command.js';
import {runCommandLine, runProgram, systemCommandEnv} from './runCommand.js';

function failed(name: string, e: unknown): void {
    warn('could not open a shortcut');
    notifyFailure(_('Failed to open “%s”').replace('%s', () => name), errorText(e));
}

export function openUri(uri: string, name: string): void {
    try {
        Gio.AppInfo.launch_default_for_uri_async(uri, global.create_app_launch_context(0, -1), null, (_source, res) => {
            try {
                Gio.AppInfo.launch_default_for_uri_finish(res);
            } catch (e) {
                failed(name, e);
            }
        });
    } catch (e) {
        failed(name, e);
    }
}

type Done = (_source: GObject.Object | null, res: Gio.AsyncResult) => void;

function gio<T>(start: (done: Done) => void, finish: (res: Gio.AsyncResult) => T): Promise<T> {
    return new Promise((resolve, reject) => {
        start((_source, res) => {
            try {
                resolve(finish(res));
            } catch (e) {
                reject(e as Error);
            }
        });
    });
}

/** The first bytes of a file; null when it cannot be read. */
async function headOf(file: Gio.File): Promise<Uint8Array | null> {
    try {
        const stream = await gio(done => file.read_async(GLib.PRIORITY_DEFAULT, null, done), res => file.read_finish(res));
        const head = await gio(done => stream.read_bytes_async(4, GLib.PRIORITY_DEFAULT, null, done), res => stream.read_bytes_finish(res));
        stream.close_async(GLib.PRIORITY_DEFAULT, null, null);
        return head.toArray();
    } catch {
        return null;
    }
}

const probes = new WeakMap<Scope, FileProbe>();

/** What is at `path`. A drive that does not answer in time counts as a file: opening it says what is wrong. */
async function lookAt(path: string, scope: Scope): Promise<PathKind> {
    const probe = probes.get(scope) ?? new FileProbe(scope);
    probes.set(scope, probe);
    const file = Gio.File.new_for_path(path);
    const {state, info} = await probe.query(file, 'standard::type,access::can-execute');
    if (state === 'missing')
        return 'missing';
    const type = info?.get_file_type();
    if (type === Gio.FileType.DIRECTORY)
        return 'folder';
    const executable = type === Gio.FileType.REGULAR && info?.get_attribute_boolean('access::can-execute');
    return executable && startsProgram(await headOf(file)) ? 'program' : 'file';
}

async function openPath(id: string, name: string, scope: Scope, folders: boolean): Promise<void> {
    const path = expandHome(id, GLib.get_home_dir());
    const at = folders ? 'folder' : await lookAt(path, scope);
    if (at === 'program') {
        runProgram([path], id);
        return;
    }
    const program = at === 'missing' ? programOf(id, systemCommandEnv()) : null;
    if (program !== null && program !== path && await lookAt(program, scope) === 'program')
        runCommandLine(id);
    else
        openUri(GLib.filename_to_uri(path, null), name); // says so when nothing is there
}

export function openShortcutTarget(id: string, name: string, scope: Scope, folders = false): void {
    switch (targetOf(id)) {
    case 'link':
        openUri(id, name);
        break;
    case 'path':
        openPath(id, name, scope, folders).catch(e => failed(name, e));
        break;
    case 'command':
        runCommandLine(id);
        break;
    }
}
