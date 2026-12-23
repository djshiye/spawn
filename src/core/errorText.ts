// What an error tells a person, for notifications and dialogs. No imports.
//
// Public API:
//   errorText(e): string     its message only. GLib's errors are no JavaScript Error, and written out they start with the
//                            name of their class ("GLib.SpawnError: Failed to execute ...")

export function errorText(e: unknown): string {
    const message = (e as {message?: unknown} | null | undefined)?.message;
    return typeof message === 'string' && message !== '' ? message : String(e);
}
