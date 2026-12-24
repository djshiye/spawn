// Small shared helpers for the menu UI. No state.
//
// Public API:
//   firstIcon(...names): string        the first icon name the shell's icon theme has (the last when none)
//   lookupApp(services, id)                   Shell.App for a desktop id, or null
//   ownedScope(parent, label)                 child scope + release() that also unregisters it from `parent`
//   displayName(app, settings, generic?)      app name, or its GenericName when apps-show-generic-names is on
//                                             (`generic`: that setting read once by a caller that names many apps)
//   launchApp(app, settings, newWindow)       activate or open a new window, per activate-on-launch
//   iconSizeFor(settings, key, fallback)      icon-size-* setting (<= 0 = default) -> px
//   iconSizeOrHidden(settings, key, fallback) same for icon-size-shortcuts / -categories, but 0 stays 0 (hide the icons)
//   symbolicGIcon(icon)                       themed icon with its "-symbolic" variants tried first
//   applyScrollSettings(scroll, settings)     scrollbars-visible / -overlay / scrollview-fade-effect, live
//   keepRowHeights(list)                      a list for a scroll view: when it overflows, its rows keep their height
//   scrollIntoView(scroll, actor)             scroll a St.ScrollView so `actor` is visible
//   pressedKey(event)                         the key of a key event; the number pad's arrow, Home, End, Page and Delete
//                                             keys (Num Lock off) count as the ordinary ones
//   isCtrlPressed()                           Ctrl held during the current event
//   isTruncated(label)                        is the label's text cut off with an ellipsis
//   clear(actor)                              destroy every child of a container
//   textScalingFactor(): number               GNOME's text-scaling-factor (1 when unreadable)
//   onTextScaleChanged(scope, callback)       it changed (also with the menu open)
//   menuTextFactor(settings): number          that times what Spawn's own font size adds (core/textScale.ts)
//   (applyTone also tags "spawn-large-text" from a factor of 1.25 on: `textFactor`, GNOME's own when left out)
//   applyTone(actor, probe?, textFactor?)     add/remove "spawn-light" on `actor` when the shell theme's
//                                             foreground at `probe` is dark (light shell theme); also "spawn-hc" while GNOME's
//                                             High Contrast switch is on
//   warmStyles(root)                          resolve the styles (and start the icon loads) of root and its visible descendants now

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {Scope} from '../core/scope.js';
import type {Services} from '../core/services.js';
import type {SpawnSettings} from '../core/settings.js';
import {iconSize as clampIconSize, menuFontSize} from '../core/limits.js';
import {fontFactor, isLargeText} from '../core/textScale.js';
import {appInfoOf} from '../model/appInfo.js';
import {scrollTarget} from '../model/scroll.js';

// Answers of themeHasIcon per icon-theme name (plain booleans: nothing to release on disable).
const iconAnswers = new Map<string, boolean>();

/** Does the shell's icon theme have `name`? Unknown (an error) counts as yes. Remembered per theme name. */
function themeHasIcon(name: string): boolean {
    try {
        const key = `${St.Settings.get().gtk_icon_theme}\n${name}`;
        let has = iconAnswers.get(key);
        if (has === undefined) {
            // A fresh St.IconTheme follows the theme St.Settings names (the one the shell draws icons from).
            has = new St.IconTheme().has_icon(name);
            iconAnswers.set(key, has);
        }
        return has;
    } catch {
        return true;
    }
}

/** The first of `names` the icon theme has (the last one when none is known): a glyph a theme may lack, then its fallback. */
export function firstIcon(...names: string[]): string {
    return names.find(n => themeHasIcon(n)) ?? names[names.length - 1]!;
}

export function lookupApp(services: Services, id: string): Shell.App | null {
    try {
        // AppSystem first: AppIndex.get() builds the whole index on first use.
        return Shell.AppSystem.get_default().lookup_app(id) ?? services.appIndex.get(id);
    } catch {
        return null;
    }
}

/** A short-lived child scope that does not leave a dead closure in `parent` once released. */
export function ownedScope(parent: Scope, label: string): {scope: Scope; release(): void} {
    const scope = new Scope(label);
    const release = parent.add(() => scope.dispose(), label);
    return {scope, release};
}

export function displayName(app: Shell.App, settings: SpawnSettings, generic: boolean = settings.get('apps-show-generic-names')): string {
    const name = app.get_name() ?? '';
    if (!generic)
        return name;
    try {
        return appInfoOf(app)?.get_generic_name() || name;
    } catch {
        return name;
    }
}

export function launchApp(app: Shell.App, settings: SpawnSettings, newWindow: boolean): void {
    const canOpenNew = app.state === Shell.AppState.RUNNING && app.can_open_new_window();
    if (canOpenNew && (newWindow || !settings.get('activate-on-launch')))
        app.open_new_window(-1);
    else
        app.activate();
}

