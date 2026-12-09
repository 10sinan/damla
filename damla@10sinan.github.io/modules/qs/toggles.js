// Quick toggles for the Quick Settings island, plus two sub-pages:
//   Wi-Fi  ›  network list (connect)
//   Bluetooth ›  paired devices (connect / disconnect)
// Every toggle talks to the same service GNOME's own toggle uses.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import Graphene from 'gi://Graphene';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {getRfkillManager} from 'resource:///org/gnome/shell/ui/status/rfkill.js';
import * as Util from 'resource:///org/gnome/shell/misc/util.js';

import {IslandModule} from '../base.js';
import {_, _f, pct} from '../../lib/i18n.js';
import {Timer} from '../../lib/disposer.js';
import * as C from '../../lib/constants.js';
import {PowerProfiles} from '../../lib/powerProfiles.js';

const ppName = p => ({'power-saver': _('Saver'), 'balanced': _('Balanced'), 'performance': _('Performance')})[p];
const PP_ICONS = {
    'power-saver': 'power-profile-power-saver-symbolic',
    'balanced': 'power-profile-balanced-symbolic',
    'performance': 'power-profile-performance-symbolic',
};
const MAX_NETWORKS = 8;

Gio._promisify(Gio.DBusProxy, 'new_for_bus', 'new_for_bus_finish');

function label(text, style) {
    const l = new St.Label({style_class: style, text, y_align: Clutter.ActorAlign.CENTER});
    l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    return l;
}

function signalIcon(strength) {
    if (strength >= 80)
        return 'network-wireless-signal-excellent-symbolic';
    if (strength >= 55)
        return 'network-wireless-signal-good-symbolic';
    if (strength >= 30)
        return 'network-wireless-signal-ok-symbolic';
    return 'network-wireless-signal-weak-symbolic';
}

export default class TogglesModule extends IslandModule {
    static id = 'toggles';
    static slot = 'main';

    async init() {
        this._ids = [];   // [object, id] pairs, disconnected in destroy()
        this._connectTimer = new Timer();   // gives up the "connecting" spinner
        this._netOpen = false;

        this._iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._color = new Gio.Settings({schema_id: 'org.gnome.settings-daemon.plugins.color'});
        this._notif = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
        for (const s of [this._iface, this._color, this._notif])
            this._on(s, 'changed', () => this._sync());

        this._caffeine = this.ctx?.services?.caffeine ?? null;
        this._unsubCaffeine = this._caffeine?.subscribe(() => this._sync()) ?? null;

        this._rfkill = getRfkillManager();
        this._on(this._rfkill, 'notify::airplane-mode', () => this._sync());

        // NetworkManager
        try {
            this._NM = (await import('gi://NM')).default;
            Gio._promisify(this._NM.Client, 'new_async', 'new_finish');
            Gio._promisify(this._NM.Client.prototype, 'dbus_set_property', 'dbus_set_property_finish');
            Gio._promisify(this._NM.DeviceWifi.prototype, 'request_scan_async', 'request_scan_finish');
            this._nm = await this._NM.Client.new_async(this.cancellable);
            for (const sig of ['notify::wireless-enabled', 'notify::primary-connection', 'notify::active-connections'])
                this._on(this._nm, sig, () => this._sync());
        } catch (e) {
            if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                throw e;
            this._nm = null;
        }

        // Bluetooth
        try {
            const GnomeBluetooth = (await import('gi://GnomeBluetooth?version=3.0')).default;
            Gio._promisify(GnomeBluetooth.Client.prototype, 'connect_service', 'connect_service_finish');
            this._bt = new GnomeBluetooth.Client();
            for (const sig of ['notify::default-adapter', 'notify::default-adapter-powered'])
                this._on(this._bt, sig, () => this._sync());
        } catch {
            this._bt = null;
        }

        // Power profiles
        this._power = new PowerProfiles();
        this._hasPower = await this._power.init(this.cancellable);
        this._unsubPower = this._power.subscribe(() => this._sync());
    }

