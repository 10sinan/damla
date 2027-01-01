// One island: actor tree, placement in a top-panel slot, morph animation,
// pointer handling, activities (OSD / notification previews) and the
// polling loop that feeds its modules.
// extension.js creates two of them: 'center' (clock) and 'qs' (Quick Settings).
//
// Actor tree — built so that animating never triggers a relayout of content:
//
//   hitbox  St.Widget (hover only, no click), tracked chrome. Resized only when a morph starts/ends,
//   │       so the shell recomputes the input region once, not every frame.
//   └ root  St.Widget (fixed layout, fills the hitbox)
//     ├ drops    Claude sessions next to the closed pill (lib/dropLayer.js), only while there are any
//     ├ bg       childless St.Widget: the black pill. Only this is animated
//     │          (x / y / width / height); radius follows its height.
//     ├ fill     liquid up to a level (lib/liquidLayer.js), only during an activity that has one
//     └ content  St.Widget, clipped to bg's rectangle every frame (paint only)
//       ├ compactBox   pill content in the panel
//       ├ expandedBox  big clock header, main row (calendar / controls), tiles
//       └ activityBox  OSD / notification view
//
// Every content box sits at its *final* position and only fades
// (offscreen-redirected, so a fade is one texture, not N children).
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Graphene from 'gi://Graphene';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import * as C from './constants.js';
import {Disposer} from './disposer.js';
import {PanelSlot} from './panelSlot.js';
import {LiquidGlass} from './glass.js';
import {DropLayer} from './dropLayer.js';
import {LiquidLayer} from './liquidLayer.js';
import {dropsWidth} from './drops.js';
import {History} from './history.js';
import {hexToRgb, mix} from './color.js';
import {SpringGroup} from './spring.js';
import {perimeterPoints, perimeterLength, waveOffset} from './wave.js';
import Cairo from 'gi://cairo';
import {PageRegistry} from './qsPages.js';

/** Single place for the island's diagnostics (errors only; nothing is logged in normal operation). */
const logIsland = {
    warn: (...a) => console.warn(...a),
    error: (...a) => console.error(...a),
};

function isCancelled(e) {
    return e?.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED) ?? false;
}

const OUTLINE_MARGIN = 8;   // px around the pill for the wavy line + glow

