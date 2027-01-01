// Settings window (GNOME Extensions app -> Damla -> Settings).
// The same settings are available in the terminal with `damla-config`.
import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import {_, _f, setLanguage} from './lib/i18n.js';
import {THEMES} from './lib/themes.js';
import {calibratedLimit, formatTokens} from './lib/claudeUsage.js';
import {currentWindowSync} from './lib/claudeScan.js';

Gio._promisify(Gio.DBusConnection.prototype, 'call', 'call_finish');

const LOKSCRN = 'lokscrn@10sinan.github.io';
const MODULES = {
    'center-modules': ['music', 'calendar', 'notifications', 'claude'],
    'stats-modules': ['workspaces', 'cpu', 'ram', 'temp', 'net', 'battery', 'gpu', 'disk', 'graph', 'procs'],
    'qs-modules': ['sliders', 'toggles', 'clipboard', 'system'],
    'events': ['power', 'battery-low', 'wifi', 'bluetooth', 'privacy', 'thermal', 'memory', 'disk',
        'lockkey', 'layout', 'meeting', 'powersaver'],
};
// Liquid glass presets: [id, label, values]. Keys are liquid-glass-<name>. Written by the
// preset picker; the picker shows "Custom" when the current values match none of them.
const GLASS_PRESETS = () => [
    ['clear', _('Clear glass'), {refraction: 60, rim: 24, tint: 40, blur: false, highlight: 50, dispersion: 40}],
    ['frosted', _('Frosted'), {refraction: 45, rim: 22, tint: 30, blur: true, 'blur-radius': 12, highlight: 45, dispersion: 25}],
    ['strong', _('Strong'), {refraction: 100, rim: 36, tint: 35, blur: false, highlight: 80, dispersion: 70}],
    ['subtle', _('Subtle'), {refraction: 25, rim: 16, tint: 50, blur: true, 'blur-radius': 8, highlight: 30, dispersion: 0}],
];
const GLASS_KEYS = ['refraction', 'rim', 'tint', 'blur', 'blur-radius', 'highlight', 'dispersion'];

const COMPACT_CAPABLE = new Set(['music', 'cpu', 'ram', 'temp', 'net', 'battery', 'disk']);
const PANEL_KEY = {'center-modules': 'center-compact-modules', 'stats-modules': 'stats-compact-modules'};

const NAMES = () => ({
    claude: _('Claude Code usage'), music: _('Music player'), calendar: _('Calendar'), notifications: _('Notification list'),
    cpu: _('CPU usage'), ram: _('RAM usage'), temp: _('CPU temperature'), net: _('Network speed'),
    battery: _('Battery'), gpu: _('GPU usage'), disk: _('Disk usage'), graph: _('Live graphs (60 s)'),
    procs: _('Top resource-using apps'),
    workspaces: _('Workspaces and windows'),
    sliders: _('Volume + brightness (with sound output and app volume)'), toggles: _('Toggles (Wi-Fi, Bluetooth, ...)'),
    clipboard: _('Clipboard history (last 10)'), system: _('Battery + system buttons'),
    power: _('Charger plugged / unplugged'), 'battery-low': _('Battery low (20%, 10%)'),
    wifi: _('Wi-Fi connected / lost'), bluetooth: _('Bluetooth device connected / disconnected'),
    privacy: _('Microphone / camera in use'), thermal: _('System hot (CPU above 90°C)'),
    memory: _('Low memory (above 90%)'), lockkey: _('Caps Lock / Num Lock toggled'),
    layout: _('Keyboard layout changed'), meeting: _('Meeting mode on / off'),
    powersaver: _('Power saver on / off'),
});

