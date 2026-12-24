// gjs -m tests/qstabs.test.js — quick settings pages: titles, battery time, power profile order, page growth
import {tabTitle, batteryTimeLeft, batteryTimeText, awakeLabel, awakeStep, AWAKE_STEPS, firstNumber}
    from '../damla@10sinan.github.io/lib/qsTabs.js';
import {nextProfile, PROFILE_ORDER} from '../damla@10sinan.github.io/lib/powerProfiles.js';
import {setLanguage} from '../damla@10sinan.github.io/lib/i18n.js';
import {STEPS as CAFFEINE_STEPS} from '../damla@10sinan.github.io/lib/caffeine.js';
import {PageRegistry} from '../damla@10sinan.github.io/lib/qsPages.js';
import {GrowState, lerpRect, lerpColor, underAlpha} from '../damla@10sinan.github.io/lib/qsGrow.js';

let fails = 0;
const eq = (a, b, m) => {
    const sa = JSON.stringify(a), sb = JSON.stringify(b);
    if (sa !== sb) {
        fails++;
        print(`FAIL ${m}: ${sa} !== ${sb}`);
    }
};

// battery time (µWh / µW; the units cancel)
const full = {energyNow: 30e6, energyFull: 60e6};
eq(batteryTimeLeft({status: 'Discharging', ...full, powerNow: 10e6}), 10800, 'discharging: now / power');
eq(batteryTimeLeft({status: 'Charging', ...full, powerNow: 15e6}), 7200, 'charging: (full - now) / power');
eq(batteryTimeLeft({status: 'Discharging', ...full, powerNow: 0}), null, 'no power draw: unknown');
eq(batteryTimeLeft({status: 'Not charging', ...full, powerNow: 5e6}), null, 'plugged, not charging: no time');
eq(batteryTimeLeft({status: 'Full', ...full, powerNow: 5e6}), null, 'full: no time');
eq(batteryTimeLeft({status: 'Discharging', energyNow: NaN, energyFull: 60e6, powerNow: 5e6}), null, 'missing value');

// sysfs reads: a missing file reads as null; it must not count as 0
eq(firstNumber([null, '4100000']), 4100000, 'missing energy_now falls through to charge_now');
eq(firstNumber(['', ' 12 ']), 12, 'empty read falls through');
eq(firstNumber(['0', '5']), 0, 'a real 0 is kept');
eq(Number.isNaN(firstNumber([null, null])), true, 'nothing readable: NaN');

setLanguage('en');
eq(batteryTimeText('Discharging', 7800), '2 h 10 min left', 'en discharging text');
eq(batteryTimeText('Charging', 2100), 'Full in 35 min', 'en charging text');
eq(batteryTimeText('Charging', 20), 'Full in 1 min', 'under a minute rounds up');
eq(batteryTimeText('Discharging', null), '', 'unknown: empty');
eq([0, 1800, 10800, -1].map(awakeLabel), ['Off', '30 min', '3 h', 'Always'], 'en keep-awake labels');
eq(tabTitle('sound'), 'Sound', 'en page title');

setLanguage('tr');
eq(batteryTimeText('Discharging', 7800), '2 sa 10 dk kaldı', 'tr discharging text');
eq(batteryTimeText('Charging', 2100), '35 dk içinde dolar', 'tr charging text');
eq([0, 3600, -1].map(awakeLabel), ['Kapalı', '1 sa', 'Sürekli'], 'tr keep-awake labels');
eq(['general', 'wifi', 'bluetooth', 'sound', 'system', 'clipboard'].map(tabTitle),
    ['Genel', 'Wi-Fi', 'Bluetooth', 'Ses', 'Sistem', 'Pano'],
    'tr page titles');
eq(tabTitle('x'), 'x', 'unknown page: id as title');

// which keep-awake step is "on" for a remaining time (lib/caffeine.js STEPS)
eq(AWAKE_STEPS, CAFFEINE_STEPS, 'keep-awake steps match lib/caffeine.js');
eq([0, -5, 1700, 1805, 1900, 3500, 10000, Infinity].map(awakeStep), [0, 0, 1800, 1800, 3600, 3600, 10800, -1],
    'remaining seconds -> keep-awake step');

// power profiles
eq(PROFILE_ORDER, ['power-saver', 'balanced', 'performance'], 'profile order');
eq(nextProfile(['power-saver', 'balanced', 'performance'], 'performance'), 'power-saver', 'wraps around');
eq(nextProfile(['performance', 'balanced'], 'balanced'), 'performance', 'skips missing saver');
eq(nextProfile([], 'balanced'), null, 'no profiles');
eq(nextProfile(['balanced'], 'x'), 'balanced', 'unknown current: first');

