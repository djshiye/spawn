// Whether the user can still open the menu at all (pure; used by the Settings warning row).
//
// Public API:
//   menuUnreachable(ways): boolean      nothing is left to open the menu with: no click on the panel button does it
//                                       (or the button is hidden), the Super key does not, and no custom shortcut works
//   MenuWays: {appearance, clicks, superKey, hotkeys}
//     appearance  `menu-button-appearance` ('None' = the button is hidden)
//     clicks      what the left / middle / right click on the button do ('Menu' opens the menu)
//     superKey    `super-key-toggle`
//     hotkeys     the custom shortcuts that can be pressed (texts that are no shortcut left out by the caller)

export interface MenuWays {
    appearance: string;
    clicks: readonly string[];
    superKey: boolean;
    hotkeys: readonly string[];
}

export function menuUnreachable({appearance, clicks, superKey, hotkeys}: MenuWays): boolean {
    const byClick = appearance !== 'None' && clicks.includes('Menu');
    return !byClick && !superKey && hotkeys.length === 0;
}
