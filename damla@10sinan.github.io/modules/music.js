// Music: shows what is playing in any MPRIS player (Spotify, browsers, VLC,
// Rhythmbox, ...).
//   panel pill   cover thumbnail + animated equalizer
//   hover        card under the clock, there even when nothing plays: cover, title, artist, progress (click
//                to seek), previous / play-pause / next
//   new track    short "now playing" preview
// Everything is tinted with colours taken from the cover art.
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';
import Graphene from 'gi://Graphene';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {adjustAnimationTime} from 'resource:///org/gnome/shell/misc/animationUtils.js';

import {IslandModule} from './base.js';
import {MAX_ART_BYTES, artSocketGuard, assertArtSize, assertPublicHost, checkArtUrl, readCapped} from '../lib/artFetch.js';
import {pressFeedback, swing} from '../lib/widgets.js';
import {accentFrom, clamp, hexToRgb, mix, palette, roundedRgba, tintFrom, toHex} from '../lib/color.js';
import {backdropRgba, isAppIcon, posterCoverRgba, sameCover} from '../lib/poster.js';
import {_} from '../lib/i18n.js';
import * as C from '../lib/constants.js';

const MPRIS = 'org.mpris.MediaPlayer2.';
const PATH = '/org/mpris/MediaPlayer2';
const PLAYER_IFACE = 'org.mpris.MediaPlayer2.Player';
const POSTER = 160;              // the cover on the card's left edge: as high as the card
const POSTER_PX = POSTER * 2;    // decoded at 2x
const CARD_RADIUS = 20;          // .di-music-backdrop
const BACKDROP_DARKEN = 0.35;    // the backdrop is a bit darker than the cover
const BACKDROP_MAX_LUMA = 0.35;  // ...and a light cover darker still, so white text stays readable
const POSTER_FADE_FROM = 0.55;   // the poster's right 45 % fades into the backdrop
const BACKDROP_SETTLE_MS = 150;  // rebuild the backdrop once the card stops resizing
const NO_ART_TINT = {r: 28, g: 28, b: 32};
const ART_DECODE_PX = 570;       // a 16:9 cover still has the poster's 320 px of height
const ART_CACHE = 8;
const ART_SETTLE_MS = 350;   // wait for a late cover URL after a track change
const GAP_HOLD_MS = 2000;    // some players have no track (or leave the bus) for a moment between two songs
const SKIP_HOLD_MS = 8000;   // ...after a click on a skip button a new song is sure to come: wait longer
const INIT_WAIT_MS = 300;    // the island does not wait longer than this for players that are slow to answer
const SKIP_DIR_MS = 3000;    // a Previous without a new track by then only restarted the song
const TAB_ID = '/org/chromium/';   // Chrome has one player for all its tabs: this track id names the tab, not the song
const SETTLE_MS = 200;       // it sends a new song as up to ten signals, about 50 ms apart
const SETTLE_MAX_MS = 1000;
const PAUSE_FIRST_MS = 1000; // ...and it may pause the old song first
const MAX_LENGTH_US = 7 * 24 * 3600 * 1e6;   // longer: a stream without an end, not a song
const POPUP_MS = 4000;
const EQ_FLAT = 0.22;

Gio._promisify(Gio.DBusConnection.prototype, 'call', 'call_finish');
Gio._promisify(Gio.DBusProxy, 'new_for_bus', 'new_for_bus_finish');
Gio._promisify(Gio.File.prototype, 'query_info_async', 'query_info_finish');
Gio._promisify(Gio.File.prototype, 'read_async', 'read_finish');
Gio._promisify(Gio.InputStream.prototype, 'read_bytes_async', 'read_bytes_finish');

/** Scale a square pixbuf to `px` and round its corners (alpha), as a new pixbuf. */
function roundedPixbuf(src, px, radius) {
    const sq = src.get_width() === px && src.get_height() === px
        ? src : src.scale_simple(px, px, GdkPixbuf.InterpType.BILINEAR);
    const rgba = roundedRgba(sq.get_pixels(), sq.get_n_channels(), sq.get_rowstride(), px, radius);
    return GdkPixbuf.Pixbuf.new_from_bytes(GLib.Bytes.new(rgba), GdkPixbuf.Colorspace.RGB, true, 8, px, px, px * 4);
}

/** RGBA bytes (rowstride w * 4) as a pixbuf. */
function rgbaPixbuf(bytes, w, h) {
    return GdkPixbuf.Pixbuf.new_from_bytes(GLib.Bytes.new(bytes), GdkPixbuf.Colorspace.RGB, true, 8, w, h, w * 4);
}

/** RGBA bytes (rowstride w * 4) as actor content, as GNOME Shell's ui/screenshot.js does. */
function imageContent(bytes, w, h) {
    const ctx = global.stage.context.get_backend().get_cogl_context();
    const content = St.ImageContent.new_with_preferred_size(w, h);
    content.set_bytes(ctx, GLib.Bytes.new(bytes), Cogl.PixelFormat.RGBA_8888, w, h, w * 4);
    return content;
}

function posterPixbuf(square) {
    const sq = square.scale_simple(POSTER_PX, POSTER_PX, GdkPixbuf.InterpType.BILINEAR);
    const rgba = posterCoverRgba(sq.get_pixels(), sq.get_n_channels(), sq.get_rowstride(), POSTER_PX,
        CARD_RADIUS * 2, POSTER_FADE_FROM);
    return rgbaPixbuf(rgba, POSTER_PX, POSTER_PX);
}