// page registry (one per island; the page host and the QS modules share it)
{
    const reg = new PageRegistry();
    eq(reg.current, 'general', 'registry starts on general');
    eq(reg.ids(), [], 'registry starts empty');
    const seen = [];
    reg.subscribe(s => seen.push(JSON.stringify(s)));
    let closed = 0;
    reg.register({id: 'wifi', build: () => {}, onClose: () => closed++});
    reg.open('wifi');
    eq(reg.current, 'wifi', 'open a registered page');
    eq(seen.at(-1), JSON.stringify({ids: ['wifi'], current: 'wifi'}), 'subscriber sees ids + current');
    reg.close();
    eq(reg.current, 'general', 'close goes back to general');
    eq(closed, 1, 'owner told once on close');
    reg.close();
    eq(closed, 1, 'closing general again tells nobody');
    reg.open('nope');
    eq(reg.current, 'general', 'unknown page: nothing happens');
    reg.open('wifi');
    reg.unregister('wifi');
    eq(reg.current, 'general', 'unregistering the open page goes back to general');
    eq(closed, 2, 'owner told when its open page goes away');
    eq(reg.ids(), [], 'unregistered');
    reg.register({id: 'system', build: () => {}});
    reg.open('system');
    reg.register({id: 'system', build: () => {}});
    eq([reg.current, reg.ids()], ['general', ['system']], 'registering again replaces and closes the old page');
    // the card a page grows out of travels with the open page and is dropped with it
    const card = {}, other = {};
    reg.open('system', card);
    eq(reg.origin === card, true, 'origin kept while the page is open');
    reg.open('system', other);
    eq(reg.origin === card, true, 'opening the open page again changes nothing');
    reg.close();
    eq(reg.origin, null, 'origin dropped on close');
    reg.open('system');
    eq(reg.origin, null, 'no origin given: null');
    reg.register({id: 'sound', build: () => {}});
    reg.open('sound', other);
    eq(reg.origin === other, true, 'page to page: the new origin');
    reg.unregister('sound');
    eq(reg.origin, null, 'origin dropped when the page goes away');
    reg.destroy();
    let threw = false;
    try {
        reg.register({id: 'sound', build: () => {}});
        reg.open('sound');
        reg.close();
    } catch {
        threw = true;
    }
    eq([threw, reg.ids(), reg.current], [false, [], 'general'], 'after destroy: no error, no change');
}

// page growing out of its card (lib/qsGrow.js)
{
    const ms = {moveMs: 260, leaveMs: 120, arriveMs: 220};
    const g = new GrowState(ms);
    const at = () => [+g.p.toFixed(3), +g.general.toFixed(3), +g.page.toFixed(3), g.swapped, g.done];
    eq(at(), [0, 1, 0, false, true], 'grow: starts on general');
    g.aim(true);
    g.step(60);
    eq([g.general, g.page, g.swapped, g.done], [0.5, 0, false, false], 'grow: general leaves first');
    eq(g.p > 0.3 && g.p < 1, true, 'grow: the box moves meanwhile');
    g.step(60);
    eq([g.general, g.page, g.swapped], [0, 0, true], 'grow: swapped once general is gone');
    g.step(110);
    eq([g.general, g.page, g.swapped, g.done], [0, 0.5, true, false], 'grow: then the page arrives');
    g.step(110);
    eq(at(), [1, 0, 1, true, true], 'grow: page fully open');
    g.aim(false);
    g.step(60);
    eq([g.page, g.swapped], [0.5, true], 'shrink: the page leaves first');
    g.step(60);
    eq([g.general, g.page, g.swapped], [0, 0, false], 'shrink: swapped back once the page is gone');
    g.step(220);
    eq(at(), [0, 1, 0, false, true], 'shrink: general is back');
    // reversed half way: carries on from where it is
    g.aim(true);
    g.step(50);
    const mid = g.p, dim = g.general;
    g.aim(false);
    eq([g.p, g.general], [mid, dim], 'reversed: no jump');
    g.step(16);
    eq(g.p < mid && g.general > dim && !g.swapped, true, 'reversed: heads back');
    g.step(1000);
    eq(at(), [0, 1, 0, false, true], 'reversed: ends on general');
    g.aim(true);
    g.step(5000);
    eq(at(), [1, 0, 1, true, true], 'one long frame: ends open');
    g.aim(false);
    g.finish();
    eq(at(), [0, 1, 0, false, true], 'finish: jumps to the end');

    eq(lerpRect({x: 0, y: 10, w: 100, h: 50}, {x: 10, y: 0, w: 300, h: 250}, 0.5), {x: 5, y: 5, w: 200, h: 150},
        'rect half way');
    // white card -> faint page: same rgb, only the alpha moves; a clear button adds no colour of its own
    eq(lerpColor({r: 255, g: 255, b: 255, a: 1}, {r: 255, g: 255, b: 255, a: 0}, 0.25), {r: 255, g: 255, b: 255, a: 0.75},
        'colour: alpha moves');
    eq(lerpColor({r: 0, g: 0, b: 0, a: 0}, {r: 255, g: 255, b: 255, a: 0.5}, 0.5), {r: 255, g: 255, b: 255, a: 0.25},
        'colour: transparent start is not black');
    // the surface under a card of alpha a shown at opacity o: together they look like the card
    for (const [a, o] of [[0.94, 0], [0.94, 0.5], [0.94, 1], [0.06, 0.3], [1, 1], [0, 1]]) {
        const s = underAlpha(a, o);
        eq(+(1 - (1 - s) * (1 - a * o)).toFixed(6), a, `under a card: alpha ${a} at ${o}`);
    }
}

print(fails ? `${fails} FAILED` : 'qstabs ok');
if (fails)
    imports.system.exit(1);