/**
 * One "Show descriptions" switch in the prefs drives both keys (app lists: apps-show-extra-details, search
 * results: show-search-result-details); either one on (e.g. from an older version or an ArcMenu import)
 * shows them everywhere, so the menu always matches the switch.
 */
export function showDescriptions(settings: SpawnSettings): boolean {
    return settings.get('apps-show-extra-details') || settings.get('show-search-result-details');
}

export function iconSizeFor(settings: SpawnSettings, key: 'icon-size-apps' | 'icon-size-shortcuts' | 'icon-size-categories' | 'icon-size-buttons' | 'icon-size-misc', fallback: number): number {
    return clampIconSize(settings.get(key), fallback);
}

/**
 * Like iconSizeFor, but a stored 0 stays 0 = "hide these icons". Only for the keys whose rows keep a label
 * and their height without the icon (categories, shortcuts); the others treat 0 like -1 (the default).
 */
export function iconSizeOrHidden(settings: SpawnSettings, key: 'icon-size-shortcuts' | 'icon-size-categories', fallback: number): number {
    return settings.get(key) === 0 ? 0 : iconSizeFor(settings, key, fallback);
}

export function symbolicGIcon(icon: Gio.Icon | null): Gio.Icon | null {
    if (icon instanceof Gio.ThemedIcon) {
        const names = icon.get_names();
        return Gio.ThemedIcon.new_from_names([...names.map(n => `${n}-symbolic`), ...names]);
    }
    return icon;
}

export function applyScrollSettings(scroll: St.ScrollView, settings: SpawnSettings): void {
    scroll.vscrollbar_policy = settings.get('scrollbars-visible') ? St.PolicyType.AUTOMATIC : St.PolicyType.EXTERNAL;
    scroll.overlay_scrollbars = settings.get('scrollbars-overlay');
    // stylesheet.css keeps an overlay bar where it was now that the scroll view reaches the pane's edge
    if (scroll.overlay_scrollbars)
        scroll.add_style_class_name('spawn-scroll-overlay');
    else
        scroll.remove_style_class_name('spawn-scroll-overlay');
    if (settings.get('scrollview-fade-effect'))
        scroll.add_style_class_name('vfade');
    else
        scroll.remove_style_class_name('vfade');
}

/**
 * The box layout of a list that scrolls. St's `min-height` REPLACES a row's own minimum (20 px of content, whatever the
 * icon), and a scroll view lays a list that overflows out at its minimum height: long lists squeezed their rows, icons
 * and folder plates while short ones showed them at full size. Here the least height of the list is its natural one.
 */
class ScrolledListLayout extends Clutter.BoxLayout {
    static {
        GObject.registerClass(this);
    }

    override vfunc_get_preferred_height(container: Clutter.Actor, forWidth: number): [number, number] {
        const [, natural] = super.vfunc_get_preferred_height(container, forWidth);
        return [natural, natural];
    }
}

/** For the child of a scroll view, before it is styled (St sets the spacing on the layout it finds then). */
export function keepRowHeights(list: St.BoxLayout): void {
    list.layout_manager = new ScrolledListLayout({orientation: list.orientation});
}

export function scrollIntoView(scroll: St.ScrollView | null, actor: Clutter.Actor): void {
    if (!scroll || !actor.get_stage())
        return;
    const adj = scroll.vadjustment;
    const box = scroll.get_allocation_box();
    const viewH = box.y2 - box.y1;
    const [, top] = relativeY(actor, scroll.get_child() as unknown as Clutter.Actor | null);
    const h = actor.height;
    adj.value = scrollTarget({value: adj.value, viewH, top, height: h});
}

function relativeY(actor: Clutter.Actor, ancestor: Clutter.Actor | null): [boolean, number] {
    let y = 0;
    let a: Clutter.Actor | null = actor;
    while (a && a !== ancestor) {
        y += a.y;
        a = a.get_parent();
    }
    return [a === ancestor, y];
}

/** What the number pad's movement and Delete keys stand for while Num Lock is off. */
const PAD_KEYS = new Map<number, number>([
    [Clutter.KEY_KP_Up, Clutter.KEY_Up], [Clutter.KEY_KP_Down, Clutter.KEY_Down],
    [Clutter.KEY_KP_Left, Clutter.KEY_Left], [Clutter.KEY_KP_Right, Clutter.KEY_Right],
    [Clutter.KEY_KP_Home, Clutter.KEY_Home], [Clutter.KEY_KP_End, Clutter.KEY_End],
    [Clutter.KEY_KP_Page_Up, Clutter.KEY_Page_Up], [Clutter.KEY_KP_Page_Down, Clutter.KEY_Page_Down],
    [Clutter.KEY_KP_Delete, Clutter.KEY_Delete],
]);

