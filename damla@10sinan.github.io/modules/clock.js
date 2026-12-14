// Clock: replaces the hidden top-panel clock.
// Compact: time (+ a dot when there are unread notifications).
// Header (expanded): big time · date at the very top of the island; on the
// bento grid (design C11) a tall tile instead: time, weekday, date.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GnomeDesktop from 'gi://GnomeDesktop';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {IslandModule} from './base.js';
import {monthName, shortDate, weekdayName} from '../lib/i18n.js';
import * as C from '../lib/constants.js';

export default class ClockModule extends IslandModule {
    static id = 'clock';

    async init() {
        this._dead = false;
        this._dots = [];
        this._timeLabels = [];

        if (this.ctx.config.showSeconds) {
            // WallClock follows the system "show seconds" setting only; when
            // the island wants seconds, tick ourselves once per second.
            this._iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
            this._secondsId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
                this._sync();
                return GLib.SOURCE_CONTINUE;
            });
        } else {
            // Same source the shell clock uses: follows the 12h/24h setting
            // and ticks exactly on the minute.
            this._wall = new GnomeDesktop.WallClock({time_only: true});
            this._wallId = this._wall.connect('notify::clock', () => this._sync());
        }

        this._indicator = this.ctx.panelSlot?.notificationIndicator ?? null;
        if (this._indicator)
            this._indicatorId = this._indicator.connect('notify::visible', () => this._sync());
    }

    _timeText() {
        if (this._wall)
            return this._wall.clock.trim();   // 12h format pads hours with a space
        const now = GLib.DateTime.new_now_local();
        return this._iface?.get_string('clock-format') === '12h'
            ? now.format('%l∶%M∶%S %p').trim()
            : now.format('%H∶%M∶%S');
    }

    _makeTime(styleClass) {
        const label = new St.Label({style_class: styleClass, y_align: Clutter.ActorAlign.CENTER});
        label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        this._timeLabels.push(label);
        return label;
    }

    _makeDot() {
        // The dot always takes its space and only fades, so the pill width
        // never changes when a notification arrives.
        const dot = new St.Widget({style_class: 'di-dot', opacity: 0, y_align: Clutter.ActorAlign.CENTER});
        dot.set_style(`background-color: ${this.accent};`);
        this._dots.push(dot);
        return dot;
    }

    _watchDestroy(actor) {
        actor.connect('destroy', () => {
            this._dead = true;
        });
    }

    buildCompact() {
        const box = new St.BoxLayout({style_class: 'di-clock-box', y_align: Clutter.ActorAlign.CENTER});
        box.add_child(this._makeTime('di-clock'));
        box.add_child(this._makeDot());
        this._watchDestroy(box);
        this._sync();
        return box;
    }

    buildHeader() {
        const box = new St.BoxLayout({
            style_class: 'di-header',
            x_align: Clutter.ActorAlign.CENTER,
        });
        box.add_child(this._makeTime('di-clock-big'));
        this._date = new St.Label({style_class: 'di-date', y_align: Clutter.ActorAlign.CENTER});
        box.add_child(this._date);
        box.add_child(this._makeDot());
        this._watchDestroy(box);
        this._sync();
        return box;
    }

    /** Bento tile (centre island, design C11): the clock column. */
    buildTiles() {
        const tile = new St.BoxLayout({style_class: 'di-clock-tile', orientation: Clutter.Orientation.VERTICAL});
        const time = this._makeTime('di-clock-tile-time');
        this._weekday = new St.Label({style_class: 'di-clock-tile-day'});
        this._longDate = new St.Label({style_class: 'di-clock-tile-date'});
        for (const l of [time, this._weekday, this._longDate]) {
            l.x_align = Clutter.ActorAlign.CENTER;
            tile.add_child(l);
        }
        tile.add_child(this._makeDot());
        this._dots.at(-1).set({x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.START});
        this._watchDestroy(tile);
        this._sync();
        return {clock: tile};
    }

    _sync() {
        if (this._dead)
            return;
        // identical text still queues a relayout of the pill: assign only changes
        const time = this._timeText();
        for (const l of this._timeLabels) {
            if (l.text !== time)
                l.text = time;
        }
        const now = GLib.DateTime.new_now_local();
        if (this._date) {
            const date = shortDate(now);
            if (this._date.text !== date)
                this._date.text = date;
        }
        if (this._weekday) {
            const day = weekdayName(now.get_day_of_week() % 7);
            const date = `${now.get_day_of_month()} ${monthName(now.get_month() - 1)} ${now.get_year()}`;
            if (this._weekday.text !== day)
                this._weekday.text = day;
            if (this._longDate.text !== date)
                this._longDate.text = date;
        }
        const target = this._indicator?.visible ? 255 : 0;
        for (const d of this._dots) {
            if (d.opacity !== target)
                d.ease({opacity: target, duration: C.FADE_IN_MS, mode: C.EASE_FADE});
        }
    }

    async tick() {
        // Event-driven; refresh date / dot just in case.
        this._sync();
    }

    destroy() {
        this._dead = true;
        if (this._wall) {
            this._wall.disconnect(this._wallId);
            this._wall = null;
        }
        if (this._secondsId) {
            GLib.Source.remove(this._secondsId);
            this._secondsId = 0;
        }
        this._iface = null;
        if (this._indicator && this._indicatorId)
            this._indicator.disconnect(this._indicatorId);
        this._indicator = null;
        this._timeLabels = [];
        this._dots = [];
        this._date = this._weekday = this._longDate = null;
        super.destroy();
    }
}