    _on(obj, sig, cb) {
        this._ids.push([obj, obj.connect(sig, cb)]);
    }

    // ------------------------------------------------------------ UI

    buildExpanded() {
        this._root = new St.BoxLayout({style_class: 'di-toggles', orientation: Clutter.Orientation.VERTICAL});
        const heroRow = new St.BoxLayout({style_class: 'di-qs-hero-row', x_expand: true});
        this._strip = new St.BoxLayout({style_class: 'di-qs-strip', x_expand: true});
        this._root.add_child(heroRow);
        this._root.add_child(this._strip);
        this._heroMore = {};

        const openNetwork = () => this.ctx?.pages?.open('network');
        this._toggles = {
            wifi: this._hero('wifi', 'network-wireless-symbolic', 'Wi-Fi', () => this._toggleWifi(), openNetwork),
            bt: this._hero('bt', 'bluetooth-active-symbolic', 'Bluetooth', () => this._toggleBt(), openNetwork),
            dark: this._chip('dark-mode-symbolic', _('Dark'), () => this._iface.set_string('color-scheme',
                this._iface.get_string('color-scheme') === 'prefer-dark' ? 'default' : 'prefer-dark')),
            night: this._chip('night-light-symbolic', _('Night light'), () => this._color.set_boolean('night-light-enabled',
                !this._color.get_boolean('night-light-enabled'))),
            dnd: this._chip('notifications-disabled-symbolic', _('Do not disturb'), () => this._notif.set_boolean('show-banners',
                !this._notif.get_boolean('show-banners'))),
            power: this._chip('power-profile-balanced-symbolic', _('Power mode'), () => this._power?.cycle()),
            awake: this._chip('weather-clear-symbolic', _('Keep awake'), () => this._caffeine?.cycle()),
            airplane: this._chip('airplane-mode-symbolic', _('Airplane mode'), () => {
                this._rfkill.airplaneMode = !this._rfkill.airplaneMode;
            }),
        };
        this._heroes = [this._toggles.wifi.actor, this._toggles.bt.actor];
        for (const h of this._heroes)
            heroRow.add_child(h);
        for (const k of ['dark', 'night', 'dnd', 'power', 'awake', 'airplane'])
            this._strip.add_child(this._toggles[k].actor);
        this._heroRow = heroRow;

        this._netRegistered = false;
        this._root.connect('destroy', () => {
            this.ctx?.pages?.unregister('network');
            this._netRegistered = false;
            this._hideTip();
            this._tip?.destroy();
            this._tip = null;
            this._root = this._strip = this._heroRow = this._toggles = this._heroes = null;
            this._heroMore = {};
        });
        this._sync();
        return this._root;
    }

    /** Paints a toggle's on/off state on its icon bubble. */
    _painter(actor, bubble) {
        let wasOn = null;
        return on => {
            if (on === wasOn)
                return;
            wasOn = on;
            if (on) {
                actor.add_style_pseudo_class('checked');
                bubble.set_style(`background-color: ${this.accent}; color: #0b0b0b;`);
            } else {
                actor.remove_style_pseudo_class('checked');
                bubble.set_style(null);
            }
        };
    }

    _bounce(bubble) {
        bubble.remove_all_transitions();
        bubble.set_scale(0.82, 0.82);
        bubble.ease({scale_x: 1, scale_y: 1, duration: C.POP_MS, mode: C.EASE_POP});
    }

