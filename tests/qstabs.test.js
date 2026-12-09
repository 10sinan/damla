// gjs -m tests/qstabs.test.js — quick settings tabs: which tabs show, battery time, power profile order
import {visibleTabs, showTabBar, tabTitle, batteryTimeLeft, batteryTimeText, awakeLabel, awakeStep, AWAKE_STEPS, firstNumber, TAB_ORDER}
    from '../damla@10sinan.github.io/lib/qsTabs.js';
import {nextProfile, PROFILE_ORDER} from '../damla@10sinan.github.io/lib/powerProfiles.js';
import {setLanguage} from '../damla@10sinan.github.io/lib/i18n.js';
import {STEPS as CAFFEINE_STEPS} from '../damla@10sinan.github.io/lib/caffeine.js';
import {PageRegistry} from '../damla@10sinan.github.io/lib/qsPages.js';

let fails = 0;
const eq = (a, b, m) => {
    const sa = JSON.stringify(a), sb = JSON.stringify(b);
    if (sa !== sb) {
        fails++;
        print(`FAIL ${m}: ${sa} !== ${sb}`);
    }
};

// tabs
eq(TAB_ORDER, ['general', 'network', 'sound', 'system', 'clipboard'], 'tab order');
eq(visibleTabs([]), ['general'], 'no pages: only general');
eq(showTabBar(['general']), false, 'one tab: no bar');
eq(showTabBar(['general', 'system']), true, 'two tabs: bar');
eq(visibleTabs(['clipboard', 'network', 'system', 'sound', 'network', 'x']),
    ['general', 'network', 'sound', 'system', 'clipboard'], 'fixed order, no duplicates, unknown dropped');
eq(visibleTabs(['system']), ['general', 'system'], 'only system');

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
eq(tabTitle('network'), 'Network', 'en tab title');

setLanguage('tr');
eq(batteryTimeText('Discharging', 7800), '2 sa 10 dk kaldı', 'tr discharging text');
eq(batteryTimeText('Charging', 2100), '35 dk içinde dolar', 'tr charging text');
eq([0, 3600, -1].map(awakeLabel), ['Kapalı', '1 sa', 'Sürekli'], 'tr keep-awake labels');
eq(TAB_ORDER.map(tabTitle), ['Genel', 'Ağ', 'Ses', 'Sistem', 'Pano'], 'tr tab titles');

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

// page registry (one per island; the tab bar and the QS modules share it)
{
    const reg = new PageRegistry();
    eq(reg.current, 'general', 'registry starts on general');
    eq(reg.ids(), [], 'registry starts empty');
    const seen = [];
    reg.subscribe(s => seen.push(JSON.stringify(s)));
    let closed = 0;
    reg.register({id: 'network', build: () => {}, onClose: () => closed++});
    reg.open('network');
    eq(reg.current, 'network', 'open a registered page');
    eq(seen.at(-1), JSON.stringify({ids: ['network'], current: 'network'}), 'subscriber sees ids + current');
    reg.close();
    eq(reg.current, 'general', 'close goes back to general');
    eq(closed, 1, 'owner told once on close');
    reg.close();
    eq(closed, 1, 'closing general again tells nobody');
    reg.open('nope');
    eq(reg.current, 'general', 'unknown page: nothing happens');
    reg.open('network');
    reg.unregister('network');
    eq(reg.current, 'general', 'unregistering the open page goes back to general');
    eq(closed, 2, 'owner told when its open page goes away');
    eq(reg.ids(), [], 'unregistered');
    reg.register({id: 'system', build: () => {}});
    reg.open('system');
    reg.register({id: 'system', build: () => {}});
    eq([reg.current, reg.ids()], ['general', ['system']], 'registering again replaces and closes the old page');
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

print(fails ? `${fails} FAILED` : 'qstabs ok');
if (fails)
    imports.system.exit(1);
