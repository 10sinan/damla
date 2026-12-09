// Pure logic of the Quick Settings tabs (no St): which tabs show, tab titles,
// battery time and keep-awake labels. Tested with `gjs -m tests/qstabs.test.js`.
import {_, _f} from './i18n.js';

/** Every tab id, in bar order. 'general' is the first screen and always present. */
export const TAB_ORDER = ['general', 'network', 'sound', 'system', 'clipboard'];

/** @param {string[]} pageIds registered pages @returns {string[]} 'general' + known pages, in TAB_ORDER */
export function visibleTabs(pageIds) {
    const have = new Set(pageIds);
    return TAB_ORDER.filter(id => id === 'general' || have.has(id));
}

/** The bar only shows when there is somewhere to go. */
export function showTabBar(tabs) {
    return tabs.length > 1;
}

export function tabTitle(id) {
    return {
        general: _('General'),
        network: _('Network'),
        sound: _('Sound'),
        system: _('System'),
        clipboard: _('Clipboard'),
    }[id] ?? id;
}

/**
 * Seconds until full (charging) or empty (discharging), from sysfs values
 * (energy_* / power_now in µWh / µW, or charge_* / current_now in µAh / µA:
 * the units cancel). null when it cannot be told.
 */
export function batteryTimeLeft({status, energyNow, energyFull, powerNow}) {
    if (!(powerNow > 0) || !Number.isFinite(energyNow))
        return null;
    if (status === 'Discharging')
        return Math.round(energyNow / powerNow * 3600);
    if (status === 'Charging' && Number.isFinite(energyFull) && energyFull > energyNow)
        return Math.round((energyFull - energyNow) / powerNow * 3600);
    return null;
}

function duration(seconds) {
    const min = Math.max(1, Math.ceil(seconds / 60));
    const h = Math.floor(min / 60), m = min % 60;
    if (!h)
        return _f('%s min', m);
    return m ? _f('%s h %s min', h, m) : _f('%s h', h);
}

/** "2 h 10 min left" / "Full in 35 min" / '' */
export function batteryTimeText(status, seconds) {
    if (seconds === null || !Number.isFinite(seconds))
        return '';
    return status === 'Charging' ? _f('Full in %s', duration(seconds)) : _f('%s left', duration(seconds));
}

/** Keep-awake step (lib/caffeine.js STEPS): 0 off, -1 endless, else seconds. */
export function awakeLabel(seconds) {
    if (seconds === 0)
        return _('Off');
    if (seconds < 0)
        return _('Always');
    return duration(seconds);
}

/** Keep-awake steps, as in lib/caffeine.js STEPS: off, 30 min, 1 h, 3 h, endless. */
export const AWAKE_STEPS = [0, 30 * 60, 60 * 60, 3 * 60 * 60, -1];

/** The step to show as chosen for `remaining` seconds (Infinity = endless, <= 0 = off). */
export function awakeStep(remaining) {
    if (!(remaining > 0))
        return 0;
    if (remaining === Infinity)
        return -1;
    const timed = AWAKE_STEPS.filter(s => s > 0);
    return timed.find(s => remaining <= s + 5) ?? timed.at(-1);
}

/** First number among raw sysfs reads; a missing file (null) or '' is skipped, not read as 0. */
export function firstNumber(reads) {
    for (const r of reads) {
        if (r === null || r === undefined || String(r).trim() === '')
            continue;
        const v = Number(r);
        if (Number.isFinite(v))
            return v;
    }
    return NaN;
}
