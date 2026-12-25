import {
    ExtState, FALLBACK_RETRY_MS, GIVE_UP_MS, isActorAlive, nextBackoffMs, panelSide, panelSlot, resolveTargets, retryDelayMs, samePanel, validatePanel,
} from '../build/panel/validate.js';
import {assert, assertEquals, run, test} from './harness.js';

const actor = (alive = true) => ({is_destroyed: () => !alive, get_stage: () => (alive ? {} : null), get_n_children: () => 3});
const panel = (over = {}) => ({
    statusArea: {},
    addToStatusArea: () => {},
    _leftBox: actor(),
    _centerBox: actor(),
    _rightBox: actor(),
    ...over,
});
const wrapper = (index, over = {}) => ({panel: panel(), monitor: {index}, isPrimary: index === 0, ...over});
const snap = (over = {}) => ({main: panel(), extensions: [], multiMonitor: false, primaryMonitorIndex: 0, ...over});
const provider = (kind, state, panels) => ({kind, state, emitter: panels === undefined ? undefined : {panels}});
const dtp = (state, panels) => provider('dtp', state, panels);
const actionbar = (state, panels) => provider('actionbar', state, panels);

test('validatePanel accepts a healthy panel', () => {
    assert(validatePanel(panel()).ok);
});

test('validatePanel rejects null, missing statusArea, destroyed box', () => {
    assert(!validatePanel(null).ok);
    assert(!validatePanel(undefined).ok);
    assert(!validatePanel(panel({statusArea: null})).ok);
    assert(!validatePanel(panel({addToStatusArea: undefined})).ok);
    assert(!validatePanel(panel({_rightBox: actor(false)})).ok);
    assert(!validatePanel(panel({_leftBox: undefined})).ok);
});

test('validatePanel treats a throwing getter as invalid', () => {
    const bad = panel();
    Object.defineProperty(bad, 'statusArea', {get() {
        throw new Error('disposed');
    }});
    assert(!validatePanel(bad).ok);
    assert(!isActorAlive({get_stage() {
        throw new Error('disposed');
    }}));
});

test('no panel extension: main panel is the single target', () => {
    const r = resolveTargets(snap());
    assertEquals(r.targets.map(t => t.key), ['main']);
    assert(!r.pending);
});

test('dtp active with valid panels: primary only unless multi-monitor', () => {
    const ws = [wrapper(1, {isPrimary: false}), wrapper(0)];
    const single = resolveTargets(snap({extensions: [dtp(ExtState.ACTIVE, ws)]}));
    assertEquals(single.targets.map(t => t.key), ['dtp:0']);
    const multi = resolveTargets(snap({extensions: [dtp(ExtState.ACTIVE, ws)], multiMonitor: true}));
    assertEquals(multi.targets.map(t => t.key).sort(), ['dtp:0', 'dtp:1']);
});

test('dtp active but panels missing or stale: pending, not main', () => {
    const stale = {panel: undefined, monitor: {index: 0}};
    assert(resolveTargets(snap({extensions: [dtp(ExtState.ACTIVE, [])]})).pending);
    assert(resolveTargets(snap({extensions: [dtp(ExtState.ACTIVATING, [stale])]})).pending);
    assert(resolveTargets(snap({extensions: [dtp(ExtState.ACTIVE, undefined)]})).pending);
    const destroyed = wrapper(0, {panel: panel({_rightBox: actor(false)})});
    const r = resolveTargets(snap({extensions: [dtp(ExtState.ACTIVE, [destroyed])]}));
    assert(r.pending && r.targets.length === 0);
});

test('stale emitter of an INACTIVE dtp is ignored', () => {
    const r = resolveTargets(snap({extensions: [dtp(ExtState.INACTIVE, [wrapper(0)])]}));
    assertEquals(r.targets.map(t => t.key), ['main']);
    const missing = resolveTargets(snap({extensions: [dtp(undefined, undefined)]}));
    assertEquals(missing.targets.map(t => t.key), ['main']);
});