    /** Big card: [(icon) Title / subtitle   ›]. The card toggles, › opens the network page. */
    _hero(key, iconName, title, onToggle, onMore) {
        const card = new St.BoxLayout({style_class: 'di-qs-hero', x_expand: true});
        const bubble = new St.Bin({style_class: 'di-toggle-bubble', y_align: Clutter.ActorAlign.CENTER,
            pivot_point: new Graphene.Point({x: 0.5, y: 0.5})});
        const icon = new St.Icon({icon_name: iconName, icon_size: 16});
        bubble.set_child(icon);
        const text = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        const t = label(title, 'di-toggle-title');
        const sub = label('', 'di-toggle-sub');
        for (const l of [t, sub])
            l.set({natural_width: 0, min_width: 0, x_expand: true});
        text.add_child(t);
        text.add_child(sub);
        const inner = new St.BoxLayout({style_class: 'di-toggle-inner', x_expand: true});
        inner.add_child(bubble);
        inner.add_child(text);
        const button = new St.Button({style_class: 'di-qs-hero-main', child: inner, x_expand: true, can_focus: false,
            accessible_name: title});
        button.connect('clicked', () => {
            this._bounce(bubble);
            onToggle();
        });
        card.add_child(button);
        const more = new St.Button({style_class: 'di-qs-hero-more', can_focus: false, y_align: Clutter.ActorAlign.CENTER,
            accessible_name: _('Network'), child: new St.Icon({icon_name: 'go-next-symbolic', icon_size: 12})});
        more.connect('clicked', () => onMore());
        card.add_child(more);
        this._heroMore[key] = more;
        const paint = this._painter(card, bubble);
        return {
            actor: card, button, icon, title,
            set: ({on, subtitle, visible = true, iconName: name}) => {
                card.visible = visible;
                paint(on);
                if (sub.text !== (subtitle ?? ''))
                    sub.text = subtitle ?? '';
                if (name && icon.icon_name !== name)
                    icon.icon_name = name;
            },
        };
    }

    /** Small round icon in the strip; the title is its tooltip / accessible name. */
    _chip(iconName, title, onToggle) {
        const bubble = new St.Bin({style_class: 'di-qs-chip-bubble', pivot_point: new Graphene.Point({x: 0.5, y: 0.5})});
        const icon = new St.Icon({icon_name: iconName, icon_size: 16});
        bubble.set_child(icon);
        const button = new St.Button({style_class: 'di-qs-chip', child: bubble, x_expand: true, can_focus: false,
            accessible_name: title, x_align: Clutter.ActorAlign.CENTER});
        button.connect('clicked', () => {
            this._bounce(bubble);
            onToggle();
        });
        const paint = this._painter(button, bubble);
        const name = () => button.accessible_name;
        button.connect('notify::hover', () => (button.hover ? this._showTip(button, name()) : this._hideTip()));
        return {
            actor: button, button, icon, title,
            set: ({on, subtitle, visible = true, iconName: name}) => {
                button.visible = visible;
                paint(on);
                button.accessible_name = subtitle ? `${title}: ${subtitle}` : title;
                if (button.hover && this._tip?.visible)
                    this._tip.text = button.accessible_name;
                if (name && icon.icon_name !== name)
                    icon.icon_name = name;
            },
        };
    }

    /** The strip has no visible names: hovering a chip shows "Name: state" under it. */
    _showTip(actor, text) {
        if (!this._tip) {
            this._tip = new St.Label({style_class: 'di-qs-tip', visible: false});
            Main.layoutManager.uiGroup.add_child(this._tip);
        }
        this._tip.text = text;
        const [x, y] = actor.get_transformed_position();
        const [w, h] = actor.get_transformed_size();
        const [, tw] = this._tip.get_preferred_width(-1);
        this._tip.set_position(Math.round(x + w / 2 - tw / 2), Math.round(y + h + 6));
        this._tip.show();
    }

    _hideTip() {
        this._tip?.hide();
    }

    // ------------------------------------------------------------ state

    _wifiDevice() {
        return this._nm?.get_devices().find(d => d instanceof this._NM.DeviceWifi) ?? null;
    }

