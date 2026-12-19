// Claude Code usage tile for the centre island: tokens used in the current
// 5-hour session and when it resets. Estimated from the local session logs
// (nothing is sent anywhere, no credentials are read). With a limit set in the
// settings it shows how much is left.
import Cairo from 'gi://cairo';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {IslandModule} from './base.js';
import {_, _f, pct, weekdayName} from '../lib/i18n.js';
import {WINDOW_MS, addEntry, calibratedLimit, formatTokens, glance, paceOf, parseLine, splitDuration,
    windowStats} from '../lib/claudeUsage.js';
import {untilReset} from '../lib/claudeQuota.js';
import {IDLE_MAX_MS, countAgents, listAgents, parseActivity, pruneAgents, updateAgent}
    from '../lib/claudeAgents.js';
import * as C from '../lib/constants.js';

Gio._promisify(Gio.File.prototype, 'enumerate_children_async', 'enumerate_children_finish');
Gio._promisify(Gio.FileEnumerator.prototype, 'next_files_async', 'next_files_finish');
Gio._promisify(Gio.File.prototype, 'read_async', 'read_finish');
Gio._promisify(Gio.InputStream.prototype, 'read_bytes_async', 'read_bytes_finish');
Gio._promisify(Gio.InputStream.prototype, 'close_async', 'close_finish');

const RESCAN_S = 15;
const QUOTA_EVERY_S = 180;      // Anthropic quota refresh while the island is open
const QUOTA_ON_OPEN_S = 60;     // ... and on opening, if older than this
// Claude's warm terracotta orange (colour only; no logo is drawn)
const ORANGE = {r: 217, g: 119, b: 87};
const QBAR_W = 96;
const RED = {r: 255, g: 99, b: 84};
const MAX_DEPTH = 4;
const CHUNK = 1 << 20;
const AGENTS_HOVER_MS = 220;   // pointer must rest this long on the card before the agents panel opens

