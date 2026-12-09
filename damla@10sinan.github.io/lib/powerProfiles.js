// Power profiles (power-profiles-daemon): saver / balanced / performance.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

Gio._promisify(Gio.DBusProxy, 'new_for_bus', 'new_for_bus_finish');

const BUS = 'org.freedesktop.UPower.PowerProfiles';
const PATH = '/org/freedesktop/UPower/PowerProfiles';

/** Every profile, in the order the quick toggle cycles through them. */
export const PROFILE_ORDER = ['power-saver', 'balanced', 'performance'];

/** The profile after `current` among `available`, wrapping around; null when none. */
export function nextProfile(available, current) {
    const order = PROFILE_ORDER.filter(p => available.includes(p));
    if (!order.length)
        return null;
    return order[(order.indexOf(current) + 1) % order.length];
}

/** Thin wrapper around the power-profiles-daemon D-Bus service. Each user makes its own. */
export class PowerProfiles {
    constructor() {
        this._proxy = null;
        this._sigId = 0;
        this._subs = new Set();
        this._dead = false;
    }

    /** @returns {Promise<boolean>} false when the service is not running */
    async init(cancellable = null) {
        try {
            const proxy = await Gio.DBusProxy.new_for_bus(Gio.BusType.SYSTEM, Gio.DBusProxyFlags.NONE,
                null, BUS, PATH, BUS, cancellable);
            if (this._dead || !proxy.g_name_owner)
                return false;
            this._proxy = proxy;
            this._sigId = proxy.connect('g-properties-changed', () => this._subs.forEach(fn => fn()));
            return true;
        } catch (e) {
            if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                throw e;
            return false;
        }
    }

    get active() {
        return this._proxy?.get_cached_property('ActiveProfile')?.unpack() ?? '';
    }

    get available() {
        return (this._proxy?.get_cached_property('Profiles')?.deepUnpack() ?? [])
            .map(p => p.Profile?.unpack?.() ?? p.Profile).filter(Boolean);
    }

    set(profile) {
        if (!this._proxy || !this.available.includes(profile))
            return;
        this._proxy.call('org.freedesktop.DBus.Properties.Set',
            new GLib.Variant('(ssv)', [BUS, 'ActiveProfile', new GLib.Variant('s', profile)]),
            Gio.DBusCallFlags.NONE, -1, null, null);
    }

    cycle() {
        const next = nextProfile(this.available, this.active);
        if (next)
            this.set(next);
    }

    /** @returns {() => void} unsubscribe */
    subscribe(fn) {
        this._subs.add(fn);
        return () => this._subs.delete(fn);
    }

    destroy() {
        this._dead = true;
        if (this._proxy && this._sigId)
            this._proxy.disconnect(this._sigId);
        this._proxy = null;
        this._sigId = 0;
        this._subs.clear();
    }
}
