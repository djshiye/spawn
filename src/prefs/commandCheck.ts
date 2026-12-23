// Checks what is typed into the "Add Command" dialog, the way the menu reads it (core/entries.ts targetOf).
//
// Public API:
//   commandHint(command: string, look?: CommandLook): string | null
//     null when the first word is a program that can be run, or when the text is a link, a folder or a file, which are
//     opened; else "No program called “foo” was found", or for a path "Nothing was found at “/run/media/me/My Disk”".
//     `look` defaults to the real PATH / file lookup (tests pass their own).

import GLib from 'gi://GLib';

import {targetOf} from '../core/entries.js';
import {expandHome} from '../search/command.js';

export interface CommandLook {
    /** Can `program` (a name in the PATH, or a path) be run? */
    find(program: string): boolean;
    /** Is there anything at `path`? */
    exists(path: string): boolean;
}

const REAL: CommandLook = {
    find: program => (program.includes('/')
        ? GLib.file_test(program, GLib.FileTest.IS_EXECUTABLE) && !GLib.file_test(program, GLib.FileTest.IS_DIR)
        : GLib.find_program_in_path(program) !== null),
    exists: path => GLib.file_test(path, GLib.FileTest.EXISTS),
};

/** The program a command starts with: its first shell word ('' when there is none or the quoting is unfinished). */
export function firstWord(command: string): string {
    const text = command.trim();
    if (text === '')
        return '';
    try {
        const [ok, argv] = GLib.shell_parse_argv(text);
        return ok ? argv?.[0] ?? '' : '';
    } catch {
        return '';
    }
}

export function commandHint(command: string, look: CommandLook = REAL): string | null {
    const text = command.trim();
    const home = GLib.get_home_dir();
    const target = targetOf(text);
    if (target === 'link' || (target === 'path' && look.exists(expandHome(text, home))))
        return null;
    const program = firstWord(text);
    if (program === '' || look.find(expandHome(program, home)))
        return null;
    return target === 'path' ? `Nothing was found at “${text}”` : `No program called “${program}” was found`;
}