/** Epoch ms -> local "HH:MM". */
const hhmm = t => {
    const d = new Date(t);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export default class ClaudeUsageModule extends IslandModule {
    static id = 'claude';

    async init() {
        this._root = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_home_dir(), '.claude', 'projects']));
        if (!this._root.query_exists(null)) {
            this.available = false;
            return;
        }
        this._entries = new Map();     // message id -> counters
        this._files = new Map();       // path -> bytes already read (up to the last full line)
        this._agents = new Map();      // session id -> what it is doing (lib/claudeAgents.js)
        this._lastScan = 0;
        this._scanning = false;
    }

    buildExpanded() {
        // card = [ring + numbers] row, and below it the open-agents panel that
        // grows in while the pointer is over the card
        const card = new St.BoxLayout({style_class: 'di-claude', orientation: Clutter.Orientation.VERTICAL,
            x_expand: true, reactive: true, track_hover: true});
        const row = new St.BoxLayout({style_class: 'di-claude-row', x_expand: true});
        card.add_child(row);

        // ring: how much of the session is left (or of the limit, when one is set)
        this._ringFrac = 0;
        this._ringColor = ORANGE;
        this._ring = new St.DrawingArea({style_class: 'di-claude-ring', width: 54, height: 54,
            y_align: Clutter.ActorAlign.CENTER});
        this._ring.connect('repaint', () => this._paintRing());
        this._ringText = new St.Label({style_class: 'di-claude-ring-text', text: '—',
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
        const ringBox = new St.Widget({layout_manager: new Clutter.BinLayout(), y_align: Clutter.ActorAlign.CENTER});
        ringBox.add_child(this._ring);
        ringBox.add_child(this._ringText);
        row.add_child(ringBox);

        const col = new St.BoxLayout({style_class: 'di-claude-col', orientation: Clutter.Orientation.VERTICAL,
            x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        const top = new St.BoxLayout();
        top.add_child(new St.Label({style_class: 'di-claude-title', text: 'CLAUDE', x_expand: true}));
        // how many agents are open (hover the card for the list); hidden when the panel is off or none
        if (this.ctx?.config?.claudeAgentsPanel) {
            this._agentBadge = new St.Label({style_class: 'di-claude-agents-badge', visible: false,
                y_align: Clutter.ActorAlign.CENTER});
            top.add_child(this._agentBadge);
        }
        this._today = new St.Label({style_class: 'di-claude-today', text: ''});
        top.add_child(this._today);
        const mid = new St.BoxLayout({style_class: 'di-claude-mid'});
        this._value = new St.Label({style_class: 'di-claude-value', text: '—', y_align: Clutter.ActorAlign.END});
        this._unit = new St.Label({style_class: 'di-claude-unit', text: '', y_align: Clutter.ActorAlign.END});
        mid.add_child(this._value);
        mid.add_child(this._unit);

        // 5-hour timeline: elapsed part of the session, reset time at the end
        this._track = new St.Widget({style_class: 'di-claude-track', x_expand: true, height: 4,
            y_align: Clutter.ActorAlign.CENTER});
        this._fill = new St.Widget({style_class: 'di-claude-fill', height: 4, scale_x: 0});
        this._fill.set_pivot_point(0, 0.5);
        this._track.add_child(this._fill);
        this._track.connect('notify::width', () => this._fill?.set_width(this._track.width));
        const foot = new St.BoxLayout({style_class: 'di-claude-foot'});
        this._sub = new St.Label({style_class: 'di-claude-sub', text: '', x_expand: true});
        this._sub.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        foot.add_child(this._sub);

        // real quota (Anthropic /usage): one row per window
        this._table = new St.BoxLayout({style_class: 'di-claude-table', orientation: Clutter.Orientation.VERTICAL,
            visible: false});
        this._localParts = [mid, this._track, foot];
        col.add_child(top);
        col.add_child(mid);
        col.add_child(this._track);
        col.add_child(foot);
        col.add_child(this._table);
        row.add_child(col);

        if (this.ctx?.config?.claudeAgentsPanel) {
            // details that grow in ABOVE the numbers while hovering the card (the calendar and
            // the notification list shrink to make room, so the island keeps its height):
            // will the limit last, a bar, and how many agents are open
            // clipped: while it grows in, its content must not spill over the numbers
            this._agentsBox = new St.BoxLayout({style_class: 'di-agents', orientation: Clutter.Orientation.VERTICAL,
                x_expand: true, visible: false, opacity: 0, clip_to_allocation: true});
            // one answer at a glance, centred in the room the island frees: does the limit last
            // until the reset (big line + one short line), a bar (used / where the pace leads),
            // then the open agents as counts
            this._glanceBox = new St.BoxLayout({style_class: 'di-claude-glance',
                orientation: Clutter.Orientation.VERTICAL, x_expand: true, y_expand: true,
                y_align: Clutter.ActorAlign.CENTER});
            // no width of their own: the card's width comes from the numbers below
            const line = cls => {
                const l = new St.Label({style_class: cls, x_expand: true});
                l.set({min_width: 0, natural_width: 0});
                l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
                this._glanceBox.add_child(l);
                return l;
            };
            this._verdict = line('di-claude-verdict');
            this._verdictSub = line('di-claude-verdict-sub');
            this._gBar = new St.Widget({style_class: 'di-claude-glance-bar', x_expand: true, height: 8});
            const part = cls => {
                const w = new St.Widget({style_class: cls, height: 8, scale_x: 0});
                w.set_pivot_point(0, 0.5);
                this._gBar.add_child(w);
                return w;
            };
            this._gReach = part('di-claude-glance-reach');
            this._gUsed = part('di-claude-glance-used');
            this._gBar.connect('notify::width', () => {
                this._gReach?.set_width(this._gBar.width);
                this._gUsed?.set_width(this._gBar.width);
            });
            this._glanceBox.add_child(this._gBar);
            // what the two shades of the bar mean: used now / where the pace leads by the reset
            this._gLegend = new St.BoxLayout({style_class: 'di-claude-legend', x_expand: true});
            const key = cls => {
                const item = new St.BoxLayout({style_class: 'di-claude-legend-item'});
                const dot = new St.Widget({style_class: `di-claude-legend-dot ${cls}`, width: 8, height: 8,
                    y_align: Clutter.ActorAlign.CENTER});
                const text = new St.Label({style_class: 'di-claude-legend-text', y_align: Clutter.ActorAlign.CENTER});
                item.add_child(dot);
                item.add_child(text);
                this._gLegend.add_child(item);
                return {dot, text};
            };
            this._gKeyUsed = key('di-claude-glance-used');
            this._gKeyReach = key('di-claude-glance-reach');
            this._glanceBox.add_child(this._gLegend);
            this._agentsLine = line('di-claude-agents-line');
            this._agentsBox.add_child(this._glanceBox);
            card.insert_child_at_index(this._agentsBox, 0);
            card.connect('notify::hover', () => this._setAgentsOpen(card.hover));
        }

        card.connect('destroy', () => {
            if (this._condensed) {
                this._condensed = false;
                this.ctx?.condenseMain?.(false);
            }
            this._warmTl?.stop();
            this._warmTl = null;
            this._warmth = 0;
            this._agentsBox = this._agentBadge = this._agentsLine = null;
            this._glanceBox = this._verdict = this._verdictSub = null;
            this._gBar = this._gReach = this._gUsed = null;
            this._gLegend = this._gKeyUsed = this._gKeyReach = null;
            this._agentsOpen = false;
            this._ringTl?.stop();
            this._ringTl = null;
            this._ring = this._ringText = this._value = this._unit = this._today = null;
            this._track = this._fill = this._sub = null;
            this._table = this._localParts = null;
            this._tableKey = null;
        });
        this._card = card;
        this._shown = null;
        this._render();
        return card;
    }

    // ------------------------------------------------------------ open agents (hover panel)

    /** Pointer over the card: open the panel after a short pause (so just passing by does not move the layout), close at once on leave. */
    _setAgentsOpen(over) {
        if (!this._agentsBox)
            return;
        if (over) {
            // `if`, not `??=`: the id is reset to 0 after it fires, and 0 is not nullish, so
            // `??=` never armed the timer again and the panel opened only the first time
            if (!this._agentsTimer) {
                this._agentsTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, AGENTS_HOVER_MS, () => {
                    this._agentsTimer = 0;
                    if (this._agentsBox && this._card?.hover)
                        this._showAgents();
                    return GLib.SOURCE_REMOVE;
                });
            }
            return;
        }
        if (this._agentsTimer) {
            GLib.source_remove(this._agentsTimer);
            this._agentsTimer = 0;
        }
        this._hideAgents();
    }

    /**
     * Open: the calendar and the notification list above shrink to one line each while the
     * panel grows into the room they free, above the numbers (lib/island.js condenseMain
     * eases both heights together), so the card grows upwards and the island keeps its
     * height. Without them (other layout) the panel grows downwards.
     */
    _showAgents() {
        const box = this._agentsBox;
        if (!box || this._agentsOpen)
            return;
        this._agentsOpen = true;
        const freed = this.ctx?.condenseMain?.(true, box) ?? 0;
        this._condensed = freed > 0;
        if (!this._condensed) {
            box.remove_transition('height');
            box.height = -1;
            box.show();
        }
        this._card.add_style_class_name('di-claude-open');
        this._warm(1);
        this._render();   // the panel is only kept up to date while it is open
        box.remove_transition('opacity');
        // the content comes in once the calendar has faded out
        box.ease({opacity: 255, duration: C.FADE_IN_MS, delay: this._condensed ? C.FADE_OUT_MS : 0,
            mode: C.EASE_FADE});
        this.ctx?.requestExpandedRelayout?.();
    }

    /** Close: the panel fades and shrinks while the calendar grows back (the island hides it when done). */
    _hideAgents() {
        const box = this._agentsBox;
        if (!box || !this._agentsOpen)
            return;
        this._agentsOpen = false;
        this._card?.remove_style_class_name('di-claude-open');
        this._warm(0);
        box.remove_transition('opacity');
        if (this._condensed) {
            this._condensed = false;
            box.ease({opacity: 0, duration: C.FADE_OUT_MS, mode: C.EASE_FADE});
            this.ctx?.condenseMain?.(false);
            return;
        }
        box.ease({opacity: 0, duration: C.FADE_OUT_MS, mode: C.EASE_FADE, onComplete: () => {
            if (this._agentsBox !== box || this._agentsOpen)
                return;
            box.hide();
            this.ctx?.requestExpandedRelayout?.();
        }});
    }

    /** The card's orange deepens while it is open (St cannot ease a gradient: the style is set per frame). */
    _warm(to) {
        this._warmTl?.stop();
        this._warmTl = null;
        const from = this._warmth ?? 0;
        if (from === to)
            return;
        if (!this._card?.mapped) {
            this._warmth = to;
            this._paintWarm();
            return;
        }
        const tl = new Clutter.Timeline({actor: this._card, duration: C.SLIDE_IN_MS});
        tl.set_progress_mode(C.EASE_FADE);
        tl.connect('new-frame', () => {
            this._warmth = from + (to - from) * tl.get_progress();
            this._paintWarm();
        });
        tl.connect('completed', () => {
            this._warmth = to;
            this._paintWarm();
        });
        this._warmTl = tl;
        tl.start();
    }

    _paintWarm() {
        if (!this._card)
            return;
        const w = this._warmth ?? 0;
        if (w <= 0) {
            this._card.set_style(null);
            return;
        }
        // closed values from .di-claude in stylesheet.css -> open values
        const a = (closed, open) => (closed + (open - closed) * w).toFixed(3);
        this._card.set_style(`background-gradient-start: rgba(217, 119, 87, ${a(0.26, 0.46)}); ` +
            `background-gradient-end: rgba(217, 119, 87, ${a(0.06, 0.20)}); ` +
            `border-color: rgba(217, 119, 87, ${a(0.38, 0.62)});`);
    }

    /** The island closed: it already put the calendar back; drop the panel at once. */
    onHidden() {
        if (this._agentsTimer) {
            GLib.source_remove(this._agentsTimer);
            this._agentsTimer = 0;
        }
        this._agentsOpen = false;
        this._condensed = false;
        this._card?.remove_style_class_name('di-claude-open');
        this._warmTl?.stop();
        this._warmTl = null;
        this._warmth = 0;
        this._paintWarm();
        const box = this._agentsBox;
        if (box) {
            box.remove_all_transitions();
            box.opacity = 0;
            box.height = -1;
            box.hide();
        }
    }

    /** Badge with the number of agents; while the panel is open, one line: how many work, how many wait. */
    _renderAgents() {
        if (!this._agentsBox || !this._agentBadge)
            return;
        const all = listAgents(this._agents, Date.now(), Infinity);
        this._agentBadge.visible = all.length > 0;
        this._agentBadge.text = all.length === 1 ? _('1 agent') : _f('%s agents', all.length);
        const {working, idle} = countAgents(all);
        const parts = [];
        if (working)
            parts.push(`●  ${_f('%s working', working)}`);
        if (idle)
            parts.push(`○  ${_f('%s waiting', idle)}`);
        const text = parts.length ? parts.join('      ') : _('No Claude session in the last 30 min');
        if (this._agentsLine.text !== text)
            this._agentsLine.text = text;
    }

    _paintRing() {
        const cr = this._ring.get_context();
        try {
            const [w] = this._ring.get_surface_size();
            const c = w / 2, r = w / 2 - 4;
            const TAU = Math.PI * 2;
            cr.setLineWidth(5);
            cr.setLineCap(Cairo.LineCap.ROUND);
            cr.setSourceRGBA(1, 1, 1, 0.10);
            cr.arc(c, c, r, 0, TAU);
            cr.stroke();
            const f = Math.max(0, Math.min(1, this._ringFrac));
            if (f > 0.004) {
                const {r: cr_, g, b} = this._ringColor;
                cr.setSourceRGBA(cr_ / 255, g / 255, b / 255, 1);
                cr.arc(c, c, r, -Math.PI / 2, -Math.PI / 2 + TAU * f);
                cr.stroke();
            }
        } finally {
            cr.$dispose();
        }
    }

    /** Glide the ring to a new fraction/colour (no jumpy redraws). */
    _setRing(frac, color) {
        // Already gliding to this very value (every tick asks again, and a poll
        // faster than the 600 ms glide would restart the easing each time).
        const goal = this._ringGoal;
        if (this._ringTl && goal && goal.frac === frac && goal.color.r === color.r &&
            goal.color.g === color.g && goal.color.b === color.b)
            return;
        this._ringGoal = {frac, color};
        const from = this._ringFrac, fromC = this._ringColor;
        this._ringTl?.stop();
        if (Math.abs(from - frac) < 0.002 && fromC.r === color.r && fromC.g === color.g && fromC.b === color.b)
            return;
        if (!this._ring?.mapped) {
            this._ringFrac = frac;
            this._ringColor = color;
            this._ring?.queue_repaint();
            return;
        }
        const tl = new Clutter.Timeline({actor: this._ring, duration: C.GLIDE_MS});
        tl.set_progress_mode(C.EASE_SLIDE);
        tl.connect('new-frame', () => {
            const p = tl.get_progress();
            this._ringFrac = from + (frac - from) * p;
            this._ringColor = {
                r: Math.round(fromC.r + (color.r - fromC.r) * p),
                g: Math.round(fromC.g + (color.g - fromC.g) * p),
                b: Math.round(fromC.b + (color.b - fromC.b) * p),
            };
            this._ring?.queue_repaint();
        });
        tl.connect('completed', () => {
            this._ringFrac = frac;
            this._ringColor = color;
            this._ring?.queue_repaint();
        });
        this._ringTl = tl;
        tl.start();
    }

    onShown() {
        this._lastScan = 0;   // refresh as soon as the island opens
        const now = GLib.get_monotonic_time() / 1e6;
        if (now - (this._quotaAt ?? 0) >= QUOTA_ON_OPEN_S)
            this._quotaAt = 0;
    }

    async tick() {
        const now = GLib.get_monotonic_time() / 1e6;
        if (!this._scanning && now - this._lastScan >= RESCAN_S) {
            this._scanning = true;
            try {
                await this._scan();
                this._lastScan = GLib.get_monotonic_time() / 1e6;
            } catch (e) {
                if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    console.debug(`[damla] claude usage scan failed: ${e.message}`);
            } finally {
                this._scanning = false;
            }
        }
        if (this.ctx?.config?.claudeRealUsage && this.ctx?.services?.quota && !this._fetching &&
            now - (this._quotaAt ?? 0) >= QUOTA_EVERY_S)
            await this._fetchQuota();
        this._render();
    }

    /** Real quota from Anthropic, through the shared service (lib/claudeRealQuota.js). */
    async _fetchQuota() {
        this._fetching = true;
        const nowS = GLib.get_monotonic_time() / 1e6;
        try {
            const quota = this.ctx?.services?.quota;
            const rows = await quota?.refresh();
            // no answer = the service switched the feature off (the islands are rebuilt without it)
            if (rows?.length)
                this._quota = {rows, at: quota.when};
        } finally {
            this._quotaAt = nowS;
            this._fetching = false;
        }
    }

    /** Oldest message that can still matter: today, or the last 6 h (a window started before midnight). */
    _since() {
        const nowMs = Date.now();
        const d = new Date(nowMs);
        const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
        return {midnight, since: Math.min(midnight, nowMs - WINDOW_MS - 3600000)};
    }

    async _scan() {
        const {since} = this._since();
        const sinceSec = Math.floor(since / 1000);
        const seen = new Set();
        await this._walk(this._root, 0, sinceSec, seen);
        for (const p of [...this._files.keys()]) {
            if (!seen.has(p))
                this._files.delete(p);   // rotated away / too old now
        }
        for (const [id, e] of this._entries) {
            if (e.t < since)
                this._entries.delete(id);
        }
        pruneAgents(this._agents, Date.now());
    }

    async _walk(dir, depth, sinceSec, seen) {
        if (this._dead())
            return;
        let en;
        try {
            en = await dir.enumerate_children_async('standard::name,standard::type,standard::size,time::modified',
                Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_LOW, this.cancellable);
        } catch (e) {
            if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                throw e;
            return;
        }
        for (;;) {
            const infos = await en.next_files_async(64, GLib.PRIORITY_LOW, this.cancellable);
            if (!infos.length)
                break;
            for (const info of infos) {
                const child = dir.get_child(info.get_name());
                if (info.get_file_type() === Gio.FileType.DIRECTORY) {
                    if (depth < MAX_DEPTH)
                        await this._walk(child, depth + 1, sinceSec, seen);
                } else if (info.get_name().endsWith('.jsonl') &&
                           info.get_attribute_uint64('time::modified') >= sinceSec) {
                    const path = child.get_path();
                    seen.add(path);
                    const fresh = info.get_attribute_uint64('time::modified') * 1000 >= Date.now() - IDLE_MAX_MS;
                    await this._readNew(child, path, Number(info.get_size()), fresh);
                }
            }
        }
        en.close_async?.(GLib.PRIORITY_LOW, null).catch(() => {});
    }

    _dead() {
        return !this.ctx || this.cancellable?.is_cancelled();
    }

    /** Parse only what was appended since the last scan. */
    async _readNew(file, path, size, fresh = false) {
        let offset = this._files.get(path) ?? 0;
        if (size < offset)
            offset = 0;   // file was rewritten
        if (size === offset)
            return;
        const stream = await file.read_async(GLib.PRIORITY_LOW, this.cancellable);
        try {
            if (offset)
                stream.seek(offset, GLib.SeekType.SET, null);
            const dec = new TextDecoder();
            const agents = fresh && this.ctx?.config?.claudeAgentsPanel ? this._agents : null;
            let carry = new Uint8Array(0), consumed = offset;
            for (;;) {
                const bytes = await stream.read_bytes_async(CHUNK, GLib.PRIORITY_LOW, this.cancellable);
                if (!bytes.get_size())
                    break;
                // work on bytes: only whole lines (up to the last "\n") are decoded,
                // so a multi-byte character cut at a chunk border is never split
                const chunk = bytes.toArray();
                const buf = new Uint8Array(carry.length + chunk.length);
                buf.set(carry);
                buf.set(chunk, carry.length);
                const end = buf.lastIndexOf(10);
                if (end < 0) {
                    carry = buf;
                    continue;
                }
                for (const line of dec.decode(buf.subarray(0, end)).split('\n')) {
                    const e = parseLine(line);
                    if (e)
                        addEntry(this._entries, e);
                    // open agents: only files touched recently, and only when the panel is on
                    if (agents) {
                        const act = parseActivity(line);
                        if (act)
                            updateAgent(agents, act);
                    }
                }
                consumed += end + 1;
                carry = buf.slice(end + 1);
            }
            // the unfinished last line is read again next time
            this._files.set(path, consumed);
        } finally {
            stream.close_async(GLib.PRIORITY_LOW, null).catch(() => {});
        }
    }

    /**
     * Open panel, at a glance: will the limit last until the reset (✓ / ⚠ and one short line),
     * a bar with the part used and where the recent pace leads. The limit is the one set in
     * claude-token-limit, else the one the real quota implies.
     */
    _renderGlance(w, now) {
        if (!this._glanceBox)
            return;
        const set = (label, text) => {
            label.visible = !!text;
            if (label.text !== text)
                label.text = text;
        };
        const warnClass = (actor, on) => {
            if (on !== actor.has_style_class_name('di-claude-warn'))
                on ? actor.add_style_class_name('di-claude-warn') : actor.remove_style_class_name('di-claude-warn');
        };
        this._gBar.visible = this._gLegend.visible = w.active;
        if (!w.active) {
            set(this._verdict, _('No active session'));
            set(this._verdictSub, '');
            warnClass(this._verdict, false);
            return;
        }
        const pace = paceOf(this._entries.values(), now, w.start);
        let limit = this.ctx?.config?.claudeLimit ?? 0;
        if (!(limit > 0) && this.ctx?.config?.claudeRealUsage) {
            const session = this._quota?.rows.find(r => r.kind === 'session');
            limit = session ? calibratedLimit(w.used, session.percent) : 0;
        }
        const g = glance({used: w.used, limit, pace, now, end: w.end});
        const warn = g.kind === 'over' || g.kind === 'short';
        if (g.kind === 'over') {
            set(this._verdict, `⚠  ${_('The limit is used up')}`);
            set(this._verdictSub, _f('resets at %s', hhmm(w.end)));
        } else if (g.kind === 'short') {
            set(this._verdict, `⚠  ${_f('Runs out around %s', hhmm(g.runsOutAt))}`);
            set(this._verdictSub, _f('at this pace; resets at %s', hhmm(w.end)));
        } else if (g.kind === 'ok') {
            set(this._verdict, `✓  ${_('Enough')}`);
            set(this._verdictSub, _f('about %s of the limit by the reset', pct(Math.round(g.share * 100))));
        } else {
            set(this._verdict, _('Limit unknown'));
            set(this._verdictSub, _f('about %s tokens by the reset', formatTokens(Math.round(g.atReset))));
        }
        warnClass(this._verdict, warn);
        warnClass(this._gReach, warn);
        warnClass(this._gKeyReach.dot, warn);
        // the legend: percent of the limit when it is known, else tokens
        const known = limit > 0;
        set(this._gKeyUsed.text, _f('used %s', known ? pct(Math.round(w.used / limit * 100)) : formatTokens(w.used)));
        set(this._gKeyReach.text, _f('estimate %s', known ? pct(Math.round(g.share * 100)) : formatTokens(Math.round(g.atReset))));
        const glide = (actor, f) => actor.ease({scale_x: f, duration: C.GLIDE_MS, mode: C.EASE_SLIDE});
        glide(this._gUsed, g.usedFrac);
        glide(this._gReach, Math.max(g.usedFrac, g.reachFrac));
    }

    _render() {
        if (!this._value)
            return;
        this._renderAgents();
        const real = this.ctx?.config?.claudeRealUsage && this._quota?.rows.length;
        const panelOpen = !!this._agentsBox?.visible;
        const {midnight} = this._since();
        const nowMs = Date.now();
        // the real quota needs no local estimate, except for the outlook lines of the open panel
        const w = !real || panelOpen ? windowStats([...this._entries.values()], nowMs, midnight) : null;
        if (panelOpen)
            this._renderGlance(w, nowMs);
        this._table.visible = !!real;
        for (const a of this._localParts)
            a.visible = !real;
        if (real) {
            this._renderQuota();
            return;
        }
        if (this.ctx?.config?.claudeRealUsage && this._quotaErr)
            this._today.text = this._quotaErr;
        const limit = this.ctx?.config?.claudeLimit ?? 0;
        const set = (label, text) => {
            if (label && label.text !== text)
                label.text = text;
        };
        const accent = ORANGE;
        if (!(this.ctx?.config?.claudeRealUsage && this._quotaErr))
            set(this._today, w.today ? _f('Today %s', formatTokens(w.today)) : '');

        if (!w.active) {
            this._setRing(0, accent);
            set(this._ringText, '—');
            set(this._value, _('No active session'));
            set(this._unit, '');
            set(this._sub, _('A new session starts with your next message'));
            this._fill?.set_scale(0, 1);
            return;
        }

        const left = w.end - nowMs;
        const {h, m} = splitDuration(left);
        const clock = hhmm(w.end);
        const timeLeft = h ? _f('%s h %s min', h, m) : _f('%s min', m);
        set(this._sub, _f('Resets %s · %s left', clock, timeLeft));
        const elapsed = Math.min(1, (nowMs - w.start) / WINDOW_MS);
        if (this._shown !== elapsed.toFixed(3)) {
            this._shown = elapsed.toFixed(3);
            this._fill?.ease({scale_x: elapsed, duration: C.GLIDE_MS, mode: C.EASE_SLIDE});
        }

        if (limit > 0) {
            const used = w.used / limit;
            const color = used > 0.9 ? RED : accent;
            this._setRing(Math.max(0, 1 - used), color);
            set(this._ringText, `${Math.max(0, Math.round((1 - used) * 100))}%`);
            set(this._value, formatTokens(w.used));
            set(this._unit, `/ ${formatTokens(limit)} ${_('tokens')}`);
        } else {
            this._setRing(Math.max(0, 1 - elapsed), accent);
            set(this._ringText, `${h}:${String(m).padStart(2, '0')}`);
            set(this._value, formatTokens(w.used));
            set(this._unit, _('tokens used'));
        }
    }

    _rowLabel(r) {
        if (r.kind === 'session')
            return _('5-hour');
        if (r.kind === 'weekly')
            return _('Weekly (all)');
        return _f('Weekly · %s', r.model ?? '?');
    }

    _resetText(r, now) {
        const u = untilReset(r.resetsAt, now);
        if (!u)
            return '';
        const n = u.unit === 'min' ? String(u.value) : u.value.toFixed(1).replace('.', _('.'));
        const span = u.unit === 'd' ? _f('%s d', n) : u.unit === 'h' ? _f('%s h', n) : _f('%s min', n);
        const at = new Date(r.resetsAt);
        const clock = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
        return `${span} (${weekdayName(at.getDay(), true)} ${clock})`;
    }

    _renderQuota() {
        const {rows, at} = this._quota;
        const now = Date.now();
        const key = rows.map(r => `${r.kind}:${r.model}`).join('|');
        if (key !== this._tableKey) {
            this._tableKey = key;
            this._table.destroy_all_children();
            this._cells = rows.map(() => {
                const row = new St.BoxLayout({style_class: 'di-claude-qrow'});
                const name = new St.Label({style_class: 'di-claude-qname', y_align: Clutter.ActorAlign.CENTER});
                const track = new St.Widget({style_class: 'di-claude-qtrack', width: QBAR_W, height: 6,
                    y_align: Clutter.ActorAlign.CENTER});
                const fill = new St.Widget({style_class: 'di-claude-qfill', width: QBAR_W, height: 6, scale_x: 0});
                fill.set_pivot_point(0, 0.5);
                track.add_child(fill);
                const pct = new St.Label({style_class: 'di-claude-qpct', y_align: Clutter.ActorAlign.CENTER});
                const reset = new St.Label({style_class: 'di-claude-qreset', y_align: Clutter.ActorAlign.CENTER,
                    x_expand: true});
                for (const a of [name, track, pct, reset])
                    row.add_child(a);
                this._table.add_child(row);
                return {name, fill, pct, reset};
            });
            this.ctx?.requestExpandedRelayout?.();
        }
        rows.forEach((r, i) => {
            const c = this._cells[i];
            c.name.text = this._rowLabel(r);
            c.pct.text = `${Math.round(r.percent)}%`;
            c.reset.text = this._resetText(r, now);
            const f = r.percent / 100;
            if (Math.abs(c.fill.scale_x - f) > 0.002)
                c.fill.ease({scale_x: f, duration: C.GLIDE_MS, mode: C.EASE_SLIDE});
            c.fill.set_style(r.percent >= 90 ? 'background-color: #ff6354;' : null);
        });
        // ring: the 5-hour window, as in the table
        const s = rows.find(r => r.kind === 'session') ?? rows[0];
        this._setRing(s.percent / 100, s.percent >= 90 ? RED : ORANGE);
        this._ringText.text = `${Math.round(s.percent)}%`;
        const mins = Math.floor((now - at) / 60000);
        this._today.text = mins < 1 ? _('Anthropic /usage · now') : _f('Anthropic /usage · %s min ago', mins);
    }

    destroy() {
        if (this._agentsTimer) {
            GLib.source_remove(this._agentsTimer);
            this._agentsTimer = 0;
        }
        this._agents?.clear();
        this._entries?.clear();
        this._files?.clear();
        this._ringTl?.stop();
        this._ringTl = null;
        this._value = null;
        super.destroy();
    }
}