export function pressedKey(event: Clutter.Event): number {
    const sym = event.get_key_symbol();
    return PAD_KEYS.get(sym) ?? sym;
}

export function isCtrlPressed(): boolean {
    const ev = Clutter.get_current_event();
    return Boolean(ev && (ev.get_state() & Clutter.ModifierType.CONTROL_MASK));
}

/**
 * Is the event being handled a pointer or touch one (a click, not Return / Space)? St.Button reports a
 * keyboard activation as button 1 too, so the event type is the only way to tell.
 */
export function isPointerEvent(): boolean {
    const type = Clutter.get_current_event()?.type();
    return type === Clutter.EventType.BUTTON_PRESS || type === Clutter.EventType.BUTTON_RELEASE ||
        type === Clutter.EventType.TOUCH_BEGIN || type === Clutter.EventType.TOUCH_END;
}

export function isTruncated(label: St.Label): boolean {
    try {
        return label.clutter_text.get_layout().is_ellipsized();
    } catch {
        return false;
    }
}

export function clear(actor: Clutter.Actor): void {
    for (const child of actor.get_children())
        child.destroy();
}

/** Perceived luminance (0..255) of a Clutter colour. */
function luminance(c: {red: number; green: number; blue: number}): number {
    return 0.2126 * c.red + 0.7152 * c.green + 0.0722 * c.blue;
}

/**
 * Light shell themes have dark popup text: tag `actor` with "spawn-light" so stylesheet.css swaps its
 * white-alpha tints for black ones. `probe` is the widget whose computed foreground decides
 * (default `actor`). Dark themes (Orchis Dark, the default look) get no class.
 */
export function applyTone(actor: St.Widget, probe: St.Widget = actor, textFactor = textScalingFactor()): void {
    let light: boolean;
    try {
        light = luminance(probe.get_theme_node().get_foreground_color()) < 128;
    } catch {
        light = false;
    }
    if (light)
        actor.add_style_class_name('spawn-light');
    else
        actor.remove_style_class_name('spawn-light');
    applyContrast(actor);
    applyTextScale(actor, textFactor);
}

/**
 * GNOME's text-scaling-factor (1 when it cannot be read), from where St takes it to size text: the backend's resolution,
 * 96 dpi at 100 %. (Not from a Gio.Settings made for every read: GNOME Shell can freeze when a garbage collection drops
 * one at the moment a setting changes, and a kept one would outlive the extension.)
 */
export function textScalingFactor(): number {
    try {
        const dpi = global.stage.get_context().get_backend().get_resolution();
        return dpi > 0 ? dpi / 96 : 1;
    } catch {
        return 1;
    }
}

/** How much larger than GNOME's 100 % the menu's text is: the text size set in GNOME, times Spawn's own font size if that is in use. */
export function menuTextFactor(settings: SpawnSettings): number {
    return textScalingFactor() * fontFactor(settings.get('override-menu-theme') ? menuFontSize(settings.get('menu-font-size')) : 0);
}

export function onTextScaleChanged(scope: Scope, callback: () => void): void {
    scope.connect(global.stage.get_context().get_backend(), 'resolution-changed', callback);
}

/**
 * Large text (GNOME Settings > Accessibility > Large Text / Tweaks' scaling factor, or a large font of our own): tag `actor` with
 * "spawn-large-text", so stylesheet.css lets the rows' heights follow the font instead of the icon-sized px minimum
 * that would cut the text (a 100 % menu is not touched). Read at every open, like the tone.
 */
function applyTextScale(actor: St.Widget, factor: number): void {
    if (isLargeText(factor))
        actor.add_style_class_name('spawn-large-text');
    else
        actor.remove_style_class_name('spawn-large-text');
}

/**
 * GNOME's High Contrast switch (St.Settings, the one the shell loads its own high-contrast stylesheet by): tag `actor`
 * with "spawn-hc" so stylesheet.css draws outlines instead of soft tints. Read at every open, like the tone; SpawnPopup also re-applies it when the switch flips.
 */
function applyContrast(actor: St.Widget): void {
    let high: boolean;
    try {
        high = St.Settings.get().high_contrast;
    } catch {
        high = false;
    }
    if (high)
        actor.add_style_class_name('spawn-hc');
    else
        actor.remove_style_class_name('spawn-hc');
}

/**
 * Resolve the style of `root` and every visible descendant now (St does it when they are first mapped),
 * which also starts loading their icons. Used on a hidden popup so its first open does not pay for it.
 */
export function warmStyles(root: Clutter.Actor): void {
    const stack: Clutter.Actor[] = [root];
    while (stack.length > 0) {
        const actor = stack.pop() as Clutter.Actor;
        if (actor instanceof St.Widget)
            actor.ensure_style();
        for (const child of actor.get_children()) {
            if (child.visible)
                stack.push(child);
        }
    }
}