export default class DamlaPrefs extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const s = this.getSettings();
        setLanguage(s.get_string('language'));
        window.set_default_size(680, 760);
        window.add(this._general(s, window));
        window.add(this._features(s));
        window.add(this._claude(s, window));
        window.add(this._timing(s));
        window.add(this._modules(s));
    }

    _switch(s, group, key, title, subtitle = '') {
        const row = new Adw.SwitchRow({title, subtitle});
        s.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(row);
        return row;
    }

    /**
     * A switch that asks before it turns ON (turning it off never asks). The
     * setting only changes after the user confirms in the dialog.
     */
    _confirmSwitch(s, group, window, key, title, subtitle, heading, body) {
        const row = new Adw.SwitchRow({title, subtitle, active: s.get_boolean(key)});
        let syncing = false;
        const show = on => {
            syncing = true;
            row.active = on;
            syncing = false;
        };
        row.connect('notify::active', () => {
            if (syncing)
                return;
            if (!row.active) {
                s.set_boolean(key, false);
                return;
            }
            show(false);   // stays off until confirmed
            const dialog = new Adw.AlertDialog({heading, body});
            dialog.add_response('cancel', _('Cancel'));
            dialog.add_response('enable', _('Enable'));
            dialog.set_response_appearance('enable', Adw.ResponseAppearance.DESTRUCTIVE);
            dialog.set_default_response('cancel');
            dialog.set_close_response('cancel');
            dialog.connect('response', (_dialog, response) => {
                if (response === 'enable') {
                    s.set_boolean(key, true);
                    show(true);
                }
            });
            dialog.present(window);
        });
        const id = s.connect(`changed::${key}`, () => show(s.get_boolean(key)));   // e.g. the feature switched itself off
        row.connect('destroy', () => s.disconnect(id));
        group.add(row);
    }

    _spin(s, group, key, title, subtitle, step) {
        const range = s.settings_schema.get_key(key).get_range().deepUnpack()[1].deepUnpack();
        const row = new Adw.SpinRow({
            title, subtitle,
            adjustment: new Gtk.Adjustment({lower: range[0], upper: range[1], step_increment: step,
                page_increment: step * 5}),
        });
        s.bind(key, row.adjustment, 'value', Gio.SettingsBindFlags.DEFAULT);
        group.add(row);
        return row;
    }

    /** An integer setting as a slider (range from the schema). */
    _slider(s, group, key, title, subtitle = '', unit = '') {
        const range = s.settings_schema.get_key(key).get_range().deepUnpack()[1].deepUnpack();
        const row = new Adw.ActionRow({title, subtitle});
        const scale = new Gtk.Scale({
            adjustment: new Gtk.Adjustment({lower: range[0], upper: range[1], step_increment: 1, page_increment: 5}),
            digits: 0, draw_value: true, value_pos: Gtk.PositionType.RIGHT,
            hexpand: true, valign: Gtk.Align.CENTER, width_request: 240,
        });
        scale.set_format_value_func((_scale, v) => `${Math.round(v)}${unit}`);
        s.bind(key, scale.adjustment, 'value', Gio.SettingsBindFlags.DEFAULT);
        row.add_suffix(scale);
        group.add(row);
        return row;
    }

    /** Keep `row` sensitive only while every boolean key in `keys` is on. */
    _sensitiveWhile(s, row, keys) {
        const sync = () => {
            row.sensitive = keys.every(k => s.get_boolean(k));
        };
        const ids = keys.map(k => s.connect(`changed::${k}`, sync));
        row.connect('destroy', () => ids.forEach(id => s.disconnect(id)));
        sync();
    }

    /**
     * Liquid glass: on/off, preview, presets and the look sliders. Every value applies
     * live to the islands (extension.js GLASS_LIVE_KEYS), so with Preview on the open
     * centre island changes while a slider moves.
     */
    _liquidGlass(s, window) {
        const group = new Adw.PreferencesGroup({
            title: _('Liquid glass'),
            description: _('The open island becomes a piece of glass that bends what is behind its rim. Changes apply instantly.'),
        });
        this._switch(s, group, 'liquid-glass', _('Liquid glass look'),
            _('Open island: real glass that bends what is behind its rim; closed: translucent body (overrides the strength above)'));

        const rows = [];
        const preview = this._switch(s, group, 'liquid-glass-preview', _('Preview'),
            _('Keeps the centre island open while this window is open'));
        // a preview never outlives the window
        window.connect('close-request', () => {
            s.set_boolean('liquid-glass-preview', false);
            return false;
        });
        rows.push(preview);

        const presets = GLASS_PRESETS();
        const preset = new Adw.ComboRow({
            title: _('Preset'),
            model: Gtk.StringList.new([...presets.map(p => p[1]), _('Custom')]),
        });
        const read = k => k === 'blur' ? s.get_boolean('liquid-glass-blur') : s.get_int(`liquid-glass-${k}`);
        const matches = v => GLASS_KEYS.every(k => {
            if (k === 'blur-radius')
                return !v.blur || read(k) === v[k];
            return read(k) === v[k];
        });
        let syncing = false;
        const sync = () => {
            const i = presets.findIndex(p => matches(p[2]));
            syncing = true;
            preset.selected = i >= 0 ? i : presets.length;
            syncing = false;
        };
        preset.connect('notify::selected', () => {
            const p = presets[preset.selected];
            if (syncing || !p)
                return;   // "Custom" changes nothing
            for (const [k, v] of Object.entries(p[2])) {
                if (k === 'blur')
                    s.set_boolean('liquid-glass-blur', v);
                else
                    s.set_int(`liquid-glass-${k}`, v);
            }
        });
        const ids = GLASS_KEYS.map(k => s.connect(`changed::liquid-glass-${k}`, sync));
        preset.connect('destroy', () => ids.forEach(id => s.disconnect(id)));
        sync();
        group.add(preset);
        rows.push(preset);

        rows.push(this._slider(s, group, 'liquid-glass-refraction', _('Refraction'),
            _('How strongly the rim bends what is behind it; 0 = flat glass'), '%'));
        rows.push(this._slider(s, group, 'liquid-glass-rim', _('Rim width'),
            _('Width of the curved, light-bending edge'), ' px'));
        rows.push(this._slider(s, group, 'liquid-glass-tint', _('Tint'),
            _('How dark the glass is; more tint keeps text readable on bright backgrounds'), '%'));
        rows.push(this._slider(s, group, 'liquid-glass-highlight', _('Highlight'),
            _('Light along the bottom edge'), '%'));
        rows.push(this._slider(s, group, 'liquid-glass-dispersion', _('Color fringe'),
            _('Red / blue split where the rim bends the most'), '%'));
        rows.push(this._switch(s, group, 'liquid-glass-blur', _('Frosted glass'),
            _('Needs Liquid glass look: blurs what is seen through the open island')));
        const radius = this._slider(s, group, 'liquid-glass-blur-radius', _('Blur amount'), '', ' px');
        this._sensitiveWhile(s, radius, ['liquid-glass', 'liquid-glass-blur']);
        for (const row of rows)
            this._sensitiveWhile(s, row, ['liquid-glass']);
        return group;
    }

    _combo(s, group, key, title, subtitle, choices, onChange) {
        const row = new Adw.ComboRow({title, subtitle, model: Gtk.StringList.new(choices.map(c => c[1]))});
        const sync = () => {
            const i = choices.findIndex(c => c[0] === s.get_string(key));
            if (i >= 0 && row.selected !== i)
                row.selected = i;
        };
        sync();
        row.connect('notify::selected', () => {
            const v = choices[row.selected]?.[0];
            if (v && v !== s.get_string(key)) {
                s.set_string(key, v);
                onChange?.();
            }
        });
        group.add(row);
    }

    _general(s, window) {
        const page = new Adw.PreferencesPage({title: _('General'), icon_name: 'preferences-system-symbolic'});

        const islands = new Adw.PreferencesGroup({title: _('Islands')});
        this._switch(s, islands, 'center-enabled', _('Center island'), _('Replaces the panel clock'));
        this._switch(s, islands, 'stats-enabled', _('Left island'), _('Statistics; replaces the Activities button'));
        this._switch(s, islands, 'qs-enabled', _('Right island'), _('Quick Settings'));
        this._switch(s, islands, 'expand-on-hover', _('Open on hover'));
        this._switch(s, islands, 'auto-hide', _('Hide the islands'),
            _('The nearest one drops out when the pointer comes to the top edge'));
        this._switch(s, islands, 'hide-panel', _('Hide the top panel'),
            _('Only the islands stay; together with the switch above, windows fill the whole screen'));
        this._switch(s, islands, 'shortcut-qs', _('Super+S opens the right island'));
        page.add(islands);

        const look = new Adw.PreferencesGroup({title: _('Look')});
        this._combo(s, look, 'language', 'Dil / Language', '',
            [['tr', 'Türkçe'], ['en', 'English']], () => {
                // reopen so this window switches language too
                setLanguage(s.get_string('language'));
                window.close();
            });
        this._combo(s, look, 'theme', _('Color theme'), '',
            Object.keys(THEMES).map(k => [k, _(THEMES[k].label)]));
        const accent = new Adw.EntryRow({title: _('Accent color (#rrggbb, empty = theme color)')});
        accent.text = s.get_string('accent-color');
        accent.connect('changed', () => {
            const t = accent.text.trim();
            if (t === '' || /^#[0-9a-fA-F]{6}$/.test(t))
                s.set_string('accent-color', t.toLowerCase());
        });
        const pick = new Gtk.ColorDialogButton({valign: Gtk.Align.CENTER, dialog: new Gtk.ColorDialog()});
        const rgba = new Gdk.RGBA();
        if (/^#[0-9a-fA-F]{6}$/.test(accent.text))
            rgba.parse(accent.text);
        pick.rgba = rgba;
        pick.connect('notify::rgba', () => {
            const c = pick.rgba;
            const h = v => Math.round(v * 255).toString(16).padStart(2, '0');
            accent.text = `#${h(c.red)}${h(c.green)}${h(c.blue)}`;
        });
        accent.add_suffix(pick);
        look.add(accent);
        const classic = this._spin(s, look, 'glass-strength', _('Classic glass strength'),
            '0 = ' + _('solid') + ' · ' + _('used while Liquid glass is off'), 5);
        s.bind('liquid-glass', classic, 'sensitive', Gio.SettingsBindFlags.GET | Gio.SettingsBindFlags.INVERT_BOOLEAN);
        this._switch(s, look, 'show-seconds', _('Show seconds on the clock'));
        page.add(look);
        page.add(this._liquidGlass(s, window));
        page.add(this._lockScreen(window));

        return page;
    }

    /** The lock screen is a separate extension: open its settings, or its page if it is not installed. */
    _lockScreen(window) {
        const group = new Adw.PreferencesGroup({title: _('Lock screen')});
        const row = new Adw.ActionRow({title: 'Lokscrn', activatable: true,
            subtitle: _('The centre island on the lock screen; a separate extension')});
        row.add_suffix(new Gtk.Image({icon_name: 'go-next-symbolic'}));
        const call = (method, params) => Gio.DBus.session.call('org.gnome.Shell.Extensions', '/org/gnome/Shell/Extensions',
            'org.gnome.Shell.Extensions', method, params, null, Gio.DBusCallFlags.NONE, -1, null);
        row.connect('activated', async () => {
            try {
                const [info] = (await call('GetExtensionInfo', new GLib.Variant('(s)', [LOKSCRN]))).deepUnpack();
                if (!info.uuid) {
                    Gio.AppInfo.launch_default_for_uri('https://github.com/10sinan/lokscrn', null);
                    return;
                }
                // GNOME shows one settings window at a time
                window.close();
                await call('OpenExtensionPrefs', new GLib.Variant('(ssa{sv})', [LOKSCRN, '', {}]));
            } catch (e) {
                console.warn(`Damla: cannot open the settings of Lokscrn: ${e.message}`);
            }
        });
        group.add(row);
        return group;
    }

    _features(s) {
        const page = new Adw.PreferencesPage({title: _('Features'), icon_name: 'starred-symbolic'});
        const feat = new Adw.PreferencesGroup({title: _('Features')});
        this._switch(s, feat, 'clipboard-history', _('Clipboard history'),
            _('Last 10 copies, memory only, never written to disk. Off by default: it reads everything you copy (password manager copies are skipped)'));
        this._switch(s, feat, 'music-popup', _('Preview on track change'));
        this._switch(s, feat, 'osd-enabled', _('Volume/brightness indicator in the island'));
        this._switch(s, feat, 'notification-preview', _('Notification preview'));
        this._switch(s, feat, 'screenshot-preview', _('Screenshot thumbnail'));
        this._switch(s, feat, 'meeting-mode', _('Meeting mode (mic/camera → Do Not Disturb)'));
        this._switch(s, feat, 'auto-power-saver', _('Auto Power Saver on low battery'));
        this._spin(s, feat, 'auto-power-saver-level', _('Power saver battery level'), '%', 5);
        page.add(feat);
        return page;
    }

    _claude(s, window) {
        const page = new Adw.PreferencesPage({title: 'Claude', icon_name: 'utilities-terminal-symbolic'});
        const feat = new Adw.PreferencesGroup({title: 'Claude Code'});
        this._switch(s, feat, 'claude-notify', _('Claude Code notifications'),
            _('When Claude finishes or waits for you (run: damla-config claude-hooks install)'));
        this._confirmSwitch(s, feat, window, 'claude-real-usage', _('Claude: real quota from Anthropic'),
            _('Same numbers as /usage. Reads Claude Code\'s login token and sends it only to api.anthropic.com'),
            _('Let Damla use your Claude login?'),
            _('To show your real plan quota it reads the login token that Claude Code keeps in ~/.claude/.credentials.json and sends it to api.anthropic.com, and nowhere else, about every 3 minutes. The token is never logged or saved by Damla. If a request fails the feature switches itself off. Turn it on only if you are comfortable with this.'));
        this._switch(s, feat, 'claude-quota-alerts', _('Claude: warn at 80% and 95% of the quota'),
            _('Needs the real quota setting above'));
        this._switch(s, feat, 'claude-permission-buttons', _('Claude: allow / deny permissions from the island'),
            _('Mouse click only. If you do not answer, Claude Code asks as usual'));
        this._switch(s, feat, 'claude-agents-panel', _('Claude: session details and agents on hover'),
            _('Hover the Claude card to see whether the limit lasts at this pace and how many sessions are working or waiting. Read from the local session logs; no project, command or file names are shown'));
        this._spin(s, feat, 'claude-token-limit', _('Claude token limit (K per 5 h)'),
            _('0 = just show the tokens used; set your own limit to see how much is left'), 1000);
        // calibration: type the session % that Claude Code's /usage shows
        const cal = new Adw.EntryRow({title: _('Calibrate: session % shown by /usage'), show_apply_button: true,
            input_purpose: Gtk.InputPurpose.NUMBER});
        cal.connect('apply', () => {
            const pct = parseFloat(cal.text.replace(',', '.').replace('%', ''));
            const w = currentWindowSync();
            const limit = calibratedLimit(w.used, pct);
            if (!limit) {
                window.add_toast(new Adw.Toast({title: w.active ? _('Enter a percentage between 1 and 100')
                    : _('No active Claude session to calibrate with')}));
                return;
            }
            s.set_int('claude-token-limit', Math.min(100000000, Math.max(1, Math.round(limit / 1000))));
            cal.text = '';
            window.add_toast(new Adw.Toast({title: _f('Limit set to %s (%s used = %s%)', formatTokens(limit),
                formatTokens(w.used), pct)}));
        });
        feat.add(cal);
        page.add(feat);
        return page;
    }

    _timing(s) {
        const page = new Adw.PreferencesPage({title: _('Timing'), icon_name: 'preferences-system-time-symbolic'});
        const g = new Adw.PreferencesGroup({title: _('Timing'), description: _('Values in milliseconds')});
        this._spin(s, g, 'hover-expand-delay', _('Open delay'), '0 = ' + _('instant'), 50);
        this._spin(s, g, 'leave-collapse-delay', _('Close delay'), '', 50);
        this._spin(s, g, 'auto-collapse', _('Auto close'), '0 = ' + _('never'), 500);
        this._spin(s, g, 'animation-duration', _('Animation speed'), _('Smaller = faster') + ', 0 = ' + _('none'), 20);
        this._spin(s, g, 'notification-duration', _('Notification preview time'), '', 500);
        this._spin(s, g, 'poll-compact', _('Refresh (collapsed)'), '', 250);
        this._spin(s, g, 'poll-expanded', _('Refresh (expanded)'), '', 250);
        this._switch(s, g, 'spring', _('Spring effect'), _('A slight bounce when opening'));
        this._switch(s, g, 'morph-blur', _('Blur while opening/closing'), _('Content blurs while the island changes shape'));
        page.add(g);
        return page;
    }

    _modules(s) {
        const page = new Adw.PreferencesPage({title: _('Modules'), icon_name: 'view-list-symbolic'});
        const titles = {
            'center-modules': _('Shown under the clock'),
            'stats-modules': _('Statistics (top-left corner)'),
            'qs-modules': _('Panel sections (top to bottom)'),
            'events': _('Events that open the island briefly'),
        };
        const names = NAMES();
        for (const [key, all] of Object.entries(MODULES)) {
            const group = new Adw.PreferencesGroup({title: titles[key]});
            const panelKey = PANEL_KEY[key];
            let rows = [];

            const render = () => {
                for (const r of rows)
                    group.remove(r);
                rows = [];
                const on = s.get_strv(key);
                const order = [...on, ...all.filter(m => !on.includes(m))];
                order.forEach((id, idx) => {
                    const row = new Adw.ActionRow({title: names[id] ?? id});
                    const sw = new Gtk.Switch({active: on.includes(id), valign: Gtk.Align.CENTER});
                    sw.connect('notify::active', () => {
                        const cur = s.get_strv(key);
                        if (sw.active === cur.includes(id))
                            return;
                        if (sw.active) {
                            cur.push(id);
                            cur.sort((a, b) => order.indexOf(a) - order.indexOf(b));
                        } else {
                            cur.splice(cur.indexOf(id), 1);
                        }
                        s.set_strv(key, cur);
                        render();
                    });
                    if (panelKey && COMPACT_CAPABLE.has(id)) {
                        const chk = new Gtk.CheckButton({valign: Gtk.Align.CENTER,
                            tooltip_text: _('Also show in the panel'),
                            active: s.get_strv(panelKey).includes(id)});
                        chk.connect('toggled', () => {
                            const cur = s.get_strv(panelKey).filter(m => m !== id);
                            if (chk.active)
                                cur.push(id);
                            s.set_strv(panelKey, order.filter(m => cur.includes(m)));
                        });
                        row.add_suffix(chk);
                    }
                    if (key !== 'events' && on.includes(id)) {
                        const mk = (icon, step) => {
                            const b = new Gtk.Button({icon_name: icon, valign: Gtk.Align.CENTER, css_classes: ['flat']});
                            b.connect('clicked', () => {
                                const cur = s.get_strv(key);
                                const i = cur.indexOf(id), j = i + step;
                                if (j < 0 || j >= cur.length)
                                    return;
                                [cur[i], cur[j]] = [cur[j], cur[i]];
                                s.set_strv(key, cur);
                                render();
                            });
                            return b;
                        };
                        row.add_suffix(mk('go-up-symbolic', -1));
                        row.add_suffix(mk('go-down-symbolic', 1));
                    }
                    row.add_suffix(sw);
                    row.activatable_widget = sw;
                    group.add(row);
                    rows.push(row);
                });
            };
            render();
            page.add(group);
        }
        return page;
    }
}
