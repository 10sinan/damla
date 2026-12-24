// System row of the Quick Settings island:
//   [battery 45%]   [screenshot] [clipboard] [settings] [lock] [power]
// The clipboard button opens the "Clipboard" page (only while it is registered).
// The battery and power buttons open the "System" page (in ctx.pages):
// power mode, keep awake, battery details, Sleep · Restart · Shut down · Log out.
import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';

import {IslandModule} from '../base.js';
import {_} from '../../lib/i18n.js';
import {PowerProfiles} from '../../lib/powerProfiles.js';
import {AWAKE_STEPS, awakeLabel, awakeStep, batteryTimeLeft, batteryTimeText, firstNumber} from '../../lib/qsTabs.js';
import {pressFeedback} from '../../lib/widgets.js';
import {listDir, tryReadText} from '../../lib/proc.js';

const PS = '/sys/class/power_supply';

const PROFILE_NAMES = () => ({'power-saver': _('Saver'), 'balanced': _('Balanced'), 'performance': _('Performance')});

function batteryIcon(pct, charging) {
    const level = Math.min(100, Math.round(pct / 10) * 10);
    return `battery-level-${level}${charging ? '-charging' : ''}-symbolic`;
}

export default class SystemModule extends IslandModule {
    static id = 'system';
    static slot = 'main';

    async init() {
        this._actions = SystemActions.getDefault();
        this._bat = null;
        for (const name of await listDir(PS, this.cancellable).catch(() => [])) {
            const type = await tryReadText(`${PS}/${name}/type`, this.cancellable);
            const scope = await tryReadText(`${PS}/${name}/scope`, this.cancellable);
            if (type === 'Battery' && scope !== 'Device') {
                this._bat = `${PS}/${name}`;
                break;
            }
        }
        this._power = new PowerProfiles();
        this._hasPower = await this._power.init(this.cancellable);
        this._unsubPower = this._power.subscribe(() => this._syncPage());
        this._caffeine = this.ctx?.services?.caffeine ?? null;
        this._unsubCaffeine = this._caffeine?.subscribe(() => this._syncPage()) ?? null;
        this._pageOpen = false;
    }

    _iconButton(iconName, tooltip, onClick) {
        const b = new St.Button({style_class: 'di-round-button', can_focus: false,
            accessible_name: tooltip,
            child: new St.Icon({icon_name: iconName, icon_size: 20})});
        b.connect('clicked', onClick);
        pressFeedback(b);
        return b;
    }

    _run(fn) {
        // Close the island first so dialogs / the screenshot UI see a clean screen.
        this.ctx?.collapse?.();
        fn();
    }