test('ActionBar: its bars, also while Dash to Panel is installed but off', () => {
    const ws = [wrapper(0), wrapper(1)];
    const extensions = [actionbar(ExtState.ACTIVE, ws), dtp(ExtState.INACTIVE, ws)];
    assertEquals(resolveTargets(snap({extensions})).targets.map(t => t.key), ['actionbar:0']);
    assertEquals(resolveTargets(snap({extensions, multiMonitor: true})).targets.map(t => t.key), ['actionbar:0', 'actionbar:1']);
    assert(resolveTargets(snap({extensions: [actionbar(ExtState.ACTIVE, [])]})).pending);
});

test('ActionBar on with its bar switched off: the top bar, or Dash to Panel', () => {
    const off = actionbar(ExtState.ACTIVE, undefined);
    const alone = resolveTargets(snap({extensions: [off, dtp(undefined, undefined)]}));
    assertEquals(alone.targets.map(t => t.key), ['main']);
    assert(!alone.pending);
    const beside = resolveTargets(snap({extensions: [off, dtp(ExtState.ACTIVE, [wrapper(0)])]}));
    assertEquals(beside.targets.map(t => t.key), ['dtp:0']);
});

test('invalid main panel is pending', () => {
    const r = resolveTargets(snap({main: null}));
    assert(r.pending && r.targets.length === 0);
});

test('a wrapper that throws is skipped, valid ones survive', () => {
    const throwing = {};
    Object.defineProperty(throwing, 'panel', {get() {
        throw new Error('dead');
    }});
    const r = resolveTargets(snap({extensions: [dtp(ExtState.ACTIVE, [throwing, wrapper(0)])]}));
    assertEquals(r.targets.map(t => t.key), ['dtp:0']);
});

test('backoff doubles from 100 ms and caps at 2 s', () => {
    assertEquals([0, 1, 2, 3, 4, 5, 6, 40].map(nextBackoffMs), [100, 200, 400, 800, 1600, 2000, 2000, 2000]);
    assertEquals(GIVE_UP_MS, 10000);
});

test('retry delay: doubling backoff while waiting, slow once fallen back', () => {
    assertEquals([0, 1, 4, 5, 40].map(a => retryDelayMs(a, false)), [100, 200, 1600, 2000, 2000]);
    assertEquals([0, 5, 40].map(a => retryDelayMs(a, true)), [30000, 30000, 30000]);
    assertEquals(FALLBACK_RETRY_MS, 30000);
});

test('panelSlot', () => {
    const c = {left: 2, center: 1, right: 5};
    assertEquals(panelSlot('Left', 0, c), {box: 'left', index: 0});
    assertEquals(panelSlot('Left', 9, c), {box: 'left', index: 2});
    assertEquals(panelSlot('Center', 0, c), {box: 'center', index: 0});
    assertEquals(panelSlot('Right', 0, c), {box: 'right', index: 5});
    assertEquals(panelSlot('Right', 2, c), {box: 'right', index: 3});
    assertEquals(panelSlot('Right', 99, c), {box: 'right', index: 0});
});

test('panelSide: top/bottom/left/right from the monitor geometry', () => {
    const mon = {x: 0, y: 0, width: 1600, height: 900};
    assertEquals(panelSide({x: 0, y: 0, width: 1600, height: 32}, mon), 'top');
    assertEquals(panelSide({x: 0, y: 868, width: 1600, height: 32}, mon), 'bottom');
    assertEquals(panelSide({x: 0, y: 0, width: 48, height: 900}, mon), 'left');
    assertEquals(panelSide({x: 1552, y: 0, width: 48, height: 900}, mon), 'right');
    // second monitor to the right, panel at its bottom
    const mon2 = {x: 1600, y: 0, width: 1920, height: 1080};
    assertEquals(panelSide({x: 1600, y: 1040, width: 1920, height: 40}, mon2), 'bottom');
});

test('samePanel is identity of the underlying panel object', () => {
    const p = panel();
    assert(samePanel({panel: p}, {panel: p}));
    assert(!samePanel({panel: p}, {panel: panel()}));
    assert(!samePanel(null, {panel: p}));
    assert(!samePanel({panel: null}, {panel: null}));
});

run();