    _sync() {
        if (!this._toggles)
            return;
        const T = this._toggles;

        // Wi-Fi
        const dev = this._wifiDevice();
        const wifiOn = !!this._nm?.wireless_enabled;
        const ap = dev?.active_access_point;
        T.wifi.set({
            visible: !!dev,
            on: wifiOn,
            subtitle: !wifiOn ? _('Off') : ap ? this._ssid(ap) : _('Not connected'),
            iconName: wifiOn && ap ? signalIcon(ap.strength) : 'network-wireless-offline-symbolic',
        });

        // Bluetooth
        const btHas = !!this._bt?.default_adapter;
        const btOn = btHas && this._bt.default_adapter_powered;
        const connected = btOn ? this._btDevices().filter(d => d.connected) : [];
        T.bt.set({
            visible: btHas,
            on: btOn,
            subtitle: !btOn ? _('Off') : connected.length === 1 ? connected[0].alias
                : connected.length ? _f('%s devices', connected.length) : _('On'),
            iconName: btOn ? 'bluetooth-active-symbolic' : 'bluetooth-disabled-symbolic',
        });

        const dark = this._iface.get_string('color-scheme') === 'prefer-dark';
        T.dark.set({on: dark, subtitle: dark ? _('On') : _('Off')});
        const night = this._color.get_boolean('night-light-enabled');
        T.night.set({on: night, subtitle: night ? _('On') : _('Off')});
        const dnd = !this._notif.get_boolean('show-banners');
        T.dnd.set({on: dnd, subtitle: dnd ? _('On') : _('Off')});
        const air = !!this._rfkill?.airplaneMode;
        T.airplane.set({visible: !!this._rfkill?.showAirplaneMode || air, on: air,
            subtitle: air ? _('On') : _('Off')});

        if (T.awake) {
            const left = this._caffeine?.remaining ?? 0;
            T.awake.set({
                visible: !!this._caffeine,
                on: left > 0,
                subtitle: left === Infinity ? _('Until turned off')
                    : left > 0 ? _f('%s min left', Math.max(1, Math.ceil(left / 60))) : _('Off'),
            });
        }

        const profile = this._hasPower ? this._power.active : '';
        T.power.set({
            visible: !!this._hasPower,
            on: profile !== '' && profile !== 'balanced',
            subtitle: ppName(profile) ?? profile,
            iconName: PP_ICONS[profile],
        });

        if (this._heroRow)
            this._heroRow.visible = this._heroes.some(h => h.visible);
        // the Network tab exists only while there is something to show on it
        const wantNet = !!(this._wifiDevice() || this._bt?.default_adapter);
        if (wantNet !== this._netRegistered) {
            this._netRegistered = wantNet;
            if (wantNet) {
                this.ctx?.pages?.register({
                    id: 'network',
                    build: host => this._buildNetworkPage(host),
                    onClose: () => this._dropNetworkPage(),
                });
            } else {
                this.ctx?.pages?.unregister('network');
            }
        }
        if (this._netOpen) {
            this._renderWifi();
            this._renderBt();
        }
    }

    async tick() {
        this._sync();   // signal strength, device connections
    }

    onShown() {
        this._sync();
    }

    onHidden() {
        this._hideTip();
    }

    // ------------------------------------------------------------ actions

    _toggleWifi() {
        if (!this._nm)
            return;
        this._nm.dbus_set_property(this._NM.DBUS_PATH, this._NM.DBUS_INTERFACE, 'WirelessEnabled',
            new GLib.Variant('b', !this._nm.wireless_enabled), 2000, null)
            .catch(e => console.warn(`[damla] Wi-Fi toggle failed: ${e.message}`));
    }

    _toggleBt() {
        if (this._bt?.default_adapter)
            this._bt.default_adapter_powered = !this._bt.default_adapter_powered;
    }

    // ------------------------------------------------------------ network page
    // Wi-Fi and Bluetooth, one section each, on the "Network" tab. The tab bar
    // (modules/qs/tabs.js) hosts it and hides the other sections meanwhile.

