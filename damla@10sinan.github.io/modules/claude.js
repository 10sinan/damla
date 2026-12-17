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
import {WINDOW_MS, addEntry, calibratedLimit, formatTokens, outlook, paceOf, parseLine, sessionSeries, splitDuration,
    windowStats} from '../lib/claudeUsage.js';
import {untilReset} from '../lib/claudeQuota.js';
import {CHIP_ROW_PX, IDLE_MAX_MS, chipRows, listAgents, parseActivity, pruneAgents, rowBudget, shortActivity, updateAgent}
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
const CHART_MIN = 56, CHART_DEFAULT = 72;   // session chart height (px): least / when no room was freed above
const PANEL_FIXED = 64;   // panel parts other than the chart and the chips: axis, summary, paddings (px)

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
            // the session chart, a one-line summary, then the open agents as chips
            // clipped: while it grows in, its content must not spill over the numbers
            this._agentsBox = new St.BoxLayout({style_class: 'di-agents', orientation: Clutter.Orientation.VERTICAL,
                x_expand: true, visible: false, opacity: 0, clip_to_allocation: true});
            this._outlookBox = new St.BoxLayout({style_class: 'di-claude-outlook',
                orientation: Clutter.Orientation.VERTICAL, x_expand: true, y_expand: true});
            // no width of their own: the card's width comes from the numbers below (a long
            // line must not widen the island)
            // the chart takes whatever height the panel has left (y_expand)
            this._chart = new St.DrawingArea({style_class: 'di-claude-chart', x_expand: true, y_expand: true,
                min_height: CHART_MIN});
            this._chart.set({min_width: 0, natural_width: 0});
            this._chart.connect('repaint', () => this._paintChart());
            const axis = new St.BoxLayout({style_class: 'di-claude-chart-axis', x_expand: true});
            const axisLabel = (align, expand) => {
                const l = new St.Label({x_expand: expand, x_align: align});
                axis.add_child(l);
                return l;
            };
            this._axisStart = axisLabel(Clutter.ActorAlign.START, true);
            this._axisNow = axisLabel(Clutter.ActorAlign.CENTER, true);
            this._axisEnd = axisLabel(Clutter.ActorAlign.END, true);
            const summary = new St.BoxLayout({style_class: 'di-claude-summary', x_expand: true});
            // the pace part gives way (no width of its own); the short outlook on the right keeps its width
            this._outPace = new St.Label({style_class: 'di-claude-summary-text', x_expand: true,
                y_align: Clutter.ActorAlign.CENTER});
            this._outPace.set({min_width: 0, natural_width: 0});
            this._outPace.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            this._outEnd = new St.Label({style_class: 'di-claude-summary-end', y_align: Clutter.ActorAlign.CENTER});
            summary.add_child(this._outPace);
            summary.add_child(this._outEnd);
            this._outlookBox.add_child(this._chart);
            this._outlookBox.add_child(axis);
            this._outlookBox.add_child(summary);
            this._agentsList = new St.BoxLayout({style_class: 'di-agents-list',
                orientation: Clutter.Orientation.VERTICAL, x_expand: true});
            this._agentsBox.add_child(this._outlookBox);
            this._agentsBox.add_child(this._agentsList);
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
            this._agentsBox = this._agentBadge = this._agentsList = null;
            this._outlookBox = this._outPace = this._outEnd = null;
            this._chart = this._axisStart = this._axisNow = this._axisEnd = null;
            this._chartData = null;
            this._agentsKey = null;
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
        this._fitPanel(freed);
        if (!this._condensed) {
            box.remove_transition('height');
            box.height = -1;
            box.show();
        }
        this._card.add_style_class_name('di-claude-open');
        this._warm(1);
        this._renderAgents(true);
        this._render();   // the chart and summary are only kept up to date while the panel is open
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

    /**
     * Chip rows and chart height for `freed` px (0: no room was freed, chart at its default).
     * The island gives the panel exactly the freed height; the chips get their rows first
     * and the chart fills the rest.
     */
    _fitPanel(freed) {
        if (!(freed > 0)) {
            this._chipRowsMax = 2;
            this._chart.height = CHART_DEFAULT;
            return;
        }
        this._chart.height = -1;
        this._chipRowsMax = Math.min(2, rowBudget(freed - PANEL_FIXED - CHART_MIN, CHIP_ROW_PX, 2));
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

    _agoText(a) {
        const min = Math.floor(a.agoMs / 60000);
        if (a.state === 'working')
            return _('working');
        return min < 1 ? _('idle') : _f('%s ago', _f('%s min', min));
    }

    /** What the agent is doing right now, in a few words (lib/claudeAgents.js shortActivity). */
    _activityText(a) {
        const act = shortActivity(a.tool, a.target);
        if (act)
            return act;
        if (a.sub)
            return _('Sub-agent running');
        return a.state === 'working' ? _('Thinking…') : '';
    }

    /** Badge with the number of agents; the chips are rebuilt only while the panel is open and something changed. */
    _renderAgents(force = false) {
        if (!this._agentsBox || !this._agentBadge)
            return;
        const all = listAgents(this._agents, Date.now());
        this._agentBadge.visible = all.length > 0;
        this._agentBadge.text = all.length === 1 ? _('1 agent') : _f('%s agents', all.length);
        if (!force && !this._agentsBox.visible)
            return;
        const {rows, hidden} = chipRows(all, this._chipRowsMax ?? 2);
        const key = hidden + '\u0003' + rows.flat().map(a => [a.session, a.state, a.project, this._chipText(a)]
            .join('\u0001')).join('\u0002');
        if (key === this._agentsKey)
            return;
        this._agentsKey = key;
        const box = this._agentsList;
        box.destroy_all_children();
        if (!all.length) {
            box.add_child(new St.Label({style_class: 'di-agent-empty',
                text: _('No Claude session in the last 30 min')}));
        }
        rows.forEach((list, i) => {
            const row = new St.BoxLayout({style_class: 'di-agent-chips'});
            for (const a of list)
                row.add_child(this._agentChip(a));
            if (hidden > 0 && i === rows.length - 1)
                row.add_child(new St.Label({style_class: 'di-agent-chip di-agent-more', text: _f('+%s', hidden)}));
            box.add_child(row);
        });
        this.ctx?.requestExpandedRelayout?.();
    }

    /** Working: what it does; waiting: since when. */
    _chipText(a) {
        return a.state === 'working' ? this._activityText(a) || _('working') : this._agoText(a);
    }

    /**
     * One chip per agent: dot, project, what it does (or since when it waits). The chip is
     * capped in CSS (max-width) and its text is cut: a long command must not widen the island.
     */
    _agentChip(a) {
        const chip = new St.BoxLayout({style_class: `di-agent-chip di-agent-chip-${a.state}`});
        chip.add_child(new St.Widget({style_class: `di-agent-dot di-agent-dot-${a.state}`, width: 7, height: 7,
            y_align: Clutter.ActorAlign.CENTER}));
        const label = (cls, text) => {
            const l = new St.Label({style_class: cls, text, y_align: Clutter.ActorAlign.CENTER});
            l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            l.clutter_text.set_single_line_mode(true);
            chip.add_child(l);
            return l;
        };
        label('di-agent-name', a.project);
        label('di-agent-act', this._chipText(a));
        return chip;
    }

    /**
     * Session chart: cumulative tokens since the session start in 10-minute steps, a dashed
     * line to the reset where the recent pace leads, and the limit when it is known. Red
     * when the pace runs out of the limit before the reset.
     */
    _paintChart() {
        const cr = this._chart.get_context();
        try {
            const d = this._chartData;
            const [W, H] = this._chart.get_surface_size();
            if (!d || W < 10 || H < 10)
                return;
            const top = 4, bottom = H - 2;
            const span = Math.max(1, d.end - d.start);
            const o = ORANGE, warn = d.runsOutAt !== null;
            // a far-off limit would flatten the curve: it is drawn (and scaled for) only when
            // the session gets near it
            const reach = Math.max(1, d.atReset, d.used);
            const showLimit = d.limit > 0 && (warn || d.limit <= reach * 2.5);
            const max = Math.max(reach, showLimit ? d.limit : 0) * 1.08;
            const x = t => Math.max(0, Math.min(W, (t - d.start) / span * W));
            const y = v => bottom - (bottom - top) * Math.min(1, v / max);
            const rgb = (c, a) => cr.setSourceRGBA(c.r / 255, c.g / 255, c.b / 255, a);

            // baseline
            cr.setLineWidth(1);
            cr.setSourceRGBA(1, 1, 1, 0.10);
            cr.moveTo(0, bottom + 0.5);
            cr.lineTo(W, bottom + 0.5);
            cr.stroke();

            // limit
            if (showLimit) {
                cr.setSourceRGBA(1, 1, 1, 0.32);
                cr.setDash([3, 3], 0);
                cr.moveTo(0, Math.round(y(d.limit)) + 0.5);
                cr.lineTo(W, Math.round(y(d.limit)) + 0.5);
                cr.stroke();
                cr.setDash([], 0);
            }

            // used so far: steps, filled
            const pts = d.series;
            cr.moveTo(x(pts[0].t), bottom);
            let prev = pts[0].total;
            cr.lineTo(x(pts[0].t), y(prev));
            for (const p of pts.slice(1)) {
                cr.lineTo(x(p.t), y(prev));
                cr.lineTo(x(p.t), y(p.total));
                prev = p.total;
            }
            const nowX = x(d.now);
            cr.lineTo(nowX, y(d.used));
            cr.lineTo(nowX, bottom);
            cr.closePath();
            rgb(o, 0.30);
            cr.fillPreserve();
            cr.newPath();
            cr.moveTo(x(pts[0].t), y(0));
            prev = 0;
            for (const p of pts.slice(1)) {
                cr.lineTo(x(p.t), y(prev));
                cr.lineTo(x(p.t), y(p.total));
                prev = p.total;
            }
            cr.lineTo(nowX, y(d.used));
            cr.setLineWidth(1.6);
            rgb(o, 0.95);
            cr.stroke();

            // now
            cr.setLineWidth(1);
            cr.setSourceRGBA(1, 1, 1, 0.30);
            cr.moveTo(Math.round(nowX) + 0.5, top);
            cr.lineTo(Math.round(nowX) + 0.5, bottom);
            cr.stroke();

            // where the pace leads
            cr.setLineWidth(1.6);
            cr.setDash([4, 3], 0);
            rgb(warn ? RED : o, warn ? 0.95 : 0.70);
            cr.moveTo(nowX, y(d.used));
            cr.lineTo(x(d.end), y(d.atReset));
            cr.stroke();
            cr.setDash([], 0);
            if (warn && d.runsOutAt > d.now) {
                rgb(RED, 1);
                cr.arc(x(d.runsOutAt), y(d.limit), 3, 0, Math.PI * 2);
                cr.fill();
            }
        } finally {
            cr.$dispose();
        }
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
     * Open panel: the session chart and one summary line, the pace and where it leads (when
     * the limit runs out, or how much of it is used by the reset). The limit is the one set
     * in claude-token-limit, else the one the real quota implies.
     */
    _renderOutlook(w, now) {
        if (!this._outlookBox)
            return;
        const set = (label, text) => {
            label.visible = !!text;
            if (label.text !== text)
                label.text = text;
        };
        // no session: the card below already says so
        this._outlookBox.visible = w.active;
        if (!w.active) {
            this._chartData = null;
            return;
        }
        const pace = paceOf(this._entries.values(), now, w.start);
        let limit = this.ctx?.config?.claudeLimit ?? 0;
        if (!(limit > 0) && this.ctx?.config?.claudeRealUsage) {
            const session = this._quota?.rows.find(r => r.kind === 'session');
            limit = session ? calibratedLimit(w.used, session.percent) : 0;
        }
        const o = outlook({used: w.used, limit, pace, now, end: w.end});
        const warn = o.runsOutAt !== null;

        set(this._axisStart, hhmm(w.start));
        set(this._axisNow, _f('now %s', hhmm(now)));
        set(this._axisEnd, `${hhmm(w.end)} ↺`);
        set(this._outPace, _f('%s/min · %s messages', formatTokens(Math.round(pace)), w.messages));
        if (warn && o.runsOutAt <= now)
            set(this._outEnd, _('The limit is used up'));
        else if (warn)
            set(this._outEnd, _f('limit runs out at %s', hhmm(o.runsOutAt)));
        else if (o.share !== null)
            set(this._outEnd, _f('~%s at reset', pct(Math.round(o.share * 100))));
        else
            set(this._outEnd, _f('~%s at reset', formatTokens(o.atReset)));
        if (warn !== this._outEnd.has_style_class_name('di-claude-outlook-warn')) {
            if (warn)
                this._outEnd.add_style_class_name('di-claude-outlook-warn');
            else
                this._outEnd.remove_style_class_name('di-claude-outlook-warn');
        }
        this._chartData = {
            series: sessionSeries(this._entries.values(), w.start, now),
            start: w.start, end: w.end, now, used: w.used, limit,
            atReset: o.atReset, runsOutAt: o.runsOutAt,
        };
        this._chart.queue_repaint();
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
            this._renderOutlook(w, nowMs);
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
