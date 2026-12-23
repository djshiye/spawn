// The ways back from every restore, reset and import since the window opened. The toast with Undo is gone after seconds,
// while a wrong backup is often only noticed once the menu has been looked at: the About page offers the newest one until
// the window closes (backupRows.ts).
//
// Pure: no GTK, no GSettings.
//
// Public API:
//   previous.add(replacedBy, undo): WayBack   remember how to undo a change of all settings ("restore", "reset", "import")
//   previous.last: WayBack | null             the newest one that was not used
//   previous.onChanged                        called when `last` may have changed
//   way.goBack(): boolean                     undo that change and forget everything newer; false when that was done before

export interface WayBack {
    readonly replacedBy: string;
    goBack(): boolean;
}

export class PreviousSettings {
    onChanged: (() => void) | null = null;
    private readonly _ways: WayBack[] = [];

    get last(): WayBack | null {
        return this._ways.at(-1) ?? null;
    }

    add(replacedBy: string, undo: () => void): WayBack {
        const way: WayBack = {
            replacedBy,
            goBack: () => {
                const at = this._ways.indexOf(way);
                if (at < 0)
                    return false;
                undo(); // first: when it fails, the way back stays
                this._ways.splice(at);
                this.onChanged?.();
                return true;
            },
        };
        this._ways.push(way);
        this.onChanged?.();
        return way;
    }
}