    _buildNetworkPage(host) {
        this._netOpen = true;
        this._wifiSig = this._btSig = null;
        this._pageFresh = true;   // stagger the rows of the first render
        this._wifiBox = this._wifiDevice()
            ? new St.BoxLayout({style_class: 'di-subpage', orientation: Clutter.Orientation.VERTICAL}) : null;
        this._btBox = this._bt?.default_adapter
            ? new St.BoxLayout({style_class: 'di-subpage', orientation: Clutter.Orientation.VERTICAL}) : null;
        for (const b of this._netSections())
            host.add_child(b);
        this._wifiDevice()?.request_scan_async(null).catch(() => {});
        this._renderWifi();
        this._renderBt();
        this._pageFresh = false;
    }

    _dropNetworkPage() {
        this._netOpen = false;
        this._wifiBox = this._btBox = null;   // the host destroys the actors
        this._wifiSig = this._btSig = null;
        this._connecting = null;
    }

    _netSections() {
        return [this._wifiBox, this._btBox].filter(Boolean);
    }

    _switch(on, onToggle) {
        const knob = new St.Widget({style_class: 'di-switch-knob'});
        const sw = new St.Button({style_class: 'di-switch', can_focus: false, y_align: Clutter.ActorAlign.CENTER,
            child: knob, x_align: Clutter.ActorAlign.END});
        const paint = state => {
            knob.translation_x = state ? 16 : 0;
            sw.set_style(state ? `background-color: ${this.accent};` : null);
        };
        paint(on);
        sw.connect('clicked', () => {
            on = !on;
            knob.ease({translation_x: on ? 16 : 0, duration: C.SNAP_MS, mode: C.EASE_SLIDE});
            sw.set_style(on ? `background-color: ${this.accent};` : null);
            onToggle();
        });
        return sw;
    }

    _pageHeader(title, on, onToggle) {
        const header = new St.BoxLayout({style_class: 'di-page-header'});
        const t = label(title, 'di-page-title');
        t.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        t.x_expand = true;
        header.add_child(t);
        header.add_child(this._switch(on, onToggle));
        return header;
    }

    _section(text) {
        return label(text, 'di-page-section');
    }

    /**
     * Rebuild a page only if its visible content changed (no flicker on ticks).
     * @param {() => Clutter.Actor} header  built only when the page is rebuilt
     * @param {Array<Clutter.Actor>} body  section labels and rows, top to bottom
     */
    _renderPage(kind, signature, header, body, empty, settingsPanel) {
        const box = kind === 'wifi' ? this._wifiBox : this._btBox;
        const sigKey = kind === 'wifi' ? '_wifiSig' : '_btSig';
        if (!box || signature === this[sigKey])
            return;
        this[sigKey] = signature;
        box.destroy_all_children();
        box.add_child(header());
        const list = new St.BoxLayout({style_class: 'di-page-list', orientation: Clutter.Orientation.VERTICAL});
        if (!body.length) {
            const e = new St.BoxLayout({style_class: 'di-page-empty', orientation: Clutter.Orientation.VERTICAL,
                x_expand: true});
            e.add_child(new St.Label({style_class: 'di-page-empty-text', text: empty, x_align: Clutter.ActorAlign.CENTER}));
            list.add_child(e);
        }
        body.forEach((actor, i) => {
            list.add_child(actor);
            if (this._pageFresh) {
                actor.set({opacity: 0, translation_y: 8});
                actor.ease({opacity: 255, translation_y: 0, delay: 40 + i * 28, duration: C.SLIDE_IN_MS,
                    mode: C.EASE_SLIDE});
            }
        });
        box.add_child(list);

        const more = new St.Button({style_class: 'di-page-more', can_focus: false, x_align: Clutter.ActorAlign.START,
            label: _('More settings…')});
        more.connect('clicked', () => {
            try {
                Util.spawn(['gnome-control-center', settingsPanel]);
            } catch (e) {
                console.warn(`[damla] settings: ${e.message}`);
            }
            this.ctx?.collapse?.();
        });
        box.add_child(more);
        this.ctx?.requestExpandedRelayout?.();
    }

