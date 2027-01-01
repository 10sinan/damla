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
//     ├ hang     shoulders and bottom light of the closed pill, which hangs from the screen edge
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
import {hangingPoints, perimeterLength, perimeterPoints, waveOffset} from './wave.js';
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

const OUTLINE_MARGIN = C.SHOULDER + 9;   // px around the pill for the wavy line + glow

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
        // Setting auto-hide: how much of the closed pill is out. It goes through 'drop' both ways
        // (_syncStage). Any other mode counts as 'shown'.
        this._wantHidden = !!p.config.autoHide;   // what EdgeReveal asked for, kept until it can be done
        this._stage = this._wantHidden ? 'hidden' : 'shown';   // 'hidden' | 'drop' | 'shown'
        this._staging = false;             // the running spring is such a move (_springStage)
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
        this._setStage(this._stage);
        this._showCompactBox(this._stage === 'shown', false);
        this._settle();
        if (p.animateIn && this._stage === 'shown')
            this._appear();
        else
            this.actor.opacity = 255;

        this._initModules(p).catch(e => {
            if (!isCancelled(e))
                logIsland.error(`${C.LOG_PREFIX} [${this._id}] module init failed`, e);
        });
    }

    get id() {
        return this._id;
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

    /** Stage rectangle of the closed pill, also while it is hidden. */
    get compactRect() {
        return this._rects?.compact ?? null;
    }

    get visible() {
        return !this._destroyed && !this._actorGone && this.actor.visible;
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
        this._glass = null;
        if (this._cfg.liquidGlass) {
            // refracted backdrop of the open island (lib/glass.js); hidden while compact
            this._glass = new LiquidGlass(this._cfg.glass);
            this._root.add_child(this._glass.actor);
        }
        this._root.add_child(this._bg);
        // Hanging from the screen edge: two concave shoulders beside the body, and a light along
        // its bottom. Small surfaces of their own, they are painted on every frame of a morph.
        const area = paint => {
            const a = new St.DrawingArea({reactive: false});
            a.connect('repaint', () => paint(a));
            this._root.add_child(a);
            return a;
        };
        this._shoulders = [area(a => this._paintShoulder(a, false)), area(a => this._paintShoulder(a, true))];
        this._light = area(a => this._paintLight(a));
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
            this._syncStage(false);
        });
    }

    _onBgChanged() {
        const bg = this._bg, w = bg.width, h = bg.height, hangs = !!this._hangs;
        // T8: never let the radius exceed half the height (or width), at any frame.
        const r = Math.max(0, Math.min(C.EXPANDED_RADIUS, Math.floor(h / 2), Math.floor(w / 2)));
        const radius = hangs ? [0, 0, r, r] : [r, r, r, r];
        const open = this._openShare();
        if (!sameRadius(radius, this._radius) || hangs !== this._hung || open !== this._open) {
            this._radius = radius;
            this._hung = hangs;
            this._open = open;
            this._applyBgStyle();
        }
        const s = this._shoulder = hangs ? Math.round(Math.min(C.SHOULDER, 0.4 * h)) : 0;   // whole: see _putPill
        const areas = [[this._shoulders[0], bg.x - s, bg.y, s, s], [this._shoulders[1], bg.x + w, bg.y, s, s],
            [this._light, bg.x, bg.y + h - r, w, r]];
        for (const [a, x, y, aw, ah] of areas) {
            a.visible = hangs && h >= 2;   // a hidden pill leaves nothing at the edge
            a.set_position(x, y);
            a.set_size(Math.max(1, aw), Math.max(1, ah));
            a.queue_repaint();   // the same size, but the colours follow the body's height
        }
        // Clip content to the pill: paint-only, no relayout.
        this._content.set_clip(bg.x, bg.y, w, h);
        this._placeFill();
        this._updateGlassGeometry();
        this._blendGlass();
        if (this._resizing)
            this._followResize();
        if (this._outline) {
            const m = OUTLINE_MARGIN;
            this._outline.set_position(bg.x - m, bg.y - m);
            this._outline.set_size(Math.max(1, w + 2 * m), Math.max(1, h + 2 * m));
        }
    }

    /** 0: as high as the closed pill .. 1: GLASS_BLEND_PX higher. The open look comes with it. */
    _openShare() {
        const h0 = this._rects?.compact?.h ?? this._bg.height;
        const t = Math.max(0, Math.min(1, (this._bg.height - h0) / C.GLASS_BLEND_PX));
        return t * t * (3 - 2 * t);
    }

    /** A concave shoulder that runs into the screen edge, in the colour the body has beside it. */
    _paintShoulder(area, right) {
        const p = this._paint, s = this._shoulder;
        if (!p || !(s > 0) || !this._bg)
            return;
        const cr = area.get_context();
        try {
            const stop = (g, at, c, a) => g.addColorStopRGBA(at, c.r / 255, c.g / 255, c.b / 255, a);
            const g = new Cairo.LinearGradient(0, 0, 0, this._bg.height);
            stop(g, 0, ...(p.horizontal && right ? [p.b, p.bAlpha] : [p.a, p.aAlpha]));
            stop(g, 1, ...(p.horizontal && !right ? [p.a, p.aAlpha] : [p.b, p.bAlpha]));
            cr.setSource(g);
            if (right) {
                cr.moveTo(s, 0);
                cr.arcNegative(s, s, s, -Math.PI / 2, -Math.PI);
                cr.lineTo(0, 0);
            } else {
                cr.moveTo(0, 0);
                cr.arc(0, s, s, -Math.PI / 2, 0);
                cr.lineTo(s, 0);
            }
            cr.closePath();
            cr.fill();
        } finally {
            cr.$dispose();
        }
    }

    /** The light along the bottom edge; a hanging island has no other outline. */
    _paintLight(area) {
        const r = this._radius?.[2] ?? 0, w = this._bg?.width ?? 0;
        if (!this._paint || r < 2)
            return;
        const cr = area.get_context();
        try {
            const {glow} = this._paint, light = new Cairo.LinearGradient(0, 0, 0, r);
            const a = C.HANG_GLOW * (this.actor?.hover ? C.HANG_GLOW_HOVER : 1);
            light.addColorStopRGBA(0, glow.r / 255, glow.g / 255, glow.b / 255, 0);
            light.addColorStopRGBA(1, glow.r / 255, glow.g / 255, glow.b / 255, a);
            cr.setSource(light);
            cr.setLineWidth(1.2);
            cr.arcNegative(r, 0, r - 0.6, Math.PI, Math.PI / 2);
            cr.arcNegative(w - r, 0, r - 0.6, Math.PI / 2, 0);
            cr.stroke();
        } finally {
            cr.$dispose();
        }
    }

    _radiusCss() {
        const r = (this._radius ?? [0, 0, 0, 0]).map(v => Math.max(0, v));
        return `border-radius: ${r[0]}px ${r[1]}px ${r[2]}px ${r[3]}px;`;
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
        this._root.insert_child_above(area, this._light);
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
        this._root.insert_child_below(this._fill.actor, this._light);   // above the shoulders: it fills them too
        this._placeFill();
        this._fill.show();
    }

    _placeFill() {
        const bg = this._bg;
        this._fill?.setGeometry(bg.x, bg.y, bg.width, bg.height, this._radius ?? [0, 0, 0, 0], this._shoulder ?? 0);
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
            this._drops = new DropLayer(() => this._onDropsRest(), this._dropsFit());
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
        this._drops?.setShown(this._dropsFit());
    }

    /** Is there a closed pill for the drops to hang beside? */
    _dropsFit() {
        return this._mode === 'compact' && this._phase !== 'closing' && this._stage === 'shown';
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
            stageX: this._hb.x + bg.x, stageY: this._hb.y + bg.y, shoulder: this._shoulder ?? 0,
        });
    }

    _paintOutline() {
        const o = this._outlineFx, area = this._outline;
        if (!o || !area)
            return;
        const cr = area.get_context();
        try {
            const m = OUTLINE_MARGIN;
            const w = this._bg.width, h = this._bg.height, rad = Math.max(0, this._radius?.[2] ?? 0);
            const s = this._shoulder ?? 0;   // hanging: an open line, nothing along the screen edge
            const pts = s > 0 ? hangingPoints(w, h, rad, s, 3) : perimeterPoints(w, h, rad, 3);
            if (pts.length < 8)
                return;
            const total = s > 0 ? pts[pts.length - 1].s : perimeterLength(w, h, rad);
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
                if (s <= 0)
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

    /**
     * The body, one look for the closed pill and the open island: dark at the screen edge,
     * clearer and lit towards the bottom (album colours run sideways, evenly). glass-strength
     * sets how see-through it is, 0 = solid. With liquid glass the closed pill always has the
     * default look, and the open island cross-fades to the shader (_blendGlass), which gets
     * the same colours.
     */
    _applyBgStyle() {
        if (!this._bg || this._actorGone)   // a colour may still fade in while the shell stops
            return;
        const t = this._cfg.theme, bt = this._bodyTint, open = this._open ?? 0, hover = !!this.actor?.hover;
        const white = {r: 255, g: 255, b: 255};
        const strength = this._cfg.liquidGlass ? C.HANG_STRENGTH : this._cfg.glassStrength ?? 0;
        const k = Math.max(0, Math.min(100, strength)) / C.HANG_STRENGTH;
        const clear = a => 1 - (1 - a) * k;
        const lerp = (a, b) => a + (b - a) * open;
        const rgba = (c, a) => `rgba(${c.r}, ${c.g}, ${c.b}, ${a.toFixed(3)})`;
        const base = bt ? bt.a : hexToRgb(t.bg);
        const a = clear(C.HANG_TOP_ALPHA), b = clear(lerp(C.HANG_BOTTOM_ALPHA, C.OPEN_BOTTOM_ALPHA));
        // the album colour (while music plays) wins over the theme's outline; a css rgba() string
        const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(this._borderColor ?? '');
        const p = this._paint = {
            a: base, aAlpha: bt ? (a + b) / 2 : a,
            b: bt ? bt.b : mix(base, white, lerp(C.HANG_BOTTOM_LIGHT, C.OPEN_BOTTOM_LIGHT) * Math.min(1, k)),
            bAlpha: bt ? (a + b) / 2 : b,
            horizontal: !!bt,
            glow: m ? mix(white, {r: +m[1], g: +m[2], b: +m[3]}, 0.6) : white,
        };
        for (const area of [...this._shoulders, this._light])
            area.queue_repaint();
        if (this._glass?.active)
            this._applyOpenGlassStyle(base, p.glow, hover);
        let border = 'border-width: 0;';
        if (!this._hangs) {   // floating: a thin edge all around, lit when the body is see-through
            const edge = this._borderColor ?? (k > 0
                ? rgba(white, (hover ? 0.42 : 0.30) * (0.4 + 0.006 * Math.min(100, strength)))
                : hover ? t.edgeHover : t.edge);
            border = `border-color: ${edge};`;
        }
        // set_style() restyles the actor even when the string did not change;
        // during a colour glide most frames round to the same colours.
        const style = `${this._radiusCss()} background-color: ${rgba(base, p.aAlpha)}; ` +
            `background-gradient-direction: ${bt ? 'horizontal' : 'vertical'}; background-gradient-start: ${rgba(p.a, p.aAlpha)}; ` +
            `background-gradient-end: ${rgba(p.b, p.bAlpha)}; ${border}`;
        if (style !== this._bgStyle) {
            this._bgStyle = style;
            this._bg.set_style(style);
        }
    }

    /** Open island with liquid glass: the shader paints body, tint and light in the body's colours. */
    _applyOpenGlassStyle(base, light, hover) {
        const A = this._glass.tint;
        const v = (c, a) => [c.r / 255, c.g / 255, c.b / 255, a];
        const bt = this._bodyTint;
        this._glass.setStyle({
            a: v(base, bt ? A : Math.min(1, A + 0.08)),
            b: bt ? v(bt.b, A) : v(mix(base, {r: 255, g: 255, b: 255}, C.HANG_BOTTOM_LIGHT), A),
            horizontal: !!bt,
            rim: [light.r / 255, light.g / 255, light.b / 255],
            hover,
        });
    }

    /**
     * Cross-fade between the closed CSS body and the refracted glass. Switching at once
     * popped: at panel height the glass bends the wallpaper below the panel into the pill's
     * lower edge. The share follows the pill's height above its closed height (_openShare),
     * while morphing and at rest alike: a thin activity (volume OSD, a pill hardly taller than
     * closed) stays CSS. Going all glass once the morph rested popped in a sliver of glass
     * whose rim bent the panel's lower edge into it, and popped back when the activity ended.
     */
    _blendGlass() {
        const g = this._glass, bg = this._bg;
        if (!bg)
            return;
        const glass = g?.active ? Math.round(255 * this._openShare()) : 0;
        const css = bg.height < 2 ? 0 : 255 - glass;   // a hidden pill leaves no line at the edge
        if (g && g.actor.opacity !== glass)
            g.actor.opacity = glass;
        for (const a of [bg, ...this._shoulders, this._light]) {
            if (a.opacity !== css)
                a.opacity = css;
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
        this._applyBgStyle();   // the light along the bottom brightens on hover
        this._syncStage();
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
        if (this._stage !== 'shown')
            return;   // the pill comes out first (_nextStage)
        // Still big from a collapse that has not finished: reopen at once (the spring keeps
        // its speed). From rest, wait a moment so that a pointer only passing by does nothing.
        const delay = this._phase === 'closing' ? this._cfg.hoverDelay : Math.max(this._cfg.hoverDelay, C.HOVER_INTENT_MS);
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
        this._glass?.configure(glass);
        this._bgStyle = null;
        this._applyBgStyle();
    }

    /**
     * Setting auto-hide (lib/edgeReveal.js): pull the closed pill into the screen edge, or let
     * it drop out. The island stays there and `visible` all the time: volume, notifications and
     * shortcuts use it as ever, from the edge and back.
     */
    setHidden(hidden) {
        this._wantHidden = hidden;
        this._syncStage();
    }

    _hides() {
        return this._wantHidden && this._mode === 'compact' && !this.actor.hover && !this._slot.menuOpen;
    }

    _setStage(stage) {
        this._stage = stage;
        // Lokscrn starts its animation from the actor with this class: not while there is no pill
        if (stage === 'hidden')
            this._bg.remove_style_class_name(`di-island-${this._id}`);
        else
            this._bg.add_style_class_name(`di-island-${this._id}`);
        // setting hide-panel: a window's title bar is there, not the panel
        Shell.util_set_hidden_from_pick(this.actor, stage === 'hidden' && this._cfg.hidePanel);
        this._syncDrops();
    }

    /** Hide the closed pill or let it out, whichever is right now. */
    _syncStage(animate = true) {
        if (this._destroyed || this._actorGone || this._mode !== 'compact')
            return;
        const hide = this._hides(), goal = hide ? 'hidden' : 'shown';
        // no frame: no monitor at the moment, nowhere to move
        if (!animate || !this.actor.mapped || !this._frame() || !(this._cfg.expandMs > 0) ||
            !St.Settings.get().enable_animations) {
            if (this._stage === goal && (animate || !this._springTl))
                return;
            this._setStage(goal);
            this._showCompactBox(!hide, false);
            if (this._springTl)
                this._finishSpring();
            else
                this._settle();
            return;
        }
        if (this._stage === goal || this._stage === 'drop')
            return;   // a drop on its way looks again when it gets there
        if (this._phase === 'closing') {   // still big from being open: no drop
            this._setStage(goal);
            this._showCompactBox(!hide);
            this._refineSpringTarget();
            return;
        }
        this._endResize();
        this._setStage('drop');
        this._compactBox.remove_all_transitions();   // from here its opacity follows the width (_putPill)
        if (!hide) {
            // it may have changed while nobody saw it: measure again
            this._compactBox.show();
            this._compactRow.queue_relayout();
            this._compactW = 0;
            this._syncCompactWidth();
        }
        this._springStage(!hide, C.DROP_MS);
    }

    /** The drop is out: it spreads into the pill, or goes into the edge. */
    _nextStage() {
        const hide = this._hides();
        this._setStage(hide ? 'hidden' : 'shown');
        this._springStage(!hide, C.SPREAD_MS);
        if (this._stage === 'shown' && this.actor.hover && this._cfg.expandOnHover && !this._slot.menuOpen)
            this._armOpen();
    }

    _springStage(growing, ms) {
        const f = this._frame();
        if (!f || !this._hb)
            return;
        const from = {x: this._hb.x + this._bg.x, y: this._hb.y + this._bg.y, w: this._bg.width, h: this._bg.height};
        this._rects = this._computeRects(f);
        this._setHitbox(this._hitboxFor([this._rects.compact], f));
        this._bg.set_position(from.x - this._hb.x, from.y - this._hb.y);
        this._springTo(from, this._targetRect(this._rects), growing, ms * this._cfg.expandMs / C.EXPAND_MS, 'compact', true);
        this._staging = true;
    }

    /** What the closed pill shows. Hidden it is unmapped: the equalizer stops. */
    _showCompactBox(show, animate = true) {
        const box = this._compactBox;
        box.remove_all_transitions();
        if (show)
            box.show();
        if (!animate) {
            box.opacity = show ? 255 : 0;
            box.visible = show;
            return;
        }
        box.ease({
            opacity: show ? 255 : 0,
            delay: show ? C.FADE_IN_DELAY_MS : 0,
            duration: show ? C.FADE_IN_MS : C.FADE_OUT_MS,
            mode: C.EASE_FADE,
            onComplete: () => {
                if (!this._destroyed && !this._boxShows('compact'))
                    box.hide();
            },
        });
    }

    _boxShows(m) {
        return m === this._mode && (m !== 'compact' || this._stage === 'shown');
    }

    /** Where the pill belongs now. */
    _targetRect(rects) {
        if (this._mode !== 'compact')
            return rects[this._mode];
        return this._stage === 'shown' ? rects.compact : rects[this._stage];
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
        this._syncStage();   // GNOME's menu hangs from the pill: it stays out as long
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
        if (this._stage !== 'shown')
            this._resizeSoft = false;   // nobody sees it
        if (!f || !this._hb || this._mode !== 'compact' || this._phase !== 'closed' || this._stage !== 'shown')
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
            const hangs = anchor.top <= monitor.y;   // else: a panel that is not at the top edge
            return {
                monitor,
                anchorX: this._align === 'end'
                    ? anchor.x + anchor.width - C.SLOT_MARGIN / 2
                    : this._align === 'start'
                        ? anchor.x + C.SLOT_MARGIN / 2
                        : anchor.centerX,
                outerTop: anchor.top,
                top: anchor.top + (hangs ? 0 : C.PANEL_INSET),
                compactH: Math.max(18, anchor.height - (hangs ? 0 : 2 * C.PANEL_INSET)),   // hanging: the whole panel
                hangs,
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
            hangs: false,
        };
    }

    /** pad: extra height above the content. */
    _rectAt(w, h, f, pad = 0) {
        let x = this._align === 'end' ? f.anchorX - w : this._align === 'start' ? f.anchorX : f.anchorX - w / 2;
        const margin = f.hangs ? Math.max(C.SCREEN_MARGIN, C.SHOULDER) : C.SCREEN_MARGIN;
        const minX = f.monitor.x + margin;
        const maxX = f.monitor.x + f.monitor.width - w - margin;
        x = Math.min(maxX, Math.max(minX, x));
        return {x: Math.round(x), y: Math.round(f.top), w: Math.round(w), h: Math.round(h) + pad, pad};
    }

    _naturalRect(inner, minW, f, pad = 0) {
        const [, nw] = inner.get_preferred_width(-1);
        const [, nh] = inner.get_preferred_height(nw);
        return this._rectAt(Math.max(minW, Math.ceil(nw) + C.BORDER),
            Math.max(f.compactH, Math.ceil(nh) + C.BORDER), f, pad);
    }

    _computeRects(f) {
        this._hangs = f.hangs;
        const compact = this._rectAt(this._compactW, f.compactH, f);
        const small = (w, h) => ({x: Math.round(compact.x + (compact.w - w) / 2), y: compact.y, w, h, pad: 0});
        const rects = {compact, drop: small(C.DROP_W, f.compactH + C.DROP_OVER), hidden: small(C.DROP_W, 0)};
        rects.expanded = this._naturalRect(this._expandedInner, C.EXPANDED_MIN_W, f, f.hangs ? C.PANEL_INSET : 0);
        if (this._activity)
            rects.activity = this._naturalRect(this._activityInner, C.ACTIVITY_MIN_W, f);
        return rects;
    }

    /** The pill moves within the hit box of the closed one: hover works in its place while it is hidden. */
    _morphHitbox(from, to, f) {
        if (this._mode !== 'compact')
            return this._hitboxFor([from, to], f);
        const {compact} = this._rects;
        return this._hitboxFor(this._phase === 'closing' || this._resizing ? [from, compact] : [compact], f);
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
        // no slack off screen; an open side island keeps hover up to the screen edge beside it
        const m = f.monitor, gap = open ? C.SLOT_MARGIN : 0;
        const x0 = this._align === 'start' && minX - m.x < gap ? m.x : Math.max(minX, m.x);
        const x1 = this._align === 'end' && m.x + m.width - maxX < gap ? m.x + m.width : Math.min(maxX, m.x + m.width);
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
            box.set_position(r.x - hb.x, r.y + r.pad - hb.y);
            box.set_size(r.w, r.h - r.pad);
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
        const to = this._targetRect(this._rects) ?? this._rects.compact;
        if (![to.x, to.y, to.w, to.h].every(Number.isFinite))
            return;
        this._setHitbox(this._hitboxFor([this._mode === 'compact' ? this._rects.compact : to], f));
        if (!this._hb)
            return;   // _setHitbox refused non-finite geometry and there is no earlier one
        this._bg.set_position(to.x - this._hb.x, to.y - this._hb.y);
        this._bg.set_size(to.w, to.h);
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
        this._staging = false;
        this._setStage(this._hides() ? 'hidden' : 'shown');
        this._endResize();
        if (mode !== 'compact')
            this._staleHover = false;

        // Where the pill is right now (mid-animation values included).
        const from = this._hb
            ? {x: this._hb.x + this._bg.x, y: this._hb.y + this._bg.y, w: this._bg.width, h: this._bg.height}
            : null;
        this._rects = this._computeRects(f);
        const to = this._targetRect(this._rects);

        const growing = mode !== 'compact';
        const duration = growing ? this._cfg.expandMs : Math.min(C.COLLAPSE_MS, this._cfg.expandMs);
        const animating = animate && duration > 0 && from && !sameRect(from, to);

        this._bg.remove_all_transitions();
        if (animating) {
            // Hit box covers start and end for the whole morph (also while closing: the
            // shell recomputes the input region once; _onHover ignores entries off the pill).
            this._setHitbox(this._hitboxFor([from, mode === 'compact' ? this._rects.compact : to], f));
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
            const show = this._boxShows(m);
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
                        if (!this._destroyed && !this._boxShows(m)) {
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
            this._putPill(g.step(dt));
            this._updateBlur();
            if (this._stage === 'drop' && g.progress >= 0.8) {
                this._nextStage();   // on the way: it does not stop as a drop
                return;
            }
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

    /** One frame of a morph. Sides on whole pixels: a half covered one shows as a line beside the shoulder. */
    _putPill({x, y, w, h}) {
        const left = Math.round(x), right = Math.max(left + 1, Math.round(x + w));
        this._bg.set_position(left - this._hb.x, y - this._hb.y);
        this._bg.set_size(right - left, Math.max(1, h));
        if (this._staging) {   // the clock is not cut off by the sides of a pill too narrow for it
            const whole = w / this._rects.compact.w;
            this._compactBox.opacity = Math.round(255 * Math.max(0, Math.min(1, (whole - 0.88) / 0.1)));
        }
    }

    /** Re-measure the target of a running morph. True if it moved. */
    _refineSpringTarget() {
        const g = this._springs;
        const f = this._frame();
        if (!g || !f || !this._springTl)
            return false;
        const rects = this._computeRects(f);
        const to = this._targetRect(rects);
        if (!to || ![to.x, to.y, to.w, to.h].every(Number.isFinite))
            return false;
        const t = g.targets();
        if (sameRect(to, {x: t.x, y: t.y, w: t.w, h: t.h}))
            return false;
        const v = g.values();
        this._rects = rects;
        this._setHitbox(this._morphHitbox({x: v.x, y: v.y, w: v.w, h: v.h}, to, f));
        // The hit box (and with it the pill's parent) moved; the pill was placed for this
        // frame against the old one. Put it back where it is on screen, or it jumps sideways
        // for a frame while opening.
        this._putPill(v);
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
        if (!this._destroyed && !this._actorGone) {
            this._endResize();
            if (this._staging)
                this._showCompactBox(this._stage === 'shown', false);
        }
        this._staging = false;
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
        this._place();   // the pill may be on its way out of the edge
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
        this._root = this._bg = this._content = this._shoulders = this._light = null;
        this._compactBox = this._compactRow = this._placeholder = null;
        this._expandedBox = this._backdrop = this._expandedInner = this._headerRow = this._tilesRow = this._mainRow = this._bannerRow = null;
        this._activityButton = null;
        this._activityBox = this._activityInner = null;
        this._cancellable = null;
        this._hoverTimer = this._collapseTimer = this._autoTimer = null;
        this._pollTimer = this._relayoutTimer = this._expandedTimer = this._slotTimer = this._activityTimer = null;
    }
}