function sameRect(a, b) {
    return a && b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

function sameRadius(a, b) {
    return !!a && !!b && a.every((v, i) => v === b[i]);
}

export class Island {
    /**
     * @param {object} p
     * @param {string} p.id                 'center' | 'qs' (logs, style class)
     * @param {string} p.target             panel button to replace (PanelSlot target)
     * @param {'start'|'center'|'end'} p.align  stick to the slot's left edge, centre on it, or stick to its right edge
     * @param {Function[]} p.fixed          module classes always present (first)
     * @param {object} p.registry           id -> module class (configurable modules)
     * @param {string[]} p.compactIds       configurable modules shown in the pill
     * @param {string[]} p.expandedIds      configurable modules shown as tiles
     * @param {'horizontal'|'vertical'} p.mainOrientation  layout of the 'main' modules
     * @param {boolean} p.growOnly          compact width never shrinks (avoids jitter with digits)
     * @param {object} p.config             snapshot from lib/settings.js
     * @param {boolean} p.animateIn         play the appear animation
     * @param {object} [p.services]         long-lived helpers owned by the extension (clipboard history)
     */
    constructor(p) {
        this._id = p.id;
        this._align = p.align;
        this._mainVertical = p.mainOrientation === 'vertical';
        this._holds = 0;                  // >0: something (a slider drag) keeps the island open
        this._pinned = false;             // opened with the keyboard shortcut
        this._grab = null;
        this._pinIds = [];
        this._growOnly = p.growOnly;
        this._cfg = p.config;
        this._services = p.services ?? {};

        this._d = new Disposer();
        this._history = new History(120);
        this._borderColor = null;
        this._bodyTint = null;        // {a, b}: colours of the body gradient while music plays
        this._tintTarget = null;
        this._tintTl = null;
        this._destroyed = false;
        this._mode = 'compact';            // 'compact' | 'expanded' | 'activity'
        // Where the pill is in its open/close cycle (hover rules depend on it):
        //   closed  -> opening -> open -> closing -> closed
        // opening/closing last while the morph runs. An activity counts as closed.
        this._phase = 'closed';            // 'closed' | 'opening' | 'open' | 'closing'
        // Hover that began in the menu area while closing: it may not reopen the island,
        // only a new entry on the pill does (_onPointerMotion / the next enter).
        this._staleHover = false;
        this._activity = null;
        this._waiting = null;              // showActivity() arguments refused by a higher priority (spec.wait)
        this._ticking = false;
        this._modules = [];
        this._expandedActors = new Map();   // module -> its expanded actor (focus mode)
        this._compactModules = [];         // modules visible in the pill (ticked while compact)
        this._compactW = 0;
        this._fill = null;                 // LiquidLayer, only during an activity with a level
        this._drops = null;                // DropLayer, only while there are drops
        this._resizeSoft = false;          // the next width change of the closed pill is animated
        this._resizing = false;            // ... and is running now
        this._dropsW = 0;                  // panel space they take on each side of the pill
        this._radius = null;               // [top-left, top-right, bottom-right, bottom-left] px
        this._rects = null;
        this._hb = null;
        this._failed = new Set();

        this._hoverTimer = this._d.timer();
        this._collapseTimer = this._d.timer();
        this._autoTimer = this._d.timer();
        this._pollTimer = this._d.timer();
        this._relayoutTimer = this._d.timer();
        this._expandedTimer = this._d.timer();   // its own: it must not cancel a pending shrink of the pill
        this._slotTimer = this._d.timer();
        this._activityTimer = this._d.timer();
        this._cancellable = this._d.cancellable();

        this._buildActors();
        this._slot = new PanelSlot({
            target: p.target,
            onChanged: () => this._onSlotChanged(),
            onMenuToggled: open => this._onMenuToggled(open),
        });
        this._connectSignals();
        this._syncCompactWidth();
        this._settle();
        if (p.animateIn)
            this._appear();
        else
            this.actor.opacity = 255;

        this._initModules(p).catch(e => {
            if (!isCancelled(e))
                logIsland.error(`${C.LOG_PREFIX} [${this._id}] module init failed`, e);
        });
    }

    /** True while the normal expanded view is shown (used by tests/tools). */
    get _expanded() {
        return this._mode === 'expanded';
    }

    get mode() {
        return this._mode;
    }

    /** 'closed' | 'opening' | 'open' | 'closing' (used by tests/tools). */
    get phase() {
        return this._phase;
    }

    /** Stage rectangle of the compact pill (menuTheme uses it as animation origin). */
    get compactRect() {
        return this._rects?.compact ?? null;
    }

    get visible() {
        return !this._destroyed && this.actor.visible;
    }

    // ------------------------------------------------------------ actors

    _buildActors() {
        // Hover only: the island itself takes no clicks; controls inside it do.
        this.actor = new St.Widget({
            style_class: `di-hitbox di-hitbox-${this._id}`,   // Lokscrn looks for this name
            reactive: true,
            track_hover: true,
            opacity: 0,
            pivot_point: new Graphene.Point({x: 0.5, y: 0.5}),
        });
        // The shell destroys all its actors when it shuts down, BEFORE it disables
        // extensions. Timers that fire in between must not touch them.
        this._actorGone = false;
        this.actor.connect('destroy', () => {
            this._actorGone = true;
            for (const t of [this._hoverTimer, this._collapseTimer, this._autoTimer, this._pollTimer,
                this._relayoutTimer, this._expandedTimer, this._slotTimer, this._activityTimer])
                t?.clear();
        });
        this._root = new St.Widget({x_expand: true, y_expand: true});
        this.actor.add_child(this._root);

        this._bg = new St.Widget({style_class: `di-island di-island-${this._id}`});   // and this one
        this._content = new St.Widget();
        this._rim = this._shadow = this._glass = null;
        if (this._cfg.liquidGlass) {
            // soft outer shadow: St's own box-shadow paints a hard square past the rounded corners
            this._shadow = new St.DrawingArea({reactive: false});
            this._shadow.connect('repaint', () => this._paintGlassShadow());
            this._root.add_child(this._shadow);
            // refracted backdrop of the open island (lib/glass.js); hidden while compact
            this._glass = new LiquidGlass(this._cfg.glass);
            this._root.add_child(this._glass.actor);
        }
        this._root.add_child(this._bg);
        if (this._cfg.liquidGlass) {
            // childless overlay that follows the pill: lit gradient edge + inner shadow.
            // (St takes one box-shadow per widget, so the outer shadow lives on _bg.)
            this._rim = new St.Widget({style_class: 'di-glass-rim', reactive: false});
            this._rim.add_constraint(new Clutter.BindConstraint({source: this._bg, coordinate: Clutter.BindCoordinate.ALL}));
            this._root.add_child(this._rim);
        }
        this._root.add_child(this._content);

        const box = () => {
            const b = new St.Widget({layout_manager: new Clutter.BinLayout()});
            b.set_offscreen_redirect(Clutter.OffscreenRedirect.AUTOMATIC_FOR_OPACITY);
            this._content.add_child(b);
            return b;
        };

        // compact
        this._compactBox = box();
        this._compactRow = new St.BoxLayout({
            style_class: 'di-compact',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
            y_expand: true,
        });
        this._placeholder = new St.Label({style_class: 'di-title', text: '• • •',
            y_align: Clutter.ActorAlign.CENTER});
        this._compactRow.add_child(this._placeholder);
        this._compactBox.add_child(this._compactRow);

        // expanded: [header row] then [tiles row], pinned to the top
        this._expandedBox = box();
        this._expandedBox.set({opacity: 0, visible: false});
        this._expandedInner = new St.BoxLayout({
            style_class: 'di-expanded',
            orientation: Clutter.Orientation.VERTICAL,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.START,
            x_expand: true,
            y_expand: true,
        });
        this._headerRow = new St.BoxLayout({
            style_class: 'di-header-row',
            x_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        // full-width strip under the clock (music player card)
        this._bannerRow = new St.BoxLayout({style_class: 'di-banner-row', visible: false});
        this._mainRow = new St.BoxLayout({
            style_class: this._mainVertical ? 'di-main-col' : 'di-main-row',
            orientation: this._mainVertical ? Clutter.Orientation.VERTICAL : Clutter.Orientation.HORIZONTAL,
            visible: false,
        });
        this._tilesRow = new St.BoxLayout({style_class: 'di-expanded-row', visible: false});
        // free-form layer behind the rows, never measured: a page's card grows on it (ctx.backdrop)
        this._backdrop = new St.Widget({reactive: false, x_expand: true, y_expand: true});
        this._expandedBox.add_child(this._backdrop);
        this._expandedInner.add_child(this._headerRow);
        this._expandedInner.add_child(this._bannerRow);
        this._expandedInner.add_child(this._mainRow);
        this._expandedInner.add_child(this._tilesRow);
        this._expandedBox.add_child(this._expandedInner);

        // activity (OSD / notification)
        this._activityBox = box();
        this._activityBox.set({opacity: 0, visible: false});
        this._activityInner = new St.Bin({
            style_class: 'di-activity',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
            y_expand: true,
        });
        // Only an activity's own content is clickable (left: its action, right: dismiss).
        this._activityButton = new St.Button({
            button_mask: St.ButtonMask.ONE | St.ButtonMask.THREE,
            can_focus: false,
            x_expand: true,
            y_expand: true,
            child: this._activityInner,
        });
        this._activityBox.add_child(this._activityButton);

        // Above windows and the panel, hidden on fullscreen (like the panel).
        // GNOME 50: every tracked chrome actor is part of the input region
        // (the old `affectsInputRegion` param is gone and is rejected).
        // No struts: the expanded island overlays windows, it never pushes them.
        Main.layoutManager.addTopChrome(this.actor, {
            trackFullscreen: true,
            affectsStruts: false,
        });
    }

    _boxFor(mode) {
        return {compact: this._compactBox, expanded: this._expandedBox, activity: this._activityBox}[mode];
    }

    _appear() {
        this.actor.set_scale(0.7, 0.7);
        this.actor.ease({
            opacity: 255,
            scale_x: 1,
            scale_y: 1,
            duration: C.POP_MS,
            mode: C.EASE_POP,
        });
    }

    // ------------------------------------------------------------ signals

    _connectSignals() {
        const d = this._d;
        d.connect(this.actor, 'notify::hover', () => this._onHover());
        d.connect(this.actor, 'motion-event', () => {
            this._onPointerMotion();
            return Clutter.EVENT_PROPAGATE;
        });
        d.connect(this._activityButton, 'clicked', (_a, button) => this._onActivityClicked(button));

        // Radius + content clip follow the animated pill, every frame.
        d.connect(this._bg, 'notify::allocation', () => this._onBgChanged());

        d.connect(Main.layoutManager, 'monitors-changed', () => this._onSlotChanged());
        const panelBox = Main.layoutManager.panelBox;
        for (const sig of ['notify::height', 'notify::y', 'notify::visible'])
            d.connect(panelBox, sig, () => this._onSlotChanged());

        // Islands stay visible in the overview (the panel does too); keep them compact.
        d.connect(Main.overview, 'showing', () => {
            this._collapseAll();
            this._syncGlass();
        });
        d.connect(Main.overview, 'hidden', () => this._syncGlass());

        // Fullscreen visibility is toggled by the layout manager.
        d.connect(this.actor, 'notify::visible', () => {
            if (this.actor.visible)
                this._kickPoll();
            else
                this._collapseAll(false);
        });
    }

    _onBgChanged() {
        const bg = this._bg;
        // T8: never let the radius exceed half the height, at any frame.
        const r = Math.max(0, Math.min(C.EXPANDED_RADIUS, Math.floor(bg.height / 2)));
        // A side island sticks to the screen while open: the corners that touch the
        // top / outer edge flatten as it grows; the inner bottom corner stays round.
        const e = Math.round(r * (1 - this._edgeOpen()));
        const radius = this._align === 'start' ? [e, e, r, e]
            : this._align === 'end' ? [e, e, e, r] : [r, r, r, r];
        if (!sameRadius(radius, this._radius)) {
            this._radius = radius;
            this._applyBgStyle();
        }
        // Clip content to the pill: paint-only, no relayout.
        this._content.set_clip(bg.x, bg.y, bg.width, bg.height);
        if (this._shadow) {
            const m = C.GLASS_SHADOW_MARGIN;
            this._shadow.set_position(bg.x - m, bg.y - m);
            this._shadow.set_size(Math.max(1, bg.width + 2 * m), Math.max(1, bg.height + 2 * m));
        }
        this._placeFill();
        this._updateGlassGeometry();
        this._blendGlass();
        if (this._resizing)
            this._followResize();
        if (this._outline) {
            const m = OUTLINE_MARGIN;
            this._outline.set_position(bg.x - m, bg.y - m);
            this._outline.set_size(Math.max(1, bg.width + 2 * m), Math.max(1, bg.height + 2 * m));
        }
    }

    /**
     * 0..1: how far a side island has grown out of its closed pill (by height, like
     * _blendGlass). Its screen-touching corners flatten with it. Always 0 for the centre.
     */
    _edgeOpen() {
        const bg = this._bg;
        // only the hover panel sticks to the screen; an activity (OSD) stays a pill
        if (this._align === 'center' || !bg || this._mode === 'activity')
            return 0;
        const h0 = this._rects?.compact?.h ?? bg.height;
        return Math.max(0, Math.min(1, (bg.height - h0) / C.GLASS_BLEND_PX));
    }

    _radiusCss() {
        const r = (this._radius ?? [0, 0, 0, 0]).map(v => Math.max(0, v));
        return `border-radius: ${r[0]}px ${r[1]}px ${r[2]}px ${r[3]}px;`;
    }

    /** Fully stuck side island: no border along the screen edges it touches. */
    _edgeBorderCss() {
        const r = this._radius;
        if (this._align === 'center' || !r || r[0] !== 0 || Math.max(...r) === 0)
            return '';
        return this._align === 'start' ? ' border-top-width: 0; border-left-width: 0;'
            : ' border-top-width: 0; border-right-width: 0;';
    }

    // ------------------------------------------------------------ wavy outline

    /**
     * An animated wavy line just outside the pill (Claude notifications).
     * @param {{color: number[], color2?: number[], amp?: number, speed?: number, wavelength?: number}|null} fx
     *   null fades it out and removes the actor (no cost while unused)
     */
    setOutlineEffect(fx) {
        if (this._destroyed || this._actorGone)
            return;
        if (!fx) {
            if (this._outlineFx)
                this._outlineFx.target = 0;
            return;
        }
        const prev = this._outlineFx;
        this._outlineFx = {amp: 2.2, speed: 1, wavelength: 30, color2: fx.color, ...fx,
            phase: prev?.phase ?? 0, alpha: prev?.alpha ?? 0, target: 1, grow: prev?.grow ?? 0};
        if (this._outline)
            return;
        const area = new St.DrawingArea({reactive: false});
        area.connect('repaint', () => this._paintOutline());
        this._root.insert_child_above(area, this._bg);
        this._outline = area;
        this._onBgChanged();
        let last = 0, painted = 0;
        const tl = new Clutter.Timeline({actor: area, duration: 60000, repeat_count: -1});
        tl.connect('new-frame', (_t, msecs) => {
            const o = this._outlineFx;
            if (!o || !this._outline)
                return;
            const dt = Math.max(0, Math.min(100, msecs - last)) / 1000;
            last = msecs > last ? msecs : 0;
            o.phase += dt * 2 * Math.PI / 1.6 * o.speed;   // one wave per ~1.6 s
            // fade in / out linearly (~0.3 s)
            o.alpha = o.target > o.alpha ? Math.min(o.target, o.alpha + dt / 0.3)
                : Math.max(o.target, o.alpha - dt / 0.3);
            o.grow = Math.min(1, o.grow + dt / 0.45);
            if (o.target === 0 && o.alpha <= 0.001) {
                this._removeOutline();
                return;
            }
            // the line is a slow wave: ~30 fps looks the same and halves the repaints
            if (msecs - painted >= 32 || msecs < painted) {
                painted = msecs;
                this._outline.queue_repaint();
            }
        });
        this._outlineTl = tl;
        tl.start();
    }

    _removeOutline() {
        this._outlineTl?.stop();
        this._outlineTl = null;
        this._outline?.destroy();
        this._outline = null;
        this._outlineFx = null;
    }

    // ------------------------------------------------------------ liquid level

    /**
     * Liquid in the pill's body up to a level. It belongs to the current activity and goes
     * with it (_finishActivity), so call it from the activity's update().
     * @param {{level: number, color: {r, g, b}, from?: number, bubbles?: boolean}|null} fill
     *   level 0..1; from: level a new liquid starts at; null fades it out
     */
    setFill(fill) {
        if (this._destroyed || this._actorGone)
            return;
        const cur = this._fill;
        if (!fill) {
            if (cur && !cur.fading) {
                cur.fadeOut(() => {
                    if (this._fill === cur)
                        this._fill = null;
                    cur.destroy();
                });
            }
            return;
        }
        if (cur && !cur.fading) {
            cur.update(fill);
            return;
        }
        cur?.destroy();
        this._fill = new LiquidLayer(fill);
        this._root.insert_child_above(this._fill.actor, this._bg);
        this._placeFill();
        this._fill.show();
    }

    _placeFill() {
        const bg = this._bg;
        this._fill?.setGeometry(bg.x, bg.y, bg.width, bg.height, this._radius ?? [0, 0, 0, 0]);
    }

    // ------------------------------------------------------------ Claude drops

    /**
     * Small drops to the right of the closed pill (centre island only).
     * @param {Array<{key, state: 'working'|'waiting'}>} list  first = next to the pill; [] removes them
     * @param {number} extra  sessions beyond the list, shown as +N
     * @param {boolean} animate
     * @returns {number} ms until a removed drop has flowed back into the pill (0: nothing moves)
     */
    setDrops(list, extra = 0, animate = true) {
        if (this._destroyed || this._actorGone || (!this._drops && !list.length))
            return 0;
        if (!this._drops) {
            this._drops = new DropLayer(() => this._onDropsRest());
            // below the pill: an opening island grows over them
            this._root.insert_child_below(this._drops.actor, this._bg);
            this._placeDrops();
            this._syncDrops();
        }
        // make room before a drop comes out, give it back once one has flowed in
        this._dropsTarget = dropsWidth(list.length, extra);
        this._dropsW = Math.max(this._dropsW, this._dropsTarget);
        this._reserveSlot();
        return this._drops.set(list, extra, animate);
    }

    _onDropsRest() {
        if (this._destroyed || this._actorGone)
            return;
        this._dropsW = this._dropsTarget;
        this._reserveSlot();
        // Not while the island is being hidden: this runs from the layer's own unmap then, and
        // Clutter still walks its siblings. An empty layer draws nothing and is used again.
        if (this._drops && !this._drops.count && this._drops.actor?.mapped) {
            this._drops.destroy();
            this._drops = null;
        }
    }

    /** They keep the place of the closed pill, also while the island opens over them. */
    _placeDrops() {
        const r = this._rects?.compact;
        if (!this._drops || !r || !this._hb)
            return;
        const right = this._resizing ? this._bg.x + this._bg.width : r.x + r.w - this._hb.x;
        this._drops.setPill(right, r.y - this._hb.y, r.h);
    }

    _syncDrops() {
        this._drops?.setShown(this._mode === 'compact' && this._phase !== 'closing');
    }

    /**
     * Refracted glass behind the open island (setting liquid-glass, lib/glass.js). It exists
     * only while the island is open or still closing: compact sits on the panel, where the
     * cheap CSS body looks the same. In the overview it copies the overview instead of the
     * hidden windows (lib/glass.js).
     */
    _syncGlass() {
        const g = this._glass;
        if (!g || !this._bg || this._actorGone)
            return;
        const want = this._mode !== 'compact' || this._phase === 'closing';
        if (g.active === want)
            return;
        g.active = want;
        this._updateGlassGeometry();
        this._blendGlass();
        this._bgStyle = null;   // the CSS body steps aside for the shader (and back)
        this._applyBgStyle();
    }

    _updateGlassGeometry() {
        const g = this._glass, bg = this._bg;
        if (!g?.active || !bg || !this._hb)
            return;
        g.setGeometry({
            x: bg.x, y: bg.y, w: bg.width, h: bg.height, radius: this._radius ?? [0, 0, 0, 0],
            stageX: this._hb.x + bg.x, stageY: this._hb.y + bg.y,
        });
    }

    /** Rings of falling alpha just outside the pill (never inside it: the body is translucent). */
    _paintGlassShadow() {
        const area = this._shadow;
        if (!area || !this._bg)
            return;
        const cr = area.get_context();
        try {
            const m = C.GLASS_SHADOW_MARGIN;
            const w = this._bg.width, h = this._bg.height;
            const [tl, tr, br, bl] = (this._radius ?? [0, 0, 0, 0]).map(v => Math.max(0, v));
            const steps = C.GLASS_SHADOW_STEPS;
            // a corner of radius 0 (stuck to the screen edge) stays sharp
            const corner = (cx, cy, r, a0) => {
                if (r > 0)
                    cr.arc(cx, cy, r, a0, a0 + Math.PI / 2);
                else
                    cr.lineTo(cx, cy);
            };
            for (let i = 0; i < steps; i++) {
                const k = 0.5 + i;                       // ring centre, px outside the edge
                const a = C.GLASS_SHADOW_ALPHA * (1 - i / steps) ** 2;
                const x = m - k, y = m - k + C.GLASS_SHADOW_DY, rw = w + 2 * k, rh = h + 2 * k;
                const r1 = tr > 0 ? tr + k : 0, r2 = br > 0 ? br + k : 0;
                const r3 = bl > 0 ? bl + k : 0, r4 = tl > 0 ? tl + k : 0;
                cr.newSubPath();
                corner(x + rw - r1, y + r1, r1, -Math.PI / 2);
                corner(x + rw - r2, y + rh - r2, r2, 0);
                corner(x + r3, y + rh - r3, r3, Math.PI / 2);
                corner(x + r4, y + r4, r4, Math.PI);
                cr.closePath();
                cr.setSourceRGBA(0, 0, 0, a);
                cr.setLineWidth(1);
                cr.stroke();
            }
        } finally {
            cr.$dispose();
        }
    }

    _paintOutline() {
        const o = this._outlineFx, area = this._outline;
        if (!o || !area)
            return;
        const cr = area.get_context();
        try {
            const m = OUTLINE_MARGIN;
            // only the centre island has an outline; its corners are all equal
            const w = this._bg.width, h = this._bg.height, rad = Math.max(0, this._radius?.[0] ?? 0);
            const total = perimeterLength(w, h, rad);
            const pts = perimeterPoints(w, h, rad, 3);
            if (pts.length < 8)
                return;
            // amplitude grows in with the notification, the line follows the morph every frame
            const amp = o.amp * (0.25 + 0.75 * o.grow);
            const path = () => {
                pts.forEach((p, i) => {
                    const off = 1.2 + waveOffset(p.s, total, o.phase, amp, o.wavelength);
                    const x = m + p.x + p.nx * off, y = m + p.y + p.ny * off;
                    if (i === 0)
                        cr.moveTo(x, y);
                    else
                        cr.lineTo(x, y);
                });
                cr.closePath();
            };
            const [r1, g1, b1] = o.color, [r2, g2, b2] = o.color2;
            const grad = (alpha) => {
                const g = new Cairo.LinearGradient(m, 0, m + w, 0);
                g.addColorStopRGBA(0, r1 / 255, g1 / 255, b1 / 255, alpha);
                g.addColorStopRGBA(0.5, r2 / 255, g2 / 255, b2 / 255, alpha);
                g.addColorStopRGBA(1, r1 / 255, g1 / 255, b1 / 255, alpha);
                return g;
            };
            cr.setLineJoin(Cairo.LineJoin.ROUND);
            // soft glow, then the bright line
            path();
            cr.setSource(grad(0.22 * o.alpha));
            cr.setLineWidth(6);
            cr.stroke();
            path();
            cr.setSource(grad(0.95 * o.alpha));
            cr.setLineWidth(1.8);
            cr.stroke();
        } finally {
            cr.$dispose();
        }
    }

    _applyBgStyle() {
        if (!this._bg)
            return;
        const t = this._cfg.theme;
        if (this._rim) {
            this._applyGlassStyle();
            return;
        }
        // 0..1; 0 keeps the solid body, 1 is the most see-through
        const g = Math.max(0, Math.min(100, this._cfg.glassStrength ?? 0)) / 100;
        // the album colour (while music plays) wins over the theme's outline
        let edge = this._borderColor ?? (this.actor?.hover ? t.edgeHover : t.edge);
        // no backdrop blur: Shell.BlurEffect ignores rounded corners and
        // painted a square shadow around the pill, so keep it more opaque
        const alpha = 1 - 0.62 * g;
        const rgba = (c, a) => `rgba(${c.r}, ${c.g}, ${c.b}, ${a.toFixed(3)})`;
        const bt = this._bodyTint;
        const base = bt ? bt.a : hexToRgb(t.bg);
        let body;
        if (g === 0) {
            body = bt
                ? `background-color: ${rgba(bt.a, 1)}; background-gradient-direction: horizontal; background-gradient-start: ${rgba(bt.a, 1)}; background-gradient-end: ${rgba(bt.b, 1)};`
                : `background-color: ${t.bg};`;
        } else if (bt) {
            body = `background-color: ${rgba(bt.a, alpha)}; background-gradient-direction: horizontal; background-gradient-start: ${rgba(bt.a, alpha)}; background-gradient-end: ${rgba(bt.b, alpha)};`;
        } else {
            // glass: a bright sheen at the top fading into the tinted body
            const top = mix(base, {r: 255, g: 255, b: 255}, 0.30 * g);
            body = `background-color: ${rgba(base, alpha)}; background-gradient-direction: vertical; background-gradient-start: ${rgba(top, Math.min(1, alpha + 0.20 * g))}; background-gradient-end: ${rgba(base, alpha)};`;
        }
        // lit rim: a white edge that gets brighter with the strength
        if (g > 0 && !this._borderColor)
            edge = `rgba(255, 255, 255, ${((this.actor?.hover ? 0.42 : 0.30) * (0.4 + 0.6 * g)).toFixed(3)})`;
        // set_style() restyles the actor even when the string did not change;
        // during a colour glide most frames round to the same colours.
        const style = `${this._radiusCss()} ${body} border-color: ${edge};${this._edgeBorderCss()}`;
        if (style !== this._bgStyle) {
            this._bgStyle = style;
            this._bg.set_style(style);
        }
    }

    /**
     * 'Liquid glass' look (setting liquid-glass): a translucent body, a 1 px rim that is
     * bright at the top and fades towards the bottom, a soft inner shadow and a thin outer one.
     * Same inputs as the normal body (theme colour, album tint and album outline), so the
     * music card still colours the glass. Only styles change, never geometry.
     */
    _applyGlassStyle() {
        const t = this._cfg.theme;
        const hover = !!this.actor?.hover;
        const rgba = (c, a) => `rgba(${c.r}, ${c.g}, ${c.b}, ${a.toFixed(3)})`;
        const white = {r: 255, g: 255, b: 255};
        const bt = this._bodyTint;
        const A = this._cfg.liquidGlassBlur ? C.GLASS_BODY_ALPHA_BLUR : C.GLASS_BODY_ALPHA;
        const base = bt ? bt.a : hexToRgb(t.bg);
        const rad = this._radiusCss();
        // body: faint sheen at the top fading into the (album-)tinted colour; thin drop shadow
        const top = mix(base, white, C.GLASS_SHEEN);
        const body = bt
            ? `background-color: ${rgba(bt.a, A)}; background-gradient-direction: horizontal; background-gradient-start: ${rgba(bt.a, A)}; background-gradient-end: ${rgba(bt.b, A)};`
            : `background-color: ${rgba(base, A)}; background-gradient-direction: vertical; background-gradient-start: ${rgba(top, A + 0.10)}; background-gradient-end: ${rgba(base, A)};`;
        const bgStyle = `${rad} ${body} border-color: transparent;`;
        // rim: the album/theme colour lightly mixed into a white edge; top brightest
        // (_borderColor is a css rgba() string set by the music card)
        const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(this._borderColor ?? '');
        const tint = m ? mix(white, {r: +m[1], g: +m[2], b: +m[3]}, 0.6) : white;
        const lit = hover ? C.GLASS_RIM_HOVER : 1;
        const edge = (k, c = tint) => rgba(c, Math.min(1, C.GLASS_RIM_ALPHA * k * lit));
        const rimStyle = `${rad} border-width: 1px; border-top-color: ${edge(1, white)}; border-left-color: ${edge(0.45)}; border-right-color: ${edge(0.45)}; border-bottom-color: ${edge(0.18)};${this._edgeBorderCss()}`;
        // the open glass gets the same colours; the CSS body below stays styled, so the
        // two can cross-fade while the pill grows out of / shrinks into the panel
        if (this._glass?.active)
            this._applyOpenGlassStyle(base, top, tint, hover);
        const style = bgStyle + '|' + rimStyle;
        if (style !== this._bgStyle) {
            this._bgStyle = style;
            this._bg.set_style(bgStyle);
            this._rim.set_style(rimStyle);
        }
    }

    /**
     * Open island: the shader (lib/glass.js) paints body, tint and rim. Same colours as the
     * closed glass, a lighter tint: the refracted backdrop is the point. _blendGlass decides
     * how much of it shows over the CSS body.
     */
    _applyOpenGlassStyle(base, top, rimTint, hover) {
        const A = this._glass.tint;
        const v = (c, a) => [c.r / 255, c.g / 255, c.b / 255, a];
        const bt = this._bodyTint;
        this._glass.setStyle({
            a: bt ? v(bt.a, A) : v(top, Math.min(1, A + 0.08)),
            b: bt ? v(bt.b, A) : v(base, A),
            horizontal: !!bt,
            rim: [rimTint.r / 255, rimTint.g / 255, rimTint.b / 255],
            hover,
        });
    }

    /**
     * Cross-fade between the closed CSS body and the refracted glass. Switching at once
     * popped: at panel height the glass bends the wallpaper below the panel into the pill's
     * lower edge. The share follows the pill's height above its closed height (fully glass
     * GLASS_BLEND_PX taller), while morphing and at rest alike: a thin activity (volume
     * OSD, a pill hardly taller than closed) stays CSS. Going all glass once the morph
     * rested popped in a sliver of glass whose rim bent the panel's lower edge into it,
     * and popped back when the activity ended.
     */
    _blendGlass() {
        const g = this._glass, bg = this._bg;
        if (!g || !bg || !this._rim)
            return;
        let k = 0;
        if (g.active) {
            const h0 = this._rects?.compact?.h ?? bg.height;
            const t = Math.max(0, Math.min(1, (bg.height - h0) / C.GLASS_BLEND_PX));
            k = t * t * (3 - 2 * t);
        }
        const glass = Math.round(255 * k), css = 255 - glass;
        if (g.actor.opacity !== glass)
            g.actor.opacity = glass;
        if (bg.opacity !== css) {
            bg.opacity = css;
            this._rim.opacity = css;
        }
    }

    /**
     * Colour the whole body with a two-colour gradient (the album colours while
     * music plays); null fades back to the theme colour. The change glides
     * over 700 ms. Only the childless background widget is restyled per frame.
     * @param {{a: {r,g,b}, b: {r,g,b}}|null} target
     */
    setBodyTint(target) {
        if (this._destroyed)
            return;
        const theme = hexToRgb(this._cfg.theme.bg);
        const flat = {a: theme, b: theme};
        const to = target ?? flat;
        const cur = this._tintTarget ?? flat;
        const same = (x, y) => ['r', 'g', 'b'].every(k => x.a[k] === y.a[k] && x.b[k] === y.b[k]);
        if (same(cur, to))
            return;
        const from = this._bodyTint ?? flat;
        this._tintTarget = target;
        this._tintTl?.stop();
        const tl = new Clutter.Timeline({actor: this.actor, duration: C.COLOUR_MS});
        this._tintTl = tl;
        tl.connect('new-frame', () => {
            const p = tl.get_progress();
            const e = 1 - (1 - p) * (1 - p);   // ease-out
            this._bodyTint = {a: mix(from.a, to.a, e), b: mix(from.b, to.b, e)};
            this._applyBgStyle();
        });
        tl.connect('completed', () => {
            this._bodyTint = target ? to : null;
            this._applyBgStyle();
            if (this._tintTl === tl)
                this._tintTl = null;
        });
        tl.start();
    }

    /** Tint the pill's outline (e.g. with the album colour); null = default. */
    setAccentBorder(color) {
        if (this._destroyed || color === this._borderColor)
            return;
        this._borderColor = color;
        this._applyBgStyle();
    }

    _onHover() {
        this._applyBgStyle();   // outline brightens on hover
        if (this.actor.hover) {
            this._collapseTimer.clear();
            if (this._mode === 'activity') {
                this._activityTimer.clear();   // hovering freezes the activity
                return;
            }
            // coming back soon after leaving: remember it, the next leave waits longer
            const now = GLib.get_monotonic_time() / 1000;
            this._leaveStreak = now - (this._leftAt ?? -1e9) < C.LEAVE_STREAK_MS ? Math.min(2, (this._leaveStreak ?? 0) + 1) : 0;
            if (this._mode === 'expanded' || !this._cfg.expandOnHover || this._slot.menuOpen)
                return;
            // While closing, the hit box still covers the shrinking menu. Only an entry on
            // the pill itself counts; one in the menu area waits for the pointer to reach
            // the pill (_onPointerMotion) or to leave and come back.
            if (this._phase === 'closing' && !this._pointerOnPill()) {
                this._staleHover = true;
                return;
            }
            this._armOpen();
        } else {
            this._staleHover = false;
            this._hoverTimer.clear();
            if (this._pinned && !this._grab)
                this.unpin();   // no grab (another modal owned the input): hover rules apply
            if (this._mode === 'activity') {
                this._activityTimer.schedule(this._activity?.leaveMs ?? C.ACTIVITY_LEAVE_MS, () => this.endActivity());
            } else if (this._mode === 'expanded') {
                this._leftAt = GLib.get_monotonic_time() / 1000;
                if (this._cfg.leaveDelay <= 0) {
                    this._maybeCollapse();
                } else {
                    // jitter at the edge (left again right after coming back) waits up to 3x longer;
                    // a freshly opened island is not collapsed before MIN_OPEN_MS
                    const open = this._leftAt - (this._openedAt ?? -1e9);
                    const delay = Math.max(this._cfg.leaveDelay * (1 + (this._leaveStreak ?? 0)), C.MIN_OPEN_MS - open);
                    this._collapseTimer.schedule(delay, () => this._maybeCollapse());
                }
            }
        }
    }

    /** The pointer entered the pill: open now or after the intent delay. */
    _armOpen() {
        this._staleHover = false;
        // Still big from a collapse that has not finished: reopen at once (the spring keeps
        // its speed). From rest, wait a moment so that a pointer only passing by does nothing.
        const delay = this._springTl ? this._cfg.hoverDelay : Math.max(this._cfg.hoverDelay, C.HOVER_INTENT_MS);
        if (delay <= 0) {
            this._setMode('expanded');
        } else {
            this._hoverTimer.schedule(delay, () => {
                if (this.actor.hover && !this._staleHover && !this._slot.menuOpen && this._mode === 'compact')
                    this._setMode('expanded');
            });
        }
    }

    /** Pointer moved inside the hit box: a stale hover reaching the pill is a new entry. */
    _onPointerMotion() {
        if (!this._staleHover || this._phase !== 'closing' || !this.actor.hover)
            return;
        if (this._mode !== 'compact' || !this._cfg.expandOnHover || this._slot.menuOpen)
            return;
        if (this._pointerOnPill())
            this._armOpen();
    }

    /** Stage coordinates of the pointer (tests replace this). */
    _pointerXY() {
        const [x, y] = global.get_pointer();
        return [x, y];
    }

    /** Is the pointer where the CLOSED island's hit box is (the pill, its side slack, the gap above)? */
    _pointerOnPill() {
        const f = this._frame();
        const pill = this._rects?.compact;
        if (!f || !pill)
            return false;
        const hb = this._hitboxFor([pill], f);
        const [x, y] = this._pointerXY();
        return x >= hb.x && x < hb.x + hb.w && y >= hb.y && y < hb.y + hb.h;
    }

    _onActivityClicked(button) {
        if (this._mode !== 'activity')
            return;
        if (button !== Clutter.BUTTON_SECONDARY)
            this._activity?.onClick?.();
        this.endActivity(false);
    }

    /**
     * New look settings for the open liquid glass (cfg.glass, lib/settings.js), applied live:
     * nothing is rebuilt, an open island stays open.
     */
    setGlassConfig(glass) {
        if (this._destroyed)
            return;
        this._cfg.glass = glass;
        this._cfg.liquidGlassBlur = glass.blur;   // the closed body's alpha follows it too
        this._glass?.configure(glass);
        this._bgStyle = null;
        this._applyBgStyle();
    }

    /** Preferences window "Preview": hold the island open (setting liquid-glass-preview). */
    setPreview(on) {
        if (this._destroyed || this._actorGone || !!this._preview === on)
            return;
        this._preview = on;
        this._hold(on);
        if (on)
            this._setMode('expanded');
    }

    /** A control inside the panel is being dragged (slider): keep the island open. */
    _hold(on) {
        this._holds = Math.max(0, this._holds + (on ? 1 : -1));
        if (this._holds === 0 && !this.actor.hover && this._mode === 'expanded')
            this._collapseTimer.schedule(Math.max(this._cfg.leaveDelay, 300), () => this._maybeCollapse());
    }

    /**
     * An extra widget at the end of the pill in the panel (the project of a
     * Claude session that just started). null removes it. The pill re-measures its width.
     */
    setCompactAccessory(actor) {
        if (this._destroyed)
            return;
        if (this._accessory && this._accessory !== actor) {
            const old = this._accessory;
            this._accessory = null;
            if (old.get_parent())
                old.destroy();
        }
        if (actor && actor.get_parent() !== this._compactRow) {
            this._accessory = actor;
            this._compactRow.add_child(actor);
        }
        this._resizeSoft = true;
        // In this same frame: the row is centred, so waiting would show it shifted in the old width.
        if (!this._actorGone) {
            this._compactW = 0;
            if (this._syncCompactWidth())
                this._place();
        }
        this._requestRelayout(true);   // again, once everything is allocated
    }

    /** A module of this island by id (e.g. 'search'), or null. */
    moduleById(id) {
        return this._modules.find(m => m.constructor.id === id) ?? null;
    }

    get pinned() {
        return this._pinned;
    }

    /**
     * Keyboard-opened (Super+S): expand and stay open until the shortcut is
     * pressed again, Escape is pressed, or something outside is clicked —
     * the way GNOME's own popup menus behave. A modal grab is needed for
     * that: on Wayland a focused window would otherwise swallow Escape.
     * @returns {boolean} false if the island is not visible (fullscreen)
     */
    pin() {
        if (this._destroyed || !this.actor.visible)
            return false;
        if (this._pinned)
            return true;
        this._waiting = null;
        if (this._activity)
            this._finishActivity();
        this._pinned = true;
        this._holds++;

        // Main.pushModal() always returns a grab (GNOME 50 has no seat-state
        // check); whatever happens, a grab we took must be popped again.
        try {
            this._grab = Main.pushModal(this.actor, {actionMode: Shell.ActionMode.POPUP});
        } catch (e) {
            logIsland.warn(`${C.LOG_PREFIX} [${this._id}] modal grab failed`, e);
            this._grab = null;
        }
        if (this._grab) {
            this.actor.grab_key_focus();
            this._pinIds = [
                [this.actor, this.actor.connect('key-press-event', (_a, event) => {
                    if (event.get_key_symbol() !== Clutter.KEY_Escape)
                        return Clutter.EVENT_PROPAGATE;
                    this.unpin();
                    this._maybeCollapse();
                    return Clutter.EVENT_STOP;
                })],
                [global.stage, global.stage.connect('captured-event', (_s, event) => {
                    const t = event.type();
                    if (t !== Clutter.EventType.BUTTON_PRESS && t !== Clutter.EventType.TOUCH_BEGIN)
                        return Clutter.EVENT_PROPAGATE;
                    const src = event.get_source();
                    if (src && this.actor.contains(src))
                        return Clutter.EVENT_PROPAGATE;   // inside: let the controls work
                    this.unpin();
                    this._maybeCollapse();
                    return Clutter.EVENT_STOP;           // the click only closes the island
                })],
            ];
        }
        this._setMode('expanded');
        return true;
    }

    _releasePin() {
        if (!this._pinned)
            return false;
        this._pinned = false;
        for (const [obj, id] of this._pinIds ?? []) {
            try {
                obj.disconnect(id);
            } catch {}
        }
        this._pinIds = [];
        if (this._grab) {
            try {
                Main.popModal(this._grab);
            } catch (e) {
                logIsland.warn(`${C.LOG_PREFIX} [${this._id}] modal release failed`, e);
            }
            this._grab = null;
        }
        this._holds = Math.max(0, this._holds - 1);
        return true;
    }

    unpin() {
        if (!this._releasePin())
            return;
        if (this._holds === 0 && !this.actor.hover && this._mode === 'expanded')
            this._collapseTimer.schedule(Math.max(this._cfg.leaveDelay, 120), () => this._maybeCollapse());
    }

    togglePin() {
        if (this._pinned) {
            this.unpin();
            this._maybeCollapse();   // close right away on the second press
        } else {
            this.pin();
        }
    }

    _maybeCollapse() {
        if (this._holds > 0 || this.actor.hover)
            return;
        if (!this._showWaiting())
            this._setMode('compact');
    }

    _onMenuToggled(open) {
        if (open) {
            this._hoverTimer.clear();
            this._collapseAll();
        }
    }

    _onAutoCollapse() {
        // Never collapse from under the pointer; check again later.
        if (this.actor.hover || this._holds > 0) {
            this._autoTimer.schedule(this._cfg.autoCollapse, () => this._onAutoCollapse());
            return;
        }
        if (!this._showWaiting())
            this._setMode('compact');
    }

    /** Coalesce slot/panel changes into one placement per frame (T7). */
    _onSlotChanged() {
        if (!this._destroyed && !this._actorGone)
            this._slotTimer.schedule(0, () => this._place());
    }

    _place() {
        if (this._destroyed || this._actorGone)
            return;
        // Don't fight a running morph; its onComplete settles with fresh geometry.
        if (this._springTl) {
            this._refineSpringTarget();   // steer the running morph instead
            return;
        }
        if (this._resizeSoft && this._resizeCompact())
            return;
        this._settle();
    }

    /** Glide the closed pill to its new width. False if there is nothing to animate. */
    _resizeCompact() {
        const f = this._frame();
        if (!f || !this._hb || this._mode !== 'compact' || this._phase !== 'closed')
            return false;
        const from = {x: this._hb.x + this._bg.x, y: this._hb.y + this._bg.y, w: this._bg.width, h: this._bg.height};
        const rects = this._computeRects(f), to = rects.compact;
        if (from.w === to.w)
            return false;   // not measured yet: keep waiting for the change
        this._resizeSoft = false;
        if (!this.actor.mapped || !St.Settings.get().enable_animations)
            return false;
        this._rects = rects;
        this._resizing = true;
        this._setHitbox(this._hitboxFor([from, to], f));
        this._bg.set_position(from.x - this._hb.x, from.y - this._hb.y);
        this._followResize();
        this._springTo(from, to, false, C.PILL_RESIZE_MS, 'compact', true);
        return true;
    }

    /** The clock keeps its place at the pill's left edge, the drops at its right edge. */
    _followResize() {
        const r = this._rects?.compact;
        if (this._resizing && r && this._hb)
            this._compactBox.translation_x = this._bg.x - (r.x - this._hb.x);
        this._placeDrops();
    }

    _endResize() {
        if (!this._resizing)
            return;
        this._resizing = false;
        this._compactBox.translation_x = 0;
    }

    _requestExpandedRelayout() {
        if (!this._destroyed && this._mode === 'expanded')
            this._expandedTimer.schedule(16, () => this._setMode('expanded'));
    }

    /** Modules call this (via ctx) when their compact content changed size. */
    _requestRelayout(shrink = false) {
        if (!this._destroyed) {
            this._relayoutTimer.schedule(50, () => {
                if (shrink) {
                    this._compactW = 0;   // grow-only islands may shrink after a removal
                    this._compactRow.queue_relayout();   // hidden (island open): it would answer with its old width
                }
                if (this._syncCompactWidth())
                    this._onSlotChanged();
            });
        }
    }

    // ------------------------------------------------------------ geometry

    /** Updates the compact width (and the panel slot); returns true if it changed. */
    _syncCompactWidth() {
        const [, natural] = this._compactRow.get_preferred_width(-1);
        let w = Math.max(C.COMPACT_MIN_W, Math.ceil((natural + C.BORDER) / 2) * 2);
        if (this._growOnly)
            w = Math.max(w, this._compactW);
        const changed = w !== this._compactW;
        this._compactW = w;
        this._reserveSlot();
        return changed;
    }

    /** Room for the pill, and for the drops on BOTH sides: the clock stays in the middle. */
    _reserveSlot() {
        this._slot?.reserve(this._compactW + C.SLOT_MARGIN + 2 * this._dropsW);
    }

    _frame() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return null;
        const anchor = this._slot.anchor();
        if (anchor) {
            // Inside the panel, exactly where the original button was.
            return {
                monitor,
                anchorX: this._align === 'end'
                    ? anchor.x + anchor.width - C.SLOT_MARGIN / 2
                    : this._align === 'start'
                        ? anchor.x + C.SLOT_MARGIN / 2
                        : anchor.centerX,
                outerTop: anchor.top,
                top: anchor.top + C.PANEL_INSET,
                compactH: Math.max(18, anchor.height - 2 * C.PANEL_INSET),
            };
        }
        // No slot (panel hidden / button removed): float at the top edge.
        return {
            monitor,
            anchorX: this._align === 'end'
                ? monitor.x + monitor.width - C.FLOAT_GAP
                : this._align === 'start'
                    ? monitor.x + C.FLOAT_GAP
                    : monitor.x + monitor.width / 2,
            outerTop: monitor.y,
            top: monitor.y + C.FLOAT_GAP,
            compactH: C.FLOAT_H,
        };
    }

    /** Open rect of a side island: flush with the top and the outer screen edge. */
    _stuckRectAt(w, h, f) {
        const pad = Math.round(f.top - f.outerTop);   // extra height above; the content stays put
        const x = this._align === 'end' ? f.monitor.x + f.monitor.width - w : f.monitor.x;
        return {x: Math.round(x), y: Math.round(f.outerTop), w: Math.round(w), h: Math.round(h) + pad, pad};
    }

    _rectAt(w, h, f) {
        let x = this._align === 'end' ? f.anchorX - w : this._align === 'start' ? f.anchorX : f.anchorX - w / 2;
        const minX = f.monitor.x + C.SCREEN_MARGIN;
        const maxX = f.monitor.x + f.monitor.width - w - C.SCREEN_MARGIN;
        x = Math.min(maxX, Math.max(minX, x));
        return {x: Math.round(x), y: Math.round(f.top), w: Math.round(w), h: Math.round(h)};
    }

    _naturalRect(inner, minW, f, stick = false) {
        const [, nw] = inner.get_preferred_width(-1);
        const [, nh] = inner.get_preferred_height(nw);
        const at = stick && this._align !== 'center' ? this._stuckRectAt : this._rectAt;
        return at.call(this, Math.max(minW, Math.ceil(nw) + C.BORDER),
            Math.max(f.compactH, Math.ceil(nh) + C.BORDER), f);
    }

    _computeRects(f) {
        const rects = {compact: this._rectAt(this._compactW, f.compactH, f)};
        rects.expanded = this._naturalRect(this._expandedInner, C.EXPANDED_MIN_W, f, true);
        if (this._activity)
            rects.activity = this._naturalRect(this._activityInner, C.ACTIVITY_MIN_W, f);
        return rects;
    }

    /** Hit box = union of pills + the gap above (up to the panel edge) + side slack. */
    _hitboxFor(rects, f) {
        // An open pill keeps hover a few px outside its edge (hysteresis), the compact one does not.
        const open = rects.some(r => r.h > f.compactH + 2 || r.w > this._compactW + 2);
        const side = open ? C.EXIT_SLACK : C.HIT_SLACK_X;
        const minX = Math.min(...rects.map(r => r.x)) - side;
        const maxX = Math.max(...rects.map(r => r.x + r.w)) + side;
        const bottom = Math.max(...rects.map(r => r.y + r.h)) + (open ? C.EXIT_SLACK : 0);
        const y = Math.round(f.outerTop);
        // a pill stuck to the screen edge: no slack off screen
        const m = f.monitor;
        const x0 = Math.max(minX, m.x), x1 = Math.min(maxX, m.x + m.width);
        return {x: x0, y, w: x1 - x0, h: bottom - y};
    }

    _setHitbox(hb) {
        if (![hb.x, hb.y, hb.w, hb.h].every(Number.isFinite))
            return;   // never hand NaN to Clutter
        if (!sameRect(hb, this._hb)) {
            this._hb = hb;
            this.actor.set_position(hb.x, hb.y);
            this.actor.set_size(hb.w, hb.h);
            this._root.set_size(hb.w, hb.h);
            this._content.set_size(hb.w, hb.h);
        }
        // Content boxes sit at their final positions inside the hit box.
        for (const [mode, box] of [['compact', this._compactBox],
            ['expanded', this._expandedBox], ['activity', this._activityBox]]) {
            const r = this._rects[mode];
            if (!r)
                continue;
            // a stuck rect grew upwards by `pad`: its content keeps its place below
            const pad = r.pad ?? 0;
            box.set_position(r.x - hb.x, r.y + pad - hb.y);
            box.set_size(r.w, r.h - pad);
        }
        this._updateGlassGeometry();   // the pill's place on the stage moved with the hit box
        this._placeDrops();
    }

    /** Snap to the current mode's geometry (no animation). */
    _settle() {
        const f = this._frame();
        if (!f)
            return;
        this._rects = this._computeRects(f);
        const to = this._rects[this._mode] ?? this._rects.compact;
        if (![to.x, to.y, to.w, to.h].every(Number.isFinite))
            return;
        this._setHitbox(this._hitboxFor([to], f));
        if (!this._hb)
            return;   // _setHitbox refused non-finite geometry and there is no earlier one
        this._bg.set_position(to.x - this._hb.x, to.y - this._hb.y);
        this._bg.set_size(to.w, to.h);
        // T2: the shadow only exists while the pill is still.
        if (this._mode === 'compact')
            this._bg.remove_style_class_name('di-settled');
        else
            this._bg.add_style_class_name('di-settled');
    }

    /** Morph the pill to `mode`. */
    _setMode(mode, animate = true) {
        if (this._destroyed)
            return;
        const prev = this._mode;
        if (prev === mode && mode === 'compact')
            return;   // expanded / activity: same mode = re-measure (content changed size)
        const f = this._frame();
        if (!f)
            return;
        this._mode = mode;
        this._endResize();
        if (mode !== 'compact')
            this._staleHover = false;

        // Where the pill is right now (mid-animation values included).
        const from = this._hb
            ? {x: this._hb.x + this._bg.x, y: this._hb.y + this._bg.y, w: this._bg.width, h: this._bg.height}
            : null;
        this._rects = this._computeRects(f);
        const to = this._rects[mode];

        const growing = mode !== 'compact';
        const duration = growing ? this._cfg.expandMs : Math.min(C.COLLAPSE_MS, this._cfg.expandMs);
        const animating = animate && duration > 0 && from && !sameRect(from, to);

        this._bg.remove_all_transitions();
        this._bg.remove_style_class_name('di-settled');
        if (animating) {
            // Hit box covers start and end for the whole morph (also while closing: the
            // shell recomputes the input region once; _onHover ignores entries off the pill).
            this._setHitbox(this._hitboxFor([from, to], f));
            // same mode = re-measure (a drawer / sub-page changed the content size)
            this._springTo(from, to, growing, duration, mode, prev === mode);
        } else {
            this._stopSpring();
            this._settle();
        }
        if (mode === 'expanded')
            this._phase = prev === 'expanded' && this._phase === 'open' ? 'open' : animating ? 'opening' : 'open';
        else if (mode === 'compact')
            this._phase = animating ? 'closing' : 'closed';
        else
            this._phase = 'closed';   // activity
        this._syncGlass();
        this._syncDrops();

        // Cross-fade the content boxes (each already at its final place).
        for (const m of ['compact', 'expanded', 'activity']) {
            const box = this._boxFor(m);
            const show = m === mode;
            box.remove_all_transitions();
            if (!animate) {
                box.opacity = show ? 255 : 0;
                box.visible = show;
                if (m === 'expanded')
                    this._resetRows();
            } else if (show) {
                box.show();
                if (m === 'expanded' && prev !== mode)
                    this._staggerRows();
                box.ease({
                    opacity: 255,
                    // the delay lets the outgoing content leave first; a box that is
                    // already (partly) visible - quick hover out and in - must not stall
                    delay: prev === mode || box.opacity > 0 ? 0 : C.FADE_IN_DELAY_MS,
                    duration: C.FADE_IN_MS,
                    mode: C.EASE_FADE,
                });
            } else if (box.visible) {
                box.ease({
                    opacity: 0,
                    duration: C.FADE_OUT_MS,
                    mode: C.EASE_FADE,
                    onComplete: () => {
                        if (!this._destroyed && this._mode !== m) {
                            box.hide();
                            if (m === 'expanded')
                                this._resetRows();
                        }
                    },
                });
            }
        }

        if (prev === 'expanded' && mode !== 'expanded') {
            this._condenseReset();
            for (const m of this._modules) {
                try {
                    m.onHidden?.();
                } catch (e) {
                    logIsland.warn(`${C.LOG_PREFIX} [${this._id}] onHidden failed`, e);
                }
            }
        }
        if (mode === 'expanded' && prev !== 'expanded') {
            for (const m of this._modules) {
                try {
                    m.onShown?.();
                } catch (e) {
                    logIsland.warn(`${C.LOG_PREFIX} [${this._id}] onShown failed`, e);
                }
            }
        }
        if (mode === 'expanded' && prev !== 'expanded')
            this._openedAt = GLib.get_monotonic_time() / 1000;
        if (mode === 'expanded') {
            if (this._cfg.autoCollapse > 0)
                this._autoTimer.schedule(this._cfg.autoCollapse, () => this._onAutoCollapse());
            // T3: refresh after the morph, not during it. Only when the view
            // opens: a re-measure (prev === mode: search results, a list that
            // grew) must not restart the poll, or every content change would
            // trigger a full round of module ticks.
            if (prev !== 'expanded' && !this._ticking)
                this._pollTimer.schedule(animating ? duration : 0, () => this._tick());
        } else {
            this._autoTimer.clear();
            if (mode === 'compact')
                this._collapseTimer.clear();
        }
    }

    /**
     * Content of the expanded island glides in row by row (header, banner,
     * main, tiles) instead of appearing all at once.
     */
    _staggerRows() {
        let i = 0;
        for (const row of [this._headerRow, this._bannerRow, this._mainRow, this._tilesRow]) {
            if (!row?.visible)
                continue;
            row.remove_all_transitions();
            row.set({opacity: 0, translation_y: C.STAGGER_RISE});
            row.ease({
                opacity: 255,
                translation_y: 0,
                delay: C.FADE_IN_DELAY_MS + i * C.STAGGER_STEP_MS,
                duration: C.STAGGER_MS,
                mode: C.EASE_SLIDE,
            });
            i++;
        }
    }

    /** Undo the stagger state so rows are fully shown whenever the box is. */
    _resetRows() {
        for (const row of [this._headerRow, this._bannerRow, this._mainRow, this._tilesRow]) {
            if (!row)
                continue;
            row.remove_all_transitions();
            row.set({opacity: 255, translation_y: 0});
        }
    }

    // ------------------------------------------------------------ spring morph

    /**
     * Drive the pill with a damped spring (lib/spring.js). A morph that starts
     * while another is running keeps the pill's current speed, so quick
     * hover in/out turns around smoothly instead of jumping.
     */
    _springTo(from, to, growing, durationMs, mode, remeasure = false) {
        const g = this._springs ??= new SpringGroup(['x', 'y', 'w', 'h']);
        const bouncy = this._cfg.spring;
        // response ~ the configured duration; growing may bounce a little,
        // collapsing barely does (it should feel like it snaps shut).
        g.configure(durationMs / 1000 * (growing ? 1.0 : 0.9),
            growing ? (bouncy ? C.SPRING_DAMPING : 1) : (bouncy ? C.SPRING_DAMPING_COLLAPSE : 1));
        if (!this._springTl)
            g.reset(from);
        g.retarget(to);
        // The content blur belongs to opening / closing. A re-measure only resizes the pill:
        // blurring the content again made a click in the panel look like a reload. A morph
        // that is still running keeps the blur it started with.
        if (!remeasure) {
            this._blurTarget = this._cfg.morphBlur ? this._boxFor(mode) : null;
            this._blurT0 = GLib.get_monotonic_time();
            this._blurMs = Math.max(160, durationMs * C.MORPH_BLUR_SHARE);
            this._setupBlur();
        }

        if (this._springTl)
            return;
        let last = 0, n = 0;
        const tl = new Clutter.Timeline({actor: this._bg, duration: 60000});
        tl.connect('new-frame', (_t, msecs) => {
            if (this._destroyed || this._actorGone)
                return;
            const dt = Math.max(0, msecs - last) / 1000;
            last = msecs;
            const v = g.step(dt);
            const hb = this._hb;
            this._bg.set_position(v.x - hb.x, v.y - hb.y);
            this._bg.set_size(Math.max(1, v.w), Math.max(1, v.h));
            this._updateBlur();
            // content measured after the morph started (modules filling in
            // on show): follow the real size, keeping the current speed
            if (++n % 3 === 0 && this._refineSpringTarget())
                return;
            if (g.resting)
                this._finishSpring();
        });
        // the timeline's own end is only a safety net; resting ends it first
        tl.connect('completed', () => this._finishSpring());
        this._springTl = tl;
        tl.start();
    }

    /** Re-measure the target of a running morph. True if it moved. */
    _refineSpringTarget() {
        const g = this._springs;
        const f = this._frame();
        if (!g || !f || !this._springTl)
            return false;
        const rects = this._computeRects(f);
        const to = rects[this._mode];
        if (!to || ![to.x, to.y, to.w, to.h].every(Number.isFinite))
            return false;
        const t = g.targets();
        if (sameRect(to, {x: t.x, y: t.y, w: t.w, h: t.h}))
            return false;
        const v = g.values();
        this._rects = rects;
        this._setHitbox(this._hitboxFor([{x: v.x, y: v.y, w: v.w, h: v.h}, to], f));
        // The hit box (and with it the pill's parent) moved; the pill was placed for this
        // frame against the old one. Put it back where it is on screen, or it jumps sideways
        // for a frame while opening.
        const hb = this._hb;
        this._bg.set_position(v.x - hb.x, v.y - hb.y);
        if (this._resizing)
            this._followResize();   // the content box moved: hold the clock in this same frame
        this._updateGlassGeometry();
        g.retarget(to, true);
        return true;
    }

    _finishSpring() {
        if (!this._springTl)
            return;
        this._stopSpring();
        if (!this._destroyed && !this._actorGone)
            this._endResize();
        if (this._phase === 'opening')
            this._phase = 'open';
        else if (this._phase === 'closing')
            this._phase = 'closed';
        if (!this._destroyed && !this._actorGone) {
            this._settle();
            this._syncGlass();   // a finished close hands back to the CSS body
            this._syncDrops();
            this._blendGlass();  // the spring rested: the share follows the final height
        }
    }

    _stopSpring() {
        const tl = this._springTl;
        this._springTl = null;
        tl?.stop();
        this._clearBlur();
    }

    // iOS-like: content is blurred while the pill changes shape and sharpens
    // as it arrives; the outgoing content blurs away as it fades.
    _setupBlur() {
        if (!this._blurTarget) {
            this._clearBlur();
            return;
        }
        for (const m of ['compact', 'expanded', 'activity']) {
            const box = this._boxFor(m);
            if (!box.get_effect('di-blur'))
                box.add_effect_with_name('di-blur', new Shell.BlurEffect({mode: Shell.BlurMode.ACTOR, brightness: 1, radius: 0}));
        }
        this._updateBlur();
    }

    _updateBlur() {
        if (!this._blurTarget)
            return;
        // time-based: the spring covers most of the distance early, the
        // blur should still read as part of the motion
        const p = Math.max(0, Math.min(1, (GLib.get_monotonic_time() - this._blurT0) / 1000 / this._blurMs));
        for (const m of ['compact', 'expanded', 'activity']) {
            const box = this._boxFor(m);
            const fx = box.get_effect('di-blur');
            if (!fx)
                continue;
            const incoming = box === this._blurTarget;
            // ease-out on the way in: sharp well before the bounce settles
            const amount = incoming ? (1 - p) ** 1.6 : Math.min(1, p * 3);
            const r = Math.round(C.MORPH_BLUR * amount);
            if (fx.radius !== r)
                fx.radius = r;
        }
    }

    _clearBlur() {
        this._blurTarget = null;
        for (const m of ['compact', 'expanded', 'activity'])
            this._boxFor(m)?.remove_effect_by_name('di-blur');
    }

    /** Back to compact, dropping any activity. */
    _collapseAll(animate = true) {
        this._releasePin();
        this._waiting = null;
        if (this._activity)
            this._finishActivity();
        this._setMode('compact', animate);
    }

    // ------------------------------------------------------------ activities

    /**
     * Temporarily morph into a custom view (OSD, notification preview).
     * Same key while showing -> update in place, no new animation.
     * `wait` (optional): refused because of a higher priority activity or a pinned island ->
     * show it when that ends, if wait() is still true then. Only the latest one waits.
     * `waitOpen` (optional, with `wait`): also wait while the island is open.
     * @returns {boolean} false if not shown (hidden island, menu open, pinned, lower priority, waitOpen)
     */
    showActivity(key, spec, data, closing = false) {
        const {build, update, duration, priority = 0, onClick, onEnd, leaveMs} = spec;
        if (this._destroyed || this._actorGone || !this.actor.visible || this._slot.menuOpen)
            return false;
        const cur = this._activity;
        if (cur && cur.key === key) {
            cur.update?.(data);
            this._armActivityTimer(duration);
            this._setMode('activity');   // re-measures; animates only if the size changed
            return true;
        }
        // Pinned (search): taking over would close the view but keep its modal grab, and the
        // keyboard would stay dead for every window.
        const inUse = !!spec.waitOpen && !closing && this._mode === 'expanded';
        if (this._pinned || inUse || (cur && cur.priority > priority)) {
            if (spec.wait)
                this._waiting = [key, spec, data];
            return false;
        }
        if (cur)
            this._finishActivity();

        this._hoverTimer.clear();
        this._collapseTimer.clear();
        // Destroy the previous view BEFORE building the next one: modules keep
        // references to their view's widgets and clear them when it is
        // destroyed, which must not hit the new view.
        this._activityInner.get_child()?.destroy();
        this._activityInner.set_child(build());

        this._activity = {key, priority, update, onClick, onEnd, leaveMs};
        update?.(data);
        this._setMode('activity');
        this._armActivityTimer(duration);
        return true;
    }

    _armActivityTimer(duration) {
        if (this._activity)
            this._activity.duration = duration;
        if (this.actor.hover)
            this._activityTimer.clear();
        else
            this._activityTimer.schedule(duration, () => this.endActivity());
    }

    /** End the current activity (or only if it has `key`). */
    endActivity(keyOrAnimate = true) {
        const key = typeof keyOrAnimate === 'string' ? keyOrAnimate : null;
        if (!this._activity || (key && this._activity.key !== key))
            return;
        this._finishActivity();
        if (this._showWaiting())
            return;
        const back = this.actor.hover && this._cfg.expandOnHover && !this._slot.menuOpen
            ? 'expanded' : 'compact';
        this._setMode(back);
    }

    /** Show the activity that had to wait, if it still wants to. */
    _showWaiting() {
        const next = this._waiting;
        this._waiting = null;
        return !!next?.[1].wait() && this.showActivity(...next, true);
    }

    get activityKey() {
        return this._activity?.key ?? null;
    }

    _finishActivity() {
        const a = this._activity;
        this._activity = null;
        this._activityTimer.clear();
        this.setFill(null);
        try {
            a?.onEnd?.();
        } catch (e) {
            logIsland.warn(`${C.LOG_PREFIX} [${this._id}] activity onEnd failed`, e);
        }
    }

    // ------------------------------------------------------------ modules / polling

    async _initModules(p) {
        const ctx = {
            cancellable: this._cancellable,
            config: this._cfg,
            panelSlot: this._slot,
            requestRelayout: shrink => this._requestRelayout(shrink),
            // temporary view in the island (track change popup)
            showActivity: (key, spec, data) => this.showActivity(key, spec, data),
            endActivity: key => this.endActivity(key),
            // panel content changed size (lists, sub-pages): re-measure + morph
            requestExpandedRelayout: () => this._requestExpandedRelayout(),
            services: this._services,
            isExpanded: () => this._mode === 'expanded',
            history: this._history,
            setAccentBorder: c => this.setAccentBorder(c),
            setBodyTint: t => this.setBodyTint(t),
            holdOpen: on => this._hold(on),
            collapse: () => {
                const next = this._waiting;   // _collapseAll() drops it
                this._collapseAll();
                this._waiting = next;
                this._showWaiting();
            },
            // a module takes the whole expanded view (Wi-Fi / Bluetooth pages):
            // every other module's expanded content is hidden until focus(null)
            focus: m => this._focusModule(m),
            // opacity (0-255) of every other module's expanded content, to fade it around focus()
            dimOthers: (m, opacity) => this._dimOthers(m, opacity),
            // layer behind the expanded content, for actors that must not affect its size
            backdrop: this._backdrop,
            // shrink the main row (calendar, notification list) to one line each so a module
            // below can grow up into the room; returns the px freed (0: nothing to shrink)
            condenseMain: (on, grow) => this._condenseMain(on, grow),
            // Quick Settings pages (tabs): modules register them, the tab bar draws them
            pages: this._pages = new PageRegistry(),
        };

        // fixed modules + every configurable module referenced by the settings,
        // once each (unknown ids from the settings are ignored with a warning).
        const ids = [...new Set([...p.expandedIds, ...p.compactIds])].filter(id => {
            if (p.registry[id])
                return true;
            logIsland.warn(`${C.LOG_PREFIX} [${this._id}] unknown module "${id}" in settings`);
            return false;
        });
        const entries = [
            ...p.fixed.map(M => ({M, fixed: true})),
            ...ids.map(id => ({M: p.registry[id], fixed: false})),
        ];
        // one module whose constructor throws must not take the others down
        const all = [];
        for (const e of entries) {
            try {
                all.push({...e, m: new e.M(ctx)});
            } catch (err) {
                logIsland.warn(`${C.LOG_PREFIX} [${this._id}] module ${e.M.id} could not start: ${err}`);
            }
        }
        this._modules = all.map(e => e.m);   // so destroy() reaches them even mid-init

        const results = await Promise.allSettled(all.map(e => e.m.init()));
        if (this._destroyed)
            return;

        const usable = [];
        results.forEach((r, i) => {
            const {m} = all[i];
            if (r.status === 'rejected') {
                if (!isCancelled(r.reason))
                    logIsland.warn(`${C.LOG_PREFIX} [${this._id}] module ${m.constructor.id} disabled: ${r.reason}`);
                m.destroy();
            } else if (!m.available) {
                m.destroy();
            } else {
                usable.push(all[i]);
            }
        });
        this._modules = usable.map(e => e.m);

        this._placeholder.destroy();
        this._placeholder = null;

        const compactSet = new Set();
        const byId = new Map(usable.filter(e => !e.fixed).map(e => [e.m.constructor.id, e.m]));
        // Header + compact + tiles of the fixed modules come first.
        for (const {m, fixed} of usable) {
            if (!fixed)
                continue;
            const header = m.buildHeader();
            if (header) {
                this._headerRow.add_child(header);
                this._headerRow.show();
            }
            const compact = m.buildCompact();
            if (compact) {
                this._compactRow.add_child(compact);
                compactSet.add(m);
            }
            const tile = m.buildExpanded();
            if (tile) {
                const slot = m.constructor.slot;
                const row = slot === 'banner' ? this._bannerRow : slot === 'main' ? this._mainRow : this._tilesRow;
                this._expandedActors.set(m, tile);
                row.add_child(tile);
                row.show();
            }
        }
        // Then the configurable ones, each list in its own configured order.
        for (const id of p.compactIds) {
            const m = byId.get(id);
            const compact = m?.buildCompact();
            if (compact) {
                this._compactRow.add_child(compact);
                compactSet.add(m);
            }
        }
        for (const id of p.expandedIds) {
            const m = byId.get(id);
            const actor = m?.buildExpanded();
            if (!actor)
                continue;
            // 'main' modules (calendar, notification list, QS controls) go in
            // the main row; small metric tiles in the tiles row below it.
            const slot = m.constructor.slot;
            const row = slot === 'banner' ? this._bannerRow : slot === 'main' ? this._mainRow : this._tilesRow;
            this._expandedActors.set(m, actor);
            row.add_child(actor);
            row.show();   // an empty row has no size; modules hide their own actor
        }
        this._compactModules = this._modules.filter(m => compactSet.has(m));

        this._syncCompactWidth();
        this._settle();
        this._kickPoll();
    }

    /**
     * Shrink the 'main' modules (calendar, notification list) to one line each, or bring
     * them back. `grow` (optional) is an actor below that takes the freed room: its height
     * eases from 0 to the freed px while the main row eases down, with the same duration
     * and curve, so the island keeps its height on every frame. The content of the main
     * tiles fades out, switches (setCondensed) and fades back in meanwhile. Opening again
     * while closing (or the other way round) carries on from where the heights are.
     * @returns {number} px freed (0: nothing to shrink, `grow` is left alone)
     */
    _condenseMain(on, grow = null) {
        if (this._destroyed || !this._mainRow)
            return 0;
        const st = this._condensed;
        if (!on) {
            if (st?.on) {
                st.on = false;
                this._morphMain(st);
            }
            return 0;
        }
        if (st?.on)
            return st.freed;
        let next = st;   // still closing: same sizes
        if (!next) {
            const mains = this._mainTiles();
            if (this._mainVertical || !this._mainRow.visible || !mains.length || !this._mainRow.mapped)
                return 0;
            const fullH = this._mainRow.height, width = this._mainRow.width;
            // the short versions' height, measured without showing them
            this._setMainCondensed(mains, true);
            const [, natH] = this._mainRow.get_preferred_height(width);
            this._setMainCondensed(mains, false);
            const freed = Math.max(0, Math.floor(fullH - natH));
            if (!freed)
                return 0;
            // keep every tile's width: the short versions must not narrow the island
            for (const [, actor] of mains) {
                actor.width = actor.width;
                actor.clip_to_allocation = true;
            }
            next = {fullH, natH: fullH - freed, freed, gen: 0};
        }
        next.on = true;
        next.grow = grow;
        this._condensed = next;
        this._morphMain(next);
        return next.freed;
    }

    _mainTiles() {
        return [...this._expandedActors].filter(([m]) => m.constructor.slot === 'main');
    }

    _setMainCondensed(mains, on) {
        for (const [m] of mains) {
            try {
                m.setCondensed?.(on);
            } catch (e) {
                logIsland.warn(`${C.LOG_PREFIX} [${this._id}] setCondensed failed`, e);
            }
        }
    }

    _morphMain(st) {
        const gen = ++st.gen;
        const on = st.on;
        const row = this._mainRow, grow = st.grow;
        const mains = this._mainTiles();
        const live = () => !this._destroyed && this._condensed === st && st.gen === gen;
        // heights: main row down, grow actor up (or back), from wherever they are now
        const slide = {duration: C.SLIDE_IN_MS, mode: C.EASE_SLIDE};
        row.remove_transition('height');
        row.height = row.height;
        row.ease({height: on ? st.natH : st.fullH, ...slide, onComplete: () => {
            if (!live())
                return;
            if (!on)
                this._condenseReset();
            else
                this._requestExpandedRelayout();
        }});
        if (grow) {
            grow.remove_transition('height');
            grow.height = Math.max(0, grow.visible ? grow.height : 0);
            grow.show();
            grow.ease({height: on ? st.freed : 0, ...slide});
        }
        // content: fade out, switch, fade in
        for (const [m, actor] of mains) {
            actor.remove_transition('opacity');
            actor.ease({opacity: 0, duration: C.FADE_OUT_MS, mode: C.EASE_FADE, onComplete: () => {
                if (!live())
                    return;
                this._setMainCondensed([[m]], on);
                actor.ease({opacity: 255, duration: C.FADE_IN_MS, mode: C.EASE_FADE});
            }});
        }
    }

    /** Back to the full main row at once (closing finished, or the island closed). */
    _condenseReset() {
        const st = this._condensed;
        if (!st)
            return;
        st.gen++;
        this._condensed = null;
        this._mainRow.remove_transition('height');
        this._mainRow.height = -1;
        const mains = this._mainTiles();
        this._setMainCondensed(mains, false);
        for (const [, actor] of mains) {
            actor.remove_transition('opacity');
            actor.opacity = 255;
            actor.width = -1;
            actor.clip_to_allocation = false;
        }
        if (st.grow) {
            st.grow.remove_transition('height');
            st.grow.hide();
            st.grow.height = -1;
        }
        this._requestExpandedRelayout();
    }

    _focusModule(module) {
        if (this._destroyed)
            return;
        if (module) {
            this._focusHidden ??= new Map();
            for (const [m, actor] of this._expandedActors) {
                if (m === module || this._focusHidden.has(actor))
                    continue;
                this._focusHidden.set(actor, actor.visible);
                actor.hide();
            }
            // header (big clock) and tiles hide too, for a clean page
            for (const row of [this._headerRow, this._tilesRow]) {
                if (!this._focusHidden.has(row)) {
                    this._focusHidden.set(row, row.visible);
                    row.hide();
                }
            }
        } else if (this._focusHidden) {
            for (const [actor, was] of this._focusHidden) {
                try {
                    actor.visible = was;
                } catch {}   // destroyed meanwhile
            }
            this._focusHidden = null;
        }
        this._requestExpandedRelayout();
    }

    _dimOthers(module, opacity) {
        for (const [m, actor] of this._expandedActors) {
            if (m !== module)
                actor.opacity = opacity;
        }
    }

    /** Run a tick now unless one is already running. */
    _kickPoll() {
        if (!this._destroyed && !this._ticking)
            this._pollTimer.schedule(0, () => this._tick());
    }

    async _tick() {
        if (this._destroyed || this._actorGone || this._ticking)
            return;
        this._ticking = true;
        try {
            // T5: while compact only the modules visible in the pill are refreshed.
            const targets = this._mode === 'expanded'
                ? this._modules
                : [...new Set([...this._compactModules, ...this._modules.filter(m => m.constructor.background)])];
            if (this.actor.visible && targets.length) {
                const results = await Promise.allSettled(targets.map(m => m.tick()));
                if (this._destroyed || this._actorGone)   // the shell may have stopped meanwhile
                    return;
                results.forEach((r, i) => {
                    const id = targets[i]?.constructor.id;
                    if (r.status === 'rejected' && !isCancelled(r.reason) && !this._failed.has(id)) {
                        this._failed.add(id);   // report once, keep trying silently
                        logIsland.warn(`${C.LOG_PREFIX} [${this._id}] module ${id} tick failed: ${r.reason}`);
                    }
                });
                // Content got wider/narrower: resize pill + panel slot.
                if (this._syncCompactWidth() && this._mode === 'compact')
                    this._onSlotChanged();
            }
        } finally {
            this._ticking = false;
        }
        // Self-scheduling: the next tick starts only after this one finished.
        if (!this._destroyed) {
            this._pollTimer.schedule(
                this._mode === 'expanded' ? this._cfg.pollExpanded : this._cfg.pollCompact,
                () => this._tick(), true);
        }
    }

    // ------------------------------------------------------------ teardown

    destroy() {
        if (this._destroyed)
            return;
        this._destroyed = true;
        this._tintTl?.stop();
        this._tintTl = null;
        this._releasePin();
        this._activity = this._waiting = null;

        for (const m of this._modules) {
            try {
                m.destroy();
            } catch (e) {
                logIsland.warn(`${C.LOG_PREFIX} [${this._id}] module destroy failed`, e);
            }
        }
        this._modules = [];
        this._pages?.destroy();
        this._pages = null;
        this._expandedActors.clear();
        this._focusHidden = null;
        this._compactModules = [];
        this._history.clear();

        // Disconnect signals, clear timers, cancel in-flight I/O.
        this._d.dispose();
        this._d = null;

        // Give the panel its button back (opacity + natural width).
        this._slot.destroy();
        this._slot = null;

        this._stopSpring();
        this._removeOutline();
        this._fill?.destroy();
        this._fill = null;
        this._drops?.destroy();
        this._drops = null;
        this._glass?.destroy();
        this._glass = null;
        this._bg.remove_all_transitions();
        this.actor.remove_all_transitions();
        Main.layoutManager.removeChrome(this.actor);
        this.actor.destroy();   // destroys all child actors too

        this.actor = null;
        this._root = this._bg = this._content = this._rim = this._shadow = null;
        this._compactBox = this._compactRow = this._placeholder = null;
        this._expandedBox = this._backdrop = this._expandedInner = this._headerRow = this._tilesRow = this._mainRow = this._bannerRow = null;
        this._activityButton = null;
        this._activityBox = this._activityInner = null;
        this._cancellable = null;
        this._hoverTimer = this._collapseTimer = this._autoTimer = null;
        this._pollTimer = this._relayoutTimer = this._expandedTimer = this._slotTimer = this._activityTimer = null;
    }
}