function formatTime(us) {
    const s = Math.max(0, Math.floor(us / 1e6));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** set_style() restyles the actor even for an identical string: skip those (colour glides call this every frame). */
function setStyleIfChanged(actor, css) {
    if (!actor || actor._diStyle === css)
        return;
    actor._diStyle = css;
    actor.set_style(css);
}

function ellipsized(styleClass) {
    const l = new St.Label({style_class: styleClass, y_align: Clutter.ActorAlign.CENTER});
    l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    return l;
}

// ---------------------------------------------------------------- widgets

/** Square cover; a new picture turns over like a card or zooms in. */
class Cover {
    constructor(size, radius) {
        this._dead = false;
        this._next = null;   // the picture on its way in
        this.actor = new St.Widget({
            style_class: 'di-music-cover',
            style: radius ? `border-radius: ${radius}px;` : null,
            layout_manager: new Clutter.BinLayout(),
            width: size,
            height: size,
            // parents stretch children by default; a cover must stay square
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            clip_to_allocation: true,
        });
        this._placeholder = new St.Icon({icon_name: 'audio-x-generic-symbolic', icon_size: Math.round(size * 0.45),
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER, opacity: 120});
        this._bottom = new St.Icon({icon_size: size, pivot_point: new Graphene.Point({x: 0.5, y: 0.5})});
        this._top = new St.Icon({icon_size: size, opacity: 0, pivot_point: new Graphene.Point({x: 0.5, y: 0.5})});
        this.actor.add_child(this._placeholder);
        this.actor.add_child(this._bottom);
        this.actor.add_child(this._top);
        this.actor.connect('destroy', () => {
            this._dead = true;
        });
    }

    /**
     * dir: -1 / 1 turns the cover over like a card, in the direction of a track skip; 0 = zoom only.
     * same: the picture already shown, from another file: swapped without an animation.
     */
    set(pixbuf, dir = 0, same = false) {
        if (this._dead)
            return;
        if (same && pixbuf && this._bottom.gicon) {
            if (this._next)
                this._next = this._top.gicon = pixbuf;
            else
                this._bottom.gicon = pixbuf;
            return;
        }
        this._settle();   // a second change during the first one goes on from the newer cover
        this._placeholder.visible = !pixbuf;
        if (!pixbuf || !this._bottom.gicon) {
            this._bottom.gicon = pixbuf;
            return;
        }
        this._next = this._top.gicon = pixbuf;
        if (dir)
            this._turn(dir);
        else
            this._zoom();
    }

    /** End a running change now: the new cover lies still, alone. */
    _settle() {
        for (const layer of [this._bottom, this._top]) {
            layer.remove_all_transitions();
            layer.set_scale(1, 1);
            layer.rotation_angle_y = 0;
        }
        if (this._next)
            this._bottom.gicon = this._next;
        this._next = null;
        this._bottom.opacity = 255;
        this._top.opacity = 0;
    }

    _turn(dir) {
        this._bottom.ease({
            rotation_angle_y: -90 * dir,
            duration: C.TURN_OUT_MS,
            mode: C.EASE_LEAVE,
            onComplete: () => {
                if (this._dead)
                    return;
                // the card is not in the middle of the screen, so a picture at 90 degrees is
                // still seen from the side: only one of the two is ever painted
                this._bottom.opacity = 0;
                this._top.opacity = 255;
                this._top.rotation_angle_y = 90 * dir;
                this._top.ease({
                    rotation_angle_y: 0,
                    duration: C.TURN_IN_MS,
                    mode: C.EASE_POP,
                    onComplete: () => this._dead || this._settle(),
                });
            },
        });
    }

    /** The new cover zooms in over the old one, which sinks back and dims. */
    _zoom() {
        this._top.set_scale(1.14, 1.14);
        // The old cover first: while the cover is not on screen ease() finishes at once,
        // and the new cover's onComplete must have the last word on _bottom.
        this._bottom.ease({
            scale_x: 0.9,
            scale_y: 0.9,
            opacity: 120,
            duration: C.COVER_FADE_MS,
            mode: C.EASE_SLIDE,
        });
        this._top.ease({
            opacity: 255,
            scale_x: 1,
            scale_y: 1,
            duration: C.COVER_FADE_MS,
            mode: C.EASE_SLIDE,
            onComplete: () => this._dead || this._settle(),
        });
    }
}

/** Animated equalizer bars: each bar bounces on its own rhythm while playing. */
class Equalizer {
    constructor(height, bars = 4, width = 3) {
        this._dead = false;
        this._playing = false;
        this.actor = new St.BoxLayout({style_class: 'di-eq', y_align: Clutter.ActorAlign.CENTER});
        this._bars = [];
        for (let i = 0; i < bars; i++) {
            const bar = new St.Widget({style_class: 'di-eq-bar', width, height, y_align: Clutter.ActorAlign.END});
            bar.set_pivot_point(0.5, 1);
            bar.set_scale(1, EQ_FLAT);
            // Clutter skips animations off screen: restart this bar when it shows again
            bar.connect('notify::mapped', () => {
                if (bar.mapped && this._playing && !this._dead && !bar.get_transition('scale-y'))
                    this._kick(bar, this._gen);
            });
            this.actor.add_child(bar);
            this._bars.push(bar);
        }
        this.actor.connect('destroy', () => {
            this._dead = true;
            this._gen = (this._gen ?? 0) + 1;
        });
    }

    /** Colour the bars with a gradient from hex a (left) to hex b (right). */
    setColors(a, b = a) {
        const ca = hexToRgb(a), cb = hexToRgb(b);
        this._bars.forEach((bar, i) => {
            const t = this._bars.length > 1 ? i / (this._bars.length - 1) : 0;
            setStyleIfChanged(bar, `background-color: ${toHex(mix(ca, cb, t))};`);
        });
    }

    setColor(hex) {
        this.setColors(hex, hex);
    }

    /**
     * While playing, every bar keeps easing to a new random height at its own
     * random speed (not tied to the real audio: reading the sound would cost
     * far more). Clutter skips animations on actors that are not on screen, so
     * the loop runs only while mapped and restarts when the bars show again.
     */
    setPlaying(on) {
        if (this._dead || on === this._playing)
            return;
        this._playing = on;
        this._gen = (this._gen ?? 0) + 1;
        if (on) {
            this._bars.forEach(bar => this._kick(bar, this._gen));
        } else {
            this._bars.forEach(bar => {
                bar.remove_all_transitions();
                if (bar.mapped)
                    bar.ease({scale_y: EQ_FLAT, duration: C.FADE_IN_MS, mode: C.EASE_FADE});
                else
                    bar.scale_y = EQ_FLAT;
            });
        }
    }

    _kick(bar, gen) {
        if (this._dead || !this._playing || gen !== this._gen)
            return;
        if (!bar.mapped)
            return;   // picked up again by the bar's notify::mapped (constructor)
        const cur = bar.scale_y;
        // mostly mid-high, sometimes a dip; never the same height twice in a row
        let target = 0.3 + Math.random() * 0.7;
        if (Math.random() < 0.18)
            target = 0.2 + Math.random() * 0.2;
        if (Math.abs(target - cur) < 0.12)
            target = cur > 0.6 ? target - 0.3 : target + 0.3;
        // Animations off (reduced motion, VMs, remote desktop): ease() finishes at once and calls
        // onComplete before it returns, so the loop would recurse until it throws. The bars
        // stand still at uneven heights instead.
        if (!adjustAnimationTime(1)) {
            bar.scale_y = Math.max(EQ_FLAT, Math.min(1, target));
            return;
        }
        bar.ease({
            scale_y: Math.max(EQ_FLAT, Math.min(1, target)),
            duration: 110 + Math.random() * 230,
            mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD,
            onComplete: () => this._kick(bar, gen),
        });
    }
}

// ---------------------------------------------------------------- module

export default class MusicModule extends IslandModule {
    static id = 'music';
    static slot = 'banner';

    async init() {
        // Not at module load: a failure here must only disable the music module.
        Gio._promisify(GdkPixbuf.Pixbuf, 'new_from_stream_at_scale_async', 'new_from_stream_finish');
        this._dead = false;
        this._players = new Map();     // bus name -> {name, proxy, ids, activeAt, now}
        this._tabSongs = new Map();    // browser tab -> the last song shown from it
        this._artCache = new Map();    // url -> Promise<{pixbuf, thumb, popup, accent, ...}|null>
        this._info = null;
        this._trackKey = null;
        this._art = null;              // current {poster, tiny, accent, tint, ...}
        this._artToken = 0;
        this._gapTimer = 0;
        this._pos = 0;
        this._popupPending = false;    // the new track's preview waits for its cover
        this._bus = Gio.DBus.session;

        this._subId = this._bus.signal_subscribe('org.freedesktop.DBus', 'org.freedesktop.DBus',
            'NameOwnerChanged', '/org/freedesktop/DBus', null, Gio.DBusSignalFlags.NONE,
            (_c, _s, _p, _i, _sig, params) => {
                const [name, , owner] = params.deepUnpack();
                if (!name.startsWith(MPRIS))
                    return;
                if (owner)
                    this._addPlayer(name).catch(() => {});
                else
                    this._removePlayer(name);
            });

        const res = await this._bus.call('org.freedesktop.DBus', '/org/freedesktop/DBus',
            'org.freedesktop.DBus', 'ListNames', null, null, Gio.DBusCallFlags.NONE, 2000, this.cancellable);
        const names = res.deepUnpack()[0].filter(n => n.startsWith(MPRIS));
        // a player that hangs answers after 25 s at best: it joins later, the island goes on
        await Promise.race([
            Promise.all(names.map(n => this._addPlayer(n, true).catch(() => {}))),
            new Promise(resolve => {
                this._initTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, INIT_WAIT_MS, () => {
                    this._initTimer = 0;
                    resolve();
                    return GLib.SOURCE_REMOVE;
                });
            }),
        ]);
        this._clearInitTimer();
    }

    // ------------------------------------------------------------ players

    /** atStart: it was there before Damla, so the song it is on is not news (no preview). */
    async _addPlayer(name, atStart = false) {
        if (this._players.has(name) || this._dead)
            return;
        this._players.set(name, null);   // reserve: NameOwnerChanged may fire twice
        let proxy;
        try {
            proxy = await Gio.DBusProxy.new_for_bus(Gio.BusType.SESSION, Gio.DBusProxyFlags.NONE,
                null, name, PATH, PLAYER_IFACE, this.cancellable);
        } catch (e) {
            // a failed attempt must not keep the name reserved: the player would never be picked up again
            if (this._players.get(name) === null)
                this._players.delete(name);
            throw e;
        }
        if (this._dead || !this._players.has(name)) {
            return;
        }
        const player = {name, proxy, ids: [], activeAt: 0, root: {}};
        try {   // who is this player? (used to find its window)
            const res = await this._bus.call(name, PATH, 'org.freedesktop.DBus.Properties', 'GetAll',
                new GLib.Variant('(s)', ['org.mpris.MediaPlayer2']), new GLib.VariantType('(a{sv})'),
                Gio.DBusCallFlags.NONE, 1000, this.cancellable);
            const props = res.get_child_value(0).recursiveUnpack();
            player.root = {identity: props.Identity, desktopEntry: props.DesktopEntry};
        } catch {
            // no root interface information: the bus name is still used
        }
        if (this._dead || !this._players.has(name))
            return;
        player.ids.push(proxy.connect('g-properties-changed', (_proxy, changed) =>
            this._onPlayerSignal(player, Object.keys(changed.deepUnpack()).join() === 'PlaybackStatus')));
        this._read(player);
        player.playing = this._status(player) === 'Playing';
        if (player.playing)
            player.activeAt = GLib.get_monotonic_time();
        player.quietTitle = atStart ? player.now.title : '';
        this._players.set(name, player);
        if (atStart)
            this._refresh();
        else
            this._onPlayerSignal(player);
    }

    _removePlayer(name) {
        const p = this._players.get(name);
        this._players.delete(name);
        if (p) {
            for (const id of p.ids)
                p.proxy.disconnect(id);
            this._clearSettle(p);
        }
        this._refresh();
    }

    _status(p) {
        return p.now.status;
    }

    /** Take over what the player says now; everything else works with this copy. */
    _read(p) {
        const prop = (name, fallback) => p.proxy.get_cached_property(name)?.unpack() ?? fallback;
        p.now = {
            ...this._metadata(p),
            status: prop('PlaybackStatus', 'Stopped'),
            canNext: prop('CanGoNext', false),
            canPrev: prop('CanGoPrevious', false),
            canSeek: prop('CanSeek', false),
        };
        p.tabs ||= p.now.trackId.startsWith(TAB_ID);
    }

    /** A browser's signals are read once they have all come: half-way the title is new and the artist still old. */
    _onPlayerSignal(p, statusOnly = false) {
        if (!p.tabs || (statusOnly && !p.settleId)) {
            this._onPlayerChanged(p);
            return;
        }
        const now = GLib.get_monotonic_time();
        if (!p.settleId)
            p.settleFrom = now;
        this._clearSettle(p);
        const left = SETTLE_MAX_MS - (now - p.settleFrom) / 1000;
        p.settleId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, clamp(left, 0, SETTLE_MS), () => {
            p.settleId = 0;
            this._onPlayerChanged(p);
            return GLib.SOURCE_REMOVE;
        });
    }

    _clearSettle(p) {
        if (p.settleId) {
            GLib.source_remove(p.settleId);
            p.settleId = 0;
        }
    }

    _onPlayerChanged(player) {
        this._read(player);
        // only starting and stopping count: two players that both play must not take turns
        const playing = this._status(player) === 'Playing';
        if (playing !== player.playing) {
            player.playing = playing;
            player.activeAt = GLib.get_monotonic_time();
        }
        this._refresh();
    }

    _metadata(p) {
        const md = p.proxy.get_cached_property('Metadata')?.recursiveUnpack() ?? {};
        const artist = md['xesam:artist'];
        const length = Number(md['mpris:length'] ?? 0);
        return {
            title: String(md['xesam:title'] ?? ''),
            artist: Array.isArray(artist) ? artist.join(', ') : String(artist ?? ''),
            album: String(md['xesam:album'] ?? ''),
            artUrl: String(md['mpris:artUrl'] ?? ''),
            length: length <= MAX_LENGTH_US ? length : 0,
            trackId: String(md['mpris:trackid'] ?? '/'),
        };
    }

    /** Playing player first, then the one that started or stopped most recently. */
    _pick() {
        let best = null;
        for (const p of this._players.values()) {
            if (!p?.now.title)
                continue;
            const playing = this._status(p) === 'Playing';
            const bestPlaying = best && this._status(best) === 'Playing';
            if (!best || (playing && !bestPlaying) ||
                (playing === bestPlaying && p.activeAt > best.activeAt))
                best = p;
        }
        return best;
    }

    /** Was the shown player playing until it lost its track or its bus name, and is `p` only a paused one? */
    _inGap(p) {
        const shown = this._player;
        return p !== shown && this._info.status === 'Playing' && this._status(p) !== 'Playing' &&
            !(this._players.get(shown.name) === shown && shown.now.title);
    }

    /** Is another tab of the shown browser in front? Read live: a click must not reach the wrong tab. */
    _otherTab() {
        const shown = this._info?.trackId, p = this._player;
        if (!p?.tabs || !shown?.startsWith(TAB_ID))
            return false;
        const id = this._metadata(p).trackId;
        return id.startsWith(TAB_ID) && id !== shown;
    }

    /**
     * Is the shown player on its way to the next song? Chrome pauses first, then sends the old
     * title as another track and without skip buttons, one signal after another.
     */
    _leaving(p) {
        const md = p.now, i = this._info;
        return p === this._player && this._status(p) !== 'Playing' &&
            md.title === i.title && md.artist === i.artist &&
            (md.trackId !== i.trackId || (i.status === 'Playing' && (!!this._gapTimer || this._skipped())));
    }

    /** Was a skip button clicked just now, and no new song came yet? */
    _skipped() {
        return GLib.get_monotonic_time() - (this._skipAt ?? 0) < SKIP_DIR_MS * 1000;
    }

    // ------------------------------------------------------------ state -> UI

    _refresh(hold = true) {
        if (this._dead)
            return;
        const p = this._pick();
        const was = !!this._info;
        // a tab that was playing gives way to another one between its songs too
        const now = GLib.get_monotonic_time();
        const otherTab = p === this._player && this._otherTab() &&
            (this._info.status === 'Playing' || now - (this._pausedAt ?? 0) < PAUSE_FIRST_MS * 1000);
        if (was && hold && (!p || this._inGap(p) || this._leaving(p) || otherTab)) {
            // maybe only the gap between two songs: keep the last one on screen for now
            this._clearArtTimer();   // its cover too
            if (otherTab)
                this._renderStatus();   // its buttons would reach the other tab
            // Long only if more than the status changed: the song may just be paused. Chrome sends
            // the pause first and the rest later, so a short wait can still become a long one.
            const ms = this._skipped() && (otherTab || !p?.now.title || p.now.trackId !== this._info.trackId)
                ? SKIP_HOLD_MS : GAP_HOLD_MS;
            if (!this._gapTimer || ms > this._gapMs) {
                this._clearGapTimer();
                this._gapMs = ms;
                this._gapTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
                    this._gapTimer = 0;
                    this._refresh(false);
                    return GLib.SOURCE_REMOVE;
                });
            }
            return;
        }
        this._clearGapTimer();
        if (!p) {
            this._info = null;
            this._trackKey = null;
            this._player = null;
            this._art = null;
            this._artUrl = null;
            this._artToken++;   // a cover still loading is not wanted any more
            this._popupPending = false;
            this._clearArtTimer();
            this._applyVisibility(was);
            this._renderText();
            this._renderStatus();
            this._renderProgress(true);
            this._applyArt(null);   // the next player must not start with this cover and colour
            return;
        }
        const md = p.now;
        const info = {...md, name: p.name};
        const key = `${p.name}|${md.trackId}|${md.title}|${md.artist}`;
        const title = this._info?.title;
        if (this._info?.status === 'Playing' && md.status !== 'Playing')
            this._pausedAt = now;
        let changed = key !== this._trackKey;
        let known = false;   // a browser tab is back with the song it had before: no news
        if (p.tabs) {
            const sameTab = md.trackId === this._info?.trackId;
            // the same tab and the same length to the microsecond: only the name was corrected...
            const renamed = changed && sameTab && !this._skipped() &&
                md.length > 0 && md.length === this._songLength;
            // ...unless the length of a new song follows later
            changed = renamed ? false : changed || (!!this._renamed && md.length !== this._songLength);
            this._renamed = renamed || (!!this._renamed && !changed);
            known = changed && !sameTab && this._tabSongs.get(md.trackId) === key;
            this._tabSongs.set(md.trackId, key);
        }
        if (changed)
            this._songLength = md.length;
        this._info = info;
        this._player = p;
        this._trackKey = key;

        if (changed && !this._skipped())
            this._skipDir = 1;
        if (title !== md.title)
            this._skipAt = 0;   // the skip is done: a pause from now on is a pause
        this._applyVisibility(was);
        this._renderText(changed && was && !known);
        this._renderStatus();
        if (!changed && this._renamed)
            this._updatePopup(info);
        if (changed) {
            this._artDir = known ? 0 : this._skipDir ?? 1;
            this._skipDir = 1;
            this._pos = 0;
            this._renderProgress(true);
            // Players often send the new title first and the new cover URL a
            // moment later (still carrying the previous track's URL, or none).
            // Wait for the metadata to settle before picking the cover; a
            // later URL change is picked up below.
            this._popupPending = !known && md.title !== p.quietTitle && info.status === 'Playing';
            p.quietTitle = '';
            this._artToken++;   // a cover still loading belongs to the song before
            this._artUrl = null;
            this._dropFileArt();
            this._clearArtTimer();
            this._artTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ART_SETTLE_MS, () => {
                this._artTimer = 0;
                const url = this._info?.artUrl ?? '';
                this._artUrl = url;
                this._loadArt(url);
                return GLib.SOURCE_REMOVE;
            });
        } else if (!this._artTimer && md.artUrl !== this._artUrl) {
            // cover arrived (or changed) after the track did
            this._artUrl = md.artUrl;
            this._loadArt(md.artUrl);
        }
        this._fetchPosition();
    }

    _applyVisibility(was) {
        const on = !!this._info;   // the card stays, only the pill's part comes and goes
        if (this._compact)
            this._compact.visible = on;
        if (on !== was) {
            // pill width changes when the compact view appears / disappears
            this.ctx?.requestRelayout?.(true);
            this.ctx?.requestExpandedRelayout?.();
        }
    }

    _eqs() {
        return [this._compactEq, this._cardEq, this._popupEq].filter(Boolean);
    }

    _renderText(slide = false) {
        const i = this._info ?? {title: _('No music playing'), artist: '', album: ''};
        // On a track change (card visible) the lines slide out and the new
        // ones slide in, one after another, in the skip direction.
        const animate = slide && this.ctx?.isExpanded?.() && this._title?.mapped;
        const dir = this._skipDir ?? 1;
        const lines = [[this._title, i.title], [this._artist, i.artist], [this._album, i.album]];
        lines.forEach(([label, text], n) => {
            // Compare with the text the label is heading for, not the one it
            // still shows: A -> B -> A quickly must not leave a finished
            // slide-out of B behind (label shows A, but B slides in).
            if (!label || (label._diTarget ?? label.text) === text)
                return;
            label._diTarget = text;
            label.remove_all_transitions();
            if (!animate) {
                label.text = text;
                label.set({translation_x: 0, opacity: 255});
                return;
            }
            label.ease({
                translation_x: -18 * dir,
                opacity: 0,
                delay: n * 45,
                duration: C.TEXT_OUT_MS,
                mode: C.EASE_LEAVE,
                onComplete: () => {
                    if (this._dead || label._diTarget !== text)
                        return;
                    label.text = text;
                    label.translation_x = 22 * dir;
                    label.ease({
                        translation_x: 0,
                        opacity: 255,
                        duration: C.TEXT_IN_MS,
                        mode: C.EASE_SLIDE,
                    });
                },
            });
        });
    }

    _renderStatus() {
        const i = this._info ?? {};
        const playing = i.status === 'Playing';
        const off = this._otherTab();
        this._eqs().forEach(e => e.setPlaying(playing));
        if (this._playIcon) {
            this._playIcon.icon_name = playing ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
            const enable = (b, on) => {
                if (b.reactive !== on) {
                    b.reactive = on;
                    if (on)
                        b.sync_hover();
                    else
                        b.hover = false;   // St leaves the hover circle on a button that is switched off
                }
                b.opacity = on ? 255 : 90;
            };
            enable(this._playButton, !!this._info && !off);
            for (const [b, can] of [[this._prev, i.canPrev], [this._next, i.canNext]]) {
                enable(b, !!can && !off);
                b.can_focus = b.reactive;
            }
        }
        if (this._track)
            this._track.reactive = !!i.canSeek && i.length > 0 && !off;
        if (!playing || off)
            this._fill?.remove_all_transitions();
        this._updateBorder();
    }

    // ------------------------------------------------------------ cover art + colours

    // The URL is chosen by the player (or a web page through the browser), so:
    // only regular local files and https to public hosts, never more than
    // MAX_ART_BYTES, no redirects (a redirect could point at the local network).
    // The picture's pixel count is checked before it is decoded (assertArtSize).
    async _fetchBytes(url) {
        const target = checkArtUrl(url);
        if (!target)
            throw new Error('unsupported art url');
        if (target.kind === 'file') {
            const file = Gio.File.new_for_uri(url);
            const info = await file.query_info_async('standard::type,standard::size',
                Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_LOW, this.cancellable);
            if (info.get_file_type() !== Gio.FileType.REGULAR || info.get_size() > MAX_ART_BYTES)
                throw new Error('art file not usable');
            const stream = await file.read_async(GLib.PRIORITY_LOW, this.cancellable);
            try {
                return await readCapped(stream, MAX_ART_BYTES, this.cancellable);
            } finally {
                stream.close(null);
            }
        }
        // the name must not resolve to this machine / the local network either
        await assertPublicHost(GLib.Uri.parse(url, GLib.UriFlags.NONE).get_host(), this.cancellable);
        const Soup = (await import('gi://Soup?version=3.0')).default;
        Gio._promisify(Soup.Session.prototype, 'send_async', 'send_finish');
        this._soup ??= new Soup.Session({timeout: 8});
        const msg = Soup.Message.new('GET', url);
        if (!msg)
            throw new Error('bad url');
        msg.set_flags(Soup.MessageFlags.NO_REDIRECT);
        // ... and neither may the address Soup really connects to (DNS rebinding)
        const abort = new Gio.Cancellable();
        const outer = this.cancellable?.connect('cancelled', () => abort.cancel());
        msg.connect('network-event', artSocketGuard(() => abort.cancel()));
        let stream;
        try {
            stream = await this._soup.send_async(msg, GLib.PRIORITY_DEFAULT, abort);
        } finally {
            if (outer)
                this.cancellable.disconnect(outer);
        }
        try {
            if (msg.status_code !== 200)
                throw new Error(`HTTP ${msg.status_code}`);
            if (msg.response_headers.get_content_length() > MAX_ART_BYTES)
                throw new Error('art too large');
            return await readCapped(stream, MAX_ART_BYTES, this.cancellable);
        } finally {
            stream.close(null);
        }
    }

    /** -> {poster, thumb, popup, tiny, accent, tint, ...} | null. Cached per URL. */
    _artFor(url) {
        if (!url)
            return Promise.resolve(null);
        let p = this._artCache.get(url);
        if (!p) {
            p = (async () => {
                const bytes = await this._fetchBytes(url);
                assertArtSize(bytes);   // before decoding: few bytes can hold very many pixels
                const stream = Gio.MemoryInputStream.new_from_bytes(GLib.Bytes.new(bytes));
                const full = await GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(
                    stream, ART_DECODE_PX, ART_DECODE_PX, true, this.cancellable);
                const w = full.get_width(), h = full.get_height();
                const side = Math.min(w, h);
                const square = full.new_subpixbuf((w - side) >> 1, (h - side) >> 1, side, side);
                const tiny = square.scale_simple(16, 16, GdkPixbuf.InterpType.BILINEAR);
                if (isAppIcon({pixels: tiny.get_pixels(), ch: tiny.get_n_channels(), stride: tiny.get_rowstride()}))
                    return null;
                const pal = palette(tiny.get_pixels(), tiny.get_n_channels(), tiny.get_rowstride(), 16, 16);
                return {
                    // one picture per use (2x scale): the card's poster (160 px, left corners
                    // rounded like the card, fading out to the right), panel pill 18 px / r 6,
                    // popup 40 px / r 11
                    poster: posterPixbuf(square),
                    tiny: {pixels: tiny.get_pixels(), ch: tiny.get_n_channels(), stride: tiny.get_rowstride()},
                    thumb: roundedPixbuf(square, 36, 12),
                    popup: roundedPixbuf(square, 80, 22),
                    accent: toHex(accentFrom(pal.primary)),
                    accent2: toHex(accentFrom(pal.secondary)),
                    tint: tintFrom(pal.primary),
                    tint2: tintFrom(pal.secondary),
                };
            })().catch(e => {
                if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    console.debug(`[damla] cover art failed (${url.slice(0, 60)}): ${e.message}`);
                this._artCache.delete(url);   // retry next time
                return null;
            });
            this._artCache.set(url, p);
            if (this._artCache.size > ART_CACHE)
                this._artCache.delete(this._artCache.keys().next().value);
        }
        return p;
    }

    _clearGapTimer() {
        if (this._gapTimer) {
            GLib.source_remove(this._gapTimer);
            this._gapTimer = 0;
        }
    }

    _clearInitTimer() {
        if (this._initTimer) {
            GLib.source_remove(this._initTimer);
            this._initTimer = 0;
        }
    }

    _clearArtTimer() {
        if (this._artTimer) {
            GLib.source_remove(this._artTimer);
            this._artTimer = 0;
        }
    }

    /** Players (browsers, VLC) may reuse the same local file for every cover. */
    _dropFileArt() {
        for (const url of [...this._artCache.keys()]) {
            if (url.startsWith('file://'))
                this._artCache.delete(url);
        }
    }

    async _loadArt(url) {
        const token = ++this._artToken;
        const art = await this._artFor(url);
        if (this._dead || token !== this._artToken)
            return;   // a newer track arrived meanwhile
        // Browsers send the old cover with the new title, then the new one in two files.
        const same = sameCover(this._art?.tiny, art?.tiny);
        this._art = art;
        this._applyArt(art, same);
        const popup = this._popupPending;
        this._popupPending = false;
        if (popup && this.ctx?.config?.musicPopup && !this.ctx.isExpanded?.())
            this._showPopup();
    }

    _applyArt(art, same = false) {
        const accent = art?.accent ?? this.accent;
        this._posterCover?.set(art?.poster ?? null, this._artDir ?? 0, same);
        if (art?.poster)
            this._poster?.remove_style_class_name('empty');
        else
            this._poster?.add_style_class_name('empty');
        if (!same)
            this._artDir = 0;
        this._compactCover?.set(art?.thumb ?? null, 0, same);
        this._popupCover?.set(art?.popup ?? null, 0, same);
        this._buildBackdrop(!same);
        this._accentNow = accent;
        const target = {
            a: hexToRgb(accent),
            a2: hexToRgb(art?.accent2 ?? accent),
        };
        this._glideColors(target);
        this._updateBorder();
    }

    /** The equalizers glide to the new palette. */
    _glideColors(target) {
        this._colorTl?.stop();
        this._colorTl = null;
        const from = this._colorsNow;
        if (!from || !this._card?.mapped) {
            this._paintColors(target);
            return;
        }
        const tl = new Clutter.Timeline({actor: this._card, duration: C.COLOUR_MS});
        tl.set_progress_mode(C.EASE_COLOUR_TIMELINE);
        const lerp = t => Object.fromEntries(Object.keys(target).map(k => [k, mix(from[k], target[k], t)]));
        tl.connect('new-frame', () => {
            if (!this._dead)
                this._paintColors(lerp(tl.get_progress()));
        });
        tl.connect('completed', () => {
            if (this._colorTl === tl)
                this._colorTl = null;
            if (!this._dead)
                this._paintColors(target);
        });
        this._colorTl = tl;
        tl.start();
    }

    _paintColors(c) {
        this._colorsNow = c;
        this._eqs().forEach(e => e.setColors(toHex(c.a), toHex(c.a2)));
    }

    /**
     * Playing: the island takes the album colours — body gradient (primary ->
     * secondary, dark enough for white text) and a brighter outline. Paused
     * or nothing playing: back to the theme colours.
     */
    _updateBorder() {
        const playing = this._info?.status === 'Playing';
        const c = playing && this._accentNow ? hexToRgb(this._accentNow) : null;
        this.ctx?.setAccentBorder?.(c ? `rgba(${c.r}, ${c.g}, ${c.b}, 0.6)` : null);
        const art = this._art;
        this.ctx?.setBodyTint?.(playing && art?.tint ? {a: art.tint, b: art.tint2 ?? art.tint} : null);
    }

    /**
     * The card's background: the cover, blurred and darkened, built for the card's
     * exact size (rounded corners included) once per track and size. While the island
     * springs open the card resizes every frame: the content stretches meanwhile and
     * is rebuilt once the size has settled.
     */
    _buildBackdrop(artChanged = false) {
        const card = this._card;
        if (!card || this._dead)
            return;
        // measuring a card that is not on screen asks St for styles it does not have
        // yet: build when it is shown (notify::mapped) instead
        if (!card.mapped) {
            this._backSize = '';
            return;
        }
        const w = Math.round(card.width), h = Math.round(card.height);
        if (!w || !h)
            return;
        const size = `${w}x${h}`;
        if (!artChanged && size === this._backSize)
            return;
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const pw = w * scale, ph = h * scale;
        const art = this._art;
        const t = art?.tiny;
        const tint = art?.tint ?? NO_ART_TINT;
        const bytes = t
            ? backdropRgba(t.pixels, t.ch, t.stride, 16, pw, ph, CARD_RADIUS * scale, BACKDROP_DARKEN, BACKDROP_MAX_LUMA)
            : backdropRgba(new Uint8Array([tint.r, tint.g, tint.b]), 3, 3, 1, pw, ph, CARD_RADIUS * scale, 0);
        const content = imageContent(bytes, pw, ph);
        this._backSize = size;
        this._backNew.remove_all_transitions();
        if (this._backNew.opacity > 0)   // cut short: go on from the newer cover, not from the one before it
            this._backOld.content = this._backNew.content;
        if (!artChanged) {
            this._backOld.content = content;
            this._backNew.opacity = 0;
            return;
        }
        // a new track: cross-fade
        this._backNew.content = content;
        this._backNew.opacity = 0;
        this._backNew.ease({
            opacity: 255,
            duration: C.COLOUR_MS,
            mode: C.EASE_FADE,
            onComplete: () => {
                if (this._dead || !this._backOld)
                    return;
                this._backOld.content = content;
                this._backNew.opacity = 0;
            },
        });
    }

    _backdropResized() {
        if (!this._card?.mapped)
            return;
        if (this._backTimer)
            GLib.source_remove(this._backTimer);
        this._backTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, BACKDROP_SETTLE_MS, () => {
            this._backTimer = 0;
            this._buildBackdrop();
            return GLib.SOURCE_REMOVE;
        });
    }

    // ------------------------------------------------------------ position / progress

    async _fetchPosition() {
        const p = this._player;
        if (!p || !this._fill || this._otherTab())
            return;
        try {
            const res = await this._bus.call(p.name, PATH, 'org.freedesktop.DBus.Properties', 'Get',
                new GLib.Variant('(ss)', [PLAYER_IFACE, 'Position']), new GLib.VariantType('(v)'),
                Gio.DBusCallFlags.NONE, 1000, this.cancellable);
            if (this._dead || p !== this._player || this._otherTab())
                return;
            this._pos = Number(res.get_child_value(0).get_variant().get_int64());
            this._renderProgress();
        } catch {
            // player went away or does not report a position
        }
    }

    _renderProgress(reset = false) {
        if (!this._fill)
            return;
        const i = this._info;
        const len = i?.length ?? 0;
        const hasProgress = len > 0;
        this._progressBox.visible = hasProgress || !i;   // nothing plays: an empty bar
        if (!hasProgress) {
            this._fill.remove_all_transitions();
            this._fill.set_scale(0, 1);
            this._elapsed.text = this._remaining.text = '';
            return;
        }
        const frac = clamp(this._pos / len, 0, 1);
        if (!Number.isFinite(frac))
            return;
        this._fill.remove_all_transitions();
        this._fill.set_scale(reset ? 0 : frac, 1);
        const t = formatTime(this._pos);
        const r = `-${formatTime(len - this._pos)}`;
        if (this._elapsed.text !== t)
            this._elapsed.text = t;
        if (this._remaining.text !== r)
            this._remaining.text = r;
        if (i.status === 'Playing' && !reset) {
            // glide to where the song will be at the next refresh
            const ms = this.ctx?.config?.pollExpanded ?? 1000;
            this._fill.ease({
                scale_x: clamp((this._pos + ms * 1000) / len, 0, 1),
                duration: ms,
                mode: Clutter.AnimationMode.LINEAR,
            });
        }
    }

    _seekFromPointer() {
        const i = this._info;
        if (!i?.canSeek || !(i.length > 0) || !this._track || this._otherTab())
            return;
        const [px, py] = global.get_pointer();
        const [ok, x] = this._track.transform_stage_point(px, py);
        if (!ok || this._track.width <= 0)
            return;
        const pos = Math.round(clamp(x / this._track.width, 0, 1) * i.length);
        if (GLib.Variant.is_object_path(i.trackId))
            this._call('SetPosition', new GLib.Variant('(ox)', [i.trackId, pos]));
        else
            this._seekBy(pos).catch(() => {});   // not a track id SetPosition can take
        this._pos = pos;
        this._renderProgress();
    }

    /** Seek takes a distance: ask where the song is now, then jump from there. */
    async _seekBy(pos) {
        const key = this._trackKey;
        await this._fetchPosition();
        if (this._dead || key !== this._trackKey)
            return;
        this._call('Seek', new GLib.Variant('(x)', [pos - Math.round(this._pos)]));
        this._pos = pos;
        this._renderProgress();
    }

    // ------------------------------------------------------------ controls

    /** The next track change moves this way (-1 / 1). */
    _skip(dir) {
        this._skipDir = dir;
        this._skipAt = GLib.get_monotonic_time();
    }

    _call(method, params = null) {
        const p = this._player;
        if (!p)
            return;
        this._bus.call(p.name, PATH, PLAYER_IFACE, method, params, null, Gio.DBusCallFlags.NONE, -1, null)
            .catch(e => console.debug(`[damla] ${method}: ${e.message}`));
    }

    // ------------------------------------------------------------ views

    buildCompact() {
        const box = new St.BoxLayout({style_class: 'di-music-compact', y_align: Clutter.ActorAlign.CENTER,
            visible: !!this._info});
        this._compactCover = new Cover(18, 6);
        this._compactEq = new Equalizer(12, 4, 2);
        box.add_child(this._compactCover.actor);
        box.add_child(this._compactEq.actor);
        this._compact = box;
        box.connect('destroy', () => {
            this._compact = this._compactCover = this._compactEq = null;
        });
        this._applyArt(this._art);
        this._renderStatus();
        return box;
    }

    buildExpanded() {
        // card = [backdrop: old, new (cross-fade)][row: poster | text and controls]
        const card = new St.Widget({style_class: 'di-music', layout_manager: new Clutter.BinLayout(),
            x_expand: true});
        const layer = opacity => new St.Widget({style_class: 'di-music-backdrop', x_expand: true, y_expand: true,
            opacity, content_gravity: Clutter.ContentGravity.RESIZE_FILL});
        this._backOld = layer(255);
        this._backNew = layer(0);
        card.add_child(this._backOld);
        card.add_child(this._backNew);
        this._backSize = '';
        card.connect('notify::size', () => this._backdropResized());
        card.connect('notify::mapped', () => {
            if (!card.mapped)
                return;
            if (this._backNew.opacity > 0 && !this._backNew.get_transition('opacity')) {
                // a track change's cross-fade was cut short when the card closed
                this._backOld.content = this._backNew.content;
                this._backNew.opacity = 0;
            }
            if (!this._backSize)
                this._buildBackdrop();
        });

        const row = new St.BoxLayout({style_class: 'di-music-row', x_expand: true});
        // the cover on the card's left edge, fading into the backdrop (baked into the picture)
        this._posterCover = new Cover(POSTER, 0);
        this._poster = this._posterCover.actor;
        this._poster.add_style_class_name('di-music-poster');
        this._poster.y_align = Clutter.ActorAlign.START;
        this._posterPlaceholder = this._posterCover._placeholder;
        row.add_child(this._poster);

        const col = new St.BoxLayout({style_class: 'di-music-col', orientation: Clutter.Orientation.VERTICAL,
            x_expand: true, y_align: Clutter.ActorAlign.CENTER});

        const titleRow = new St.BoxLayout({style_class: 'di-music-titlerow'});
        this._title = ellipsized('di-music-title');
        this._title.x_expand = true;
        this._cardEq = new Equalizer(16, 5, 3);
        titleRow.add_child(this._title);
        titleRow.add_child(this._cardEq.actor);
        this._artist = ellipsized('di-music-artist');
        this._album = ellipsized('di-music-album');
        col.add_child(titleRow);
        col.add_child(this._artist);
        col.add_child(this._album);

        // progress: click to seek
        this._progressBox = new St.BoxLayout({style_class: 'di-music-progress', orientation: Clutter.Orientation.VERTICAL});
        this._track = new St.Button({style_class: 'di-music-seek', can_focus: false, x_expand: true});
        const bar = new St.Widget({style_class: 'di-music-track', x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this._fill = new St.Widget({style_class: 'di-music-fill'});
        this._fill.set_pivot_point(0, 0.5);
        this._fill.set_scale(0, 1);
        bar.add_child(this._fill);
        bar.connect('notify::width', () => this._fill?.set_width(bar.width));
        bar.connect('notify::height', () => this._fill?.set_height(bar.height));
        this._track.set_child(bar);
        this._track.connect('clicked', () => this._seekFromPointer());
        const times = new St.BoxLayout({style_class: 'di-music-times'});
        this._elapsed = new St.Label({style_class: 'di-music-time'});
        this._remaining = new St.Label({style_class: 'di-music-time', x_expand: true, x_align: Clutter.ActorAlign.END});
        times.add_child(this._elapsed);
        times.add_child(this._remaining);
        this._progressBox.add_child(this._track);
        this._progressBox.add_child(times);
        col.add_child(this._progressBox);

        // transport
        const controls = new St.BoxLayout({style_class: 'di-music-controls', x_align: Clutter.ActorAlign.CENTER});
        const button = (iconName, style, onClick, size = 16) => {
            const icon = new St.Icon({icon_name: iconName, icon_size: size});
            const b = new St.Button({style_class: style, child: icon, can_focus: false});
            b.connect('clicked', () => this._otherTab() || onClick());
            pressFeedback(b);
            controls.add_child(b);
            return [b, icon];
        };
        [this._prev] = button('media-skip-backward-symbolic', 'di-music-btn', () => {
            this._skip(-1);
            swing(this._prev.child, -1);
            this._call('Previous');
        });
        [this._playButton, this._playIcon] = button('media-playback-start-symbolic', 'di-music-btn di-music-play',
            () => {
                this._skipAt = 0;   // a wanted pause is not the gap after a skip
                // ...unless nobody is there to answer: then the wait has to end by itself
                if (this._player?.now.title && this._players.get(this._player.name) === this._player)
                    this._clearGapTimer();
                this._call('PlayPause');
            }, 20);
        [this._next] = button('media-skip-forward-symbolic', 'di-music-btn', () => {
            this._skip(1);
            swing(this._next.child, 1);
            this._call('Next');
        });
        col.add_child(controls);

        row.add_child(col);
        card.add_child(row);
        this._card = card;
        card.connect('destroy', () => {
            if (this._backTimer)
                GLib.source_remove(this._backTimer);
            this._backTimer = 0;
            this._card = this._backOld = this._backNew = this._posterCover = this._poster = this._cardEq = null;
            this._posterPlaceholder = null;
            this._backSize = '';
            this._title = this._artist = this._album = this._fill = this._track = null;
            this._progressBox = this._elapsed = this._remaining = null;
            this._prev = this._next = this._playButton = this._playIcon = null;
        });

        this._renderText();
        this._renderStatus();
        this._applyArt(this._art);
        this._renderProgress(true);
        const holder = new St.Widget({layout_manager: new Clutter.BinLayout(), x_expand: true});
        holder.add_child(card);
        return holder;
    }

    // ------------------------------------------------------------ "now playing" popup

    _showPopup() {
        const i = this._info;
        if (!i || !this.ctx?.showActivity)
            return;
        this.ctx.showActivity('music', {
            priority: 0,
            duration: POPUP_MS,
            build: () => this._buildPopup(),
            update: d => this._updatePopup(d),
            onEnd: () => {
                this._popupCover = this._popupEq = this._popupTitle = this._popupArtist = null;
            },
        }, {title: i.title, artist: i.artist});
    }

    _buildPopup() {
        const box = new St.BoxLayout({style_class: 'di-music-popup', y_align: Clutter.ActorAlign.CENTER});
        this._popupCover = new Cover(40, 11);
        const col = new St.BoxLayout({style_class: 'di-music-popup-text', orientation: Clutter.Orientation.VERTICAL,
            x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this._popupTitle = ellipsized('di-music-title');
        this._popupArtist = ellipsized('di-music-artist');
        col.add_child(this._popupTitle);
        col.add_child(this._popupArtist);
        this._popupEq = new Equalizer(16, 5, 3);
        box.add_child(this._popupCover.actor);
        box.add_child(col);
        box.add_child(this._popupEq.actor);
        this._popupCover.set(this._art?.popup ?? null);
        this._popupEq.setColors(this._art?.accent ?? this.accent, this._art?.accent2 ?? this._art?.accent ?? this.accent);
        this._popupEq.setPlaying(this._info?.status === 'Playing');
        return box;
    }

    _updatePopup({title, artist}) {
        if (this._popupTitle)
            this._popupTitle.text = title;
        if (this._popupArtist)
            this._popupArtist.text = artist || '—';
    }

    // ------------------------------------------------------------ island hooks

    onShown() {
        this._fetchPosition();
    }

    async tick() {
        if (!this._info || !this.ctx?.isExpanded?.())
            return;   // position is only needed while the card is open
        await this._fetchPosition();
    }

    destroy() {
        this._dead = true;
        this._clearGapTimer();
        this._clearArtTimer();
        this._clearInitTimer();
        this._colorTl?.stop();
        this._colorTl = null;
        this.ctx?.setAccentBorder?.(null);
        this.ctx?.setBodyTint?.(null);
        if (this._subId) {
            this._bus.signal_unsubscribe(this._subId);
            this._subId = 0;
        }
        for (const p of this._players?.values() ?? []) {
            if (!p)
                continue;
            for (const id of p.ids)
                p.proxy.disconnect(id);
            this._clearSettle(p);
        }
        this._players?.clear();
        this._artCache?.clear();
        this._soup?.abort();
        this._soup = null;
        this._player = this._info = this._art = null;
        this._card = this._compact = null;
        super.destroy();
    }
}