    buildExpanded() {
        const box = new St.BoxLayout({style_class: 'di-system', orientation: Clutter.Orientation.VERTICAL});
        const openSystem = button => this.ctx?.pages?.open('system', button);   // it grows out of that button

        const row = new St.BoxLayout({style_class: 'di-system-row'});
        this._batBox = new St.BoxLayout({style_class: 'di-battery', y_align: Clutter.ActorAlign.CENTER});
        this._batIcon = new St.Icon({icon_size: 20, icon_name: 'battery-level-50-symbolic'});
        this._batLabel = new St.Label({style_class: 'di-battery-label', y_align: Clutter.ActorAlign.CENTER});
        this._batBox.add_child(this._batIcon);
        this._batBox.add_child(this._batLabel);
        const batButton = new St.Button({style_class: 'di-battery-button', child: this._batBox, can_focus: false,
            visible: !!this._bat, accessible_name: _('System'), x_align: Clutter.ActorAlign.START});
        batButton.connect('clicked', openSystem);
        row.add_child(batButton);
        row.add_child(new St.Widget({x_expand: true}));

        const a = this._actions;
        row.add_child(this._iconButton('screenshooter-symbolic', _('Screenshot'),
            () => this._run(() => a.activateScreenshotUI())));
        // clipboard history (modules/qs/clipboard.js): shown only while that page exists
        this._clipButton = this._iconButton('edit-paste-symbolic', _('Clipboard'),
            button => this.ctx?.pages?.open('clipboard', button));
        const syncClip = ({ids}) => {
            if (this._clipButton)
                this._clipButton.visible = ids.includes('clipboard');
        };
        syncClip({ids: this.ctx?.pages?.ids() ?? []});
        this._unsubPages?.();
        this._unsubPages = this.ctx?.pages?.subscribe(syncClip) ?? null;
        row.add_child(this._clipButton);
        row.add_child(this._iconButton('org.gnome.Settings-symbolic', _('Settings'),
            () => this._run(() => Shell.AppSystem.get_default().lookup_app('org.gnome.Settings.desktop')?.activate())));
        row.add_child(this._iconButton('system-lock-screen-symbolic', _('Lock'),
            () => this._run(() => a.activateLockScreen())));
        this._powerButton = this._iconButton('system-shutdown-symbolic', _('Power'), openSystem);
        row.add_child(this._powerButton);
        box.add_child(row);

        this.ctx?.pages?.register({
            id: 'system',
            build: host => this._buildSystemPage(host),
            onClose: () => this._dropSystemPage(),
        });

        box.connect('destroy', () => {
            this.ctx?.pages?.unregister('system');
            this._unsubPages?.();
            this._unsubPages = null;
            this._batBox = this._batIcon = this._batLabel = this._powerButton = this._clipButton = null;
        });
        this.tick().catch(() => {});
        return box;
    }

    // ------------------------------------------------------------ system page

    _section(text) {
        return new St.Label({style_class: 'di-page-section', text});
    }

    /** One row of equal buttons, exactly one of them checked. */
    _segment(items, onPick) {
        const seg = new St.BoxLayout({style_class: 'di-qs-segment', x_expand: true});
        for (const {key, text} of items) {
            const b = new St.Button({style_class: 'di-qs-segment-item', toggle_mode: true, can_focus: false,
                x_expand: true, accessible_name: text});
            const l = new St.Label({style_class: 'di-qs-segment-label', text, x_expand: true, natural_width: 0, min_width: 0});
            b.set_child(l);
            b._key = key;
            b.connect('clicked', () => {
                onPick(key);
                this._syncPage();   // toggle_mode unchecks a clicked active button; same value = no signal
            });
            seg.add_child(b);
        }
        return seg;
    }

