// gjs -m tests/qstabs.test.js — quick settings tabs: which tabs show, battery time, power profile order
import {visibleTabs, showTabBar, tabTitle, batteryTimeLeft, batteryTimeText, awakeLabel, TAB_ORDER}
    from '../damla@10sinan.github.io/lib/qsTabs.js';
import {nextProfile, PROFILE_ORDER} from '../damla@10sinan.github.io/lib/powerProfiles.js';
import {setLanguage} from '../damla@10sinan.github.io/lib/i18n.js';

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

// power profiles
eq(PROFILE_ORDER, ['power-saver', 'balanced', 'performance'], 'profile order');
eq(nextProfile(['power-saver', 'balanced', 'performance'], 'performance'), 'power-saver', 'wraps around');
eq(nextProfile(['performance', 'balanced'], 'balanced'), 'performance', 'skips missing saver');
eq(nextProfile([], 'balanced'), null, 'no profiles');
eq(nextProfile(['balanced'], 'x'), 'balanced', 'unknown current: first');

print(fails ? `${fails} FAILED` : 'qstabs ok');
if (fails)
    imports.system.exit(1);