    /** Card row: (icon) Name / status ...... trailing */
    _row({icon, name, status, trailing = null, active = false, busy = false, onClick}) {
        const box = new St.BoxLayout({style_class: 'di-page-row-box', x_expand: true});
        const bubble = new St.Bin({style_class: 'di-page-bubble', y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({icon_name: icon, icon_size: 15})});
        if (active)
            bubble.set_style(`background-color: ${this.accent}; color: #0b0b0b;`);
        box.add_child(bubble);
        const col = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        col.add_child(label(name, 'di-page-row-name'));
        if (status) {
            const st = label(status, 'di-page-row-status');
            if (active)
                st.set_style(`color: ${this.accent};`);
            col.add_child(st);
        }
        box.add_child(col);
        if (busy) {
            const spin = new St.Icon({icon_name: 'process-working-symbolic', icon_size: 14,
                y_align: Clutter.ActorAlign.CENTER, pivot_point: new Graphene.Point({x: 0.5, y: 0.5})});
            spin.ease({rotation_angle_z: 360, duration: 900, mode: Clutter.AnimationMode.LINEAR, repeatCount: -1});
            box.add_child(spin);
        } else if (trailing) {
            box.add_child(new St.Icon({icon_name: trailing, icon_size: 13, y_align: Clutter.ActorAlign.CENTER,
                style_class: 'di-page-row-trailing'}));
        }
        const row = new St.Button({style_class: active ? 'di-page-row di-page-row-active' : 'di-page-row',
            child: box, x_expand: true, can_focus: false});
        row.connect('clicked', onClick);
        return row;
    }

    _ssid(ap) {
        const bytes = ap.get_ssid()?.get_data();
        return bytes ? this._NM.utils_ssid_to_utf8(bytes) : '';
    }

    _renderWifi() {
        const dev = this._wifiDevice();
        const on = !!this._nm?.wireless_enabled;
        const header = () => this._pageHeader('Wi-Fi', on, () => this._toggleWifi());
        if (!dev || !on) {
            this._renderPage('wifi', 'off', header, [], _('Wi-Fi off'), 'wifi');
            return;
        }
        const active = dev.active_access_point;
        const best = new Map();
        for (const ap of dev.get_access_points()) {
            const ssid = this._ssid(ap);
            if (!ssid)
                continue;
            const cur = best.get(ssid);
            if (!cur || ap.strength > cur.strength || ap === active)
                best.set(ssid, ap);
        }
        const activeSsid = active ? this._ssid(active) : null;
        if (this._connecting && this._connecting === activeSsid)
            this._connecting = null;
        const saved = dev.get_available_connections();
        const aps = [...best.entries()]
            .sort(([a, x], [b, y]) => (b === activeSsid) - (a === activeSsid) || y.strength - x.strength)
            .slice(0, MAX_NETWORKS);
        const sig = aps.map(([s, ap]) => `${s}:${Math.round(ap.strength / 25)}:${s === activeSsid}`).join('|') +
            `#${this._connecting}`;
        const body = [];
        const others = [];
        for (const [ssid, ap] of aps) {
            const secured = (ap.flags | ap.wpa_flags | ap.rsn_flags) !== 0;
            const known = saved.some(c => ap.connection_valid(c));
            const isActive = ssid === activeSsid;
            const row = this._row({
                icon: signalIcon(ap.strength),
                name: ssid,
                status: isActive ? _('Connected')
                    : this._connecting === ssid ? _('Connecting…')
                        : known ? _('Saved') : secured ? _('Secured') : _('Open network'),
                trailing: isActive ? 'object-select-symbolic' : secured ? 'changes-prevent-symbolic' : null,
                active: isActive,
                busy: this._connecting === ssid,
                onClick: () => this._connectAp(dev, ap, ssid),
            });
            if (isActive)
                body.push(this._section(_('CURRENT NETWORK')), row);
            else
                others.push(row);
        }
        if (others.length)
            body.push(this._section(_('OTHER NETWORKS')), ...others);
        this._renderPage('wifi', sig, header, body, _('Scanning for networks…'), 'wifi');
    }