    _buildSystemPage(host) {
        this._pageOpen = true;
        const a = this._actions;

        // power mode (power-profiles-daemon)
        const ppBox = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style_class: 'di-qs-page-group',
            visible: !!this._hasPower});
        ppBox.add_child(this._section(_('POWER MODE')));
        const names = PROFILE_NAMES();
        this._ppSegment = this._segment(
            (this._hasPower ? this._power.available : []).map(p => ({key: p, text: names[p] ?? p})),
            p => this._power.set(p));
        this._ppSegment.visible = !!this._hasPower;
        ppBox.add_child(this._ppSegment);
        host.add_child(ppBox);

        // keep awake
        const awakeBox = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style_class: 'di-qs-page-group',
            visible: !!this._caffeine});
        awakeBox.add_child(this._section(_('KEEP AWAKE')));
        this._awakeSegment = this._segment(AWAKE_STEPS.map(sec => ({key: sec, text: awakeLabel(sec)})),
            sec => this._caffeine?.set(sec));
        awakeBox.add_child(this._awakeSegment);
        host.add_child(awakeBox);

        // battery
        this._batSection = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style_class: 'di-qs-page-group',
            visible: !!this._bat});
        this._batSection.add_child(this._section(_('BATTERY')));
        const batRow = new St.BoxLayout({style_class: 'di-qs-battery-row'});
        this._batPageIcon = new St.Icon({icon_size: 22, icon_name: 'battery-level-50-symbolic'});
        const col = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        this._batPageLabel = new St.Label({style_class: 'di-page-row-name', text: this._batLabel?.text ?? ''});
        this._batTimeLabel = new St.Label({style_class: 'di-page-row-status', text: ''});
        for (const l of [this._batPageLabel, this._batTimeLabel])
            l.set({natural_width: 0, min_width: 0});
        col.add_child(this._batPageLabel);
        col.add_child(this._batTimeLabel);
        batRow.add_child(this._batPageIcon);
        batRow.add_child(col);
        this._batSection.add_child(batRow);
        host.add_child(this._batSection);

        // session
        const sessionBox = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style_class: 'di-qs-page-group'});
        sessionBox.add_child(this._section(_('SESSION')));
        this._sessionRow = new St.BoxLayout({style_class: 'di-qs-session-row'});
        const choice = (text, fn, can) => {
            const b = new St.Button({style_class: 'di-chip di-power-choice', label: text,
                can_focus: false, x_expand: true, visible: can()});
            b.connect('clicked', () => this._run(fn));
            this._sessionRow.add_child(b);
        };
        choice(_('Sleep'), () => a.activateSuspend(), () => a.canSuspend ?? true);
        choice(_('Restart'), () => a.activateRestart(), () => a.canRestart ?? true);
        choice(_('Shut down'), () => a.activatePowerOff(), () => a.canPowerOff ?? true);
        choice(_('Log out'), () => a.activateLogout(), () => a.canLogout ?? true);
        sessionBox.add_child(this._sessionRow);
        host.add_child(sessionBox);

        this._syncPage();
        this.tick().catch(() => {});
    }

    _dropSystemPage() {
        this._pageOpen = false;   // the host destroys the actors
        this._ppSegment = this._awakeSegment = this._batSection = this._sessionRow = null;
        this._batPageIcon = this._batPageLabel = this._batTimeLabel = null;
    }

    _syncPage() {
        if (!this._pageOpen)
            return;
        const active = this._hasPower ? this._power.active : '';
        for (const b of this._ppSegment?.get_children() ?? [])
            b.checked = b._key === active;
        const step = awakeStep(this._caffeine?.remaining ?? 0);
        for (const b of this._awakeSegment?.get_children() ?? [])
            b.checked = b._key === step;
    }

    async tick() {
        if (!this._bat || !this._batLabel)
            return;
        const [cap, status] = await Promise.all([
            tryReadText(`${this._bat}/capacity`, this.cancellable),
            tryReadText(`${this._bat}/status`, this.cancellable),
        ]);
        const pct = Number(cap);
        if (!this._batLabel || !Number.isFinite(pct))
            return;
        const charging = status === 'Charging';
        const note = charging ? _('charging') : status === 'Full' ? _('full')
            : status === 'Not charging' ? _('plugged in') : '';
        const text = note ? `${pct}% · ${note}` : `${pct}%`;
        if (this._batLabel.text !== text)
            this._batLabel.text = text;
        this._batIcon.icon_name = batteryIcon(pct, charging || status === 'Not charging' || status === 'Full');

        if (!this._pageOpen || !this._batPageLabel)
            return;
        this._batPageLabel.text = text;
        this._batPageIcon.icon_name = this._batIcon.icon_name;
        // a missing file reads as null: firstNumber skips it (charge_* batteries have no energy_*)
        const num = async names => firstNumber(
            await Promise.all(names.map(n => tryReadText(`${this._bat}/${n}`, this.cancellable))));
        const energy = await num(['energy_now', 'charge_now']);
        const full = await num(['energy_full', 'charge_full']);
        const power = Math.abs(await num(['power_now', 'current_now']));
        if (this._batTimeLabel)
            this._batTimeLabel.text = batteryTimeText(status, batteryTimeLeft({status, energyNow: energy, energyFull: full, powerNow: power}));
    }

    destroy() {
        this._actions = null;
        this._unsubPower?.();
        this._power?.destroy();
        this._unsubCaffeine?.();
        this._power = this._caffeine = this._unsubPower = this._unsubCaffeine = null;
        this._unsubPages?.();
        this._unsubPages = null;
        this._dropSystemPage();
        this._batBox = this._batIcon = this._batLabel = this._powerButton = this._clipButton = null;
        super.destroy();
    }
}