    _connectAp(dev, ap, ssid) {
        if (ap === dev.active_access_point)
            return;
        this._connecting = ssid;
        this._wifiSig = null;
        this._renderWifi();
        const conn = dev.get_available_connections().find(c => ap.connection_valid(c));
        // Secured networks without a saved connection: GNOME's own network
        // agent asks for the password.
        if (conn)
            this._nm.activate_connection_async(conn, dev, null, null, null);
        else
            this._nm.add_and_activate_connection_async(null, dev, ap.get_path(), null, null);
        // give up the spinner if nothing happens
        this._connectTimer.schedule(20000, () => {
            if (this._connecting === ssid) {
                this._connecting = null;
                this._wifiSig = null;
                this._sync();
            }
        });
    }

    _btDevices() {
        const store = this._bt?.get_devices();
        const out = [];
        for (let i = 0; i < (store?.get_n_items() ?? 0); i++) {
            const d = store.get_item(i);
            if (d.paired || d.connected)
                out.push(d);
        }
        return out;
    }

    _renderBt() {
        const on = !!this._bt?.default_adapter_powered;
        const header = () => this._pageHeader('Bluetooth', on, () => this._toggleBt());
        if (!on) {
            this._renderPage('bt', 'off', header, [], _('Bluetooth off'), 'bluetooth');
            return;
        }
        this._btBusy ??= new Set();
        const devices = this._btDevices().sort((a, b) => b.connected - a.connected);
        const sig = devices.map(d => `${d.alias}:${d.connected}:${d.battery_percentage ?? ''}:${this._btBusy.has(d.get_object_path())}`).join('|');
        const connected = [], paired = [];
        for (const d of devices) {
            const busy = this._btBusy.has(d.get_object_path());
            const battery = d.connected && d.battery_percentage > 0 ? ` · ${_f('Battery %s', pct(d.battery_percentage))}` : '';
            const row = this._row({
                icon: d.icon || 'bluetooth-active-symbolic',
                name: d.alias || d.name,
                status: busy ? (d.connected ? _('Disconnecting…') : _('Connecting…'))
                    : d.connected ? `${_('Connected')}${battery}` : _('Not connected'),
                trailing: d.connected && !busy ? 'object-select-symbolic' : null,
                active: d.connected,
                busy,
                onClick: () => this._toggleDevice(d),
            });
            (d.connected ? connected : paired).push(row);
        }
        const body = [];
        if (connected.length)
            body.push(this._section(_('CONNECTED')), ...connected);
        if (paired.length)
            body.push(this._section(_('MY DEVICES')), ...paired);
        this._renderPage('bt', sig, header, body, _('No paired devices'), 'bluetooth');
    }

    _toggleDevice(device) {
        const path = device.get_object_path();
        this._btBusy ??= new Set();
        if (this._btBusy.has(path))
            return;
        this._btBusy.add(path);
        this._renderBt();
        this._bt.connect_service(path, !device.connected, null)
            .catch(e => console.warn(`[damla] Bluetooth ${device.alias}: ${e.message}`))
            .finally(() => {
                this._btBusy?.delete(path);
                this._btSig = null;
                this._sync();
            });
    }

    destroy() {
        this._tip?.destroy();
        this._tip = null;
        this._connectTimer?.clear();
        this._unsubCaffeine?.();
        this._unsubCaffeine = this._caffeine = null;
        for (const [obj, id] of this._ids ?? []) {
            try {
                obj.disconnect(id);
            } catch {}
        }
        this._ids = [];
        this._unsubPower?.();
        this._power?.destroy();
        this._nm = this._bt = this._power = this._rfkill = null;
        this._iface = this._color = this._notif = null;
        this._toggles = null;
        super.destroy();
    }
}
