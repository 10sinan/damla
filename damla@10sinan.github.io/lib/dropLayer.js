// Draws the Claude drops to the right of the closed centre pill (which drops
// and where: lib/drops.js). A drop leaves the pill on a neck that gets thinner
// and breaks; when its session is done it flows back in.
//
// Frames are drawn only while something moves. At rest there is one painted
// texture and no clock.
import Cairo from 'gi://cairo';
import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {adjustAnimationTime} from 'resource:///org/gnome/shell/misc/animationUtils.js';

import * as C from './constants.js';
import {DropField, dropsWidth, extraText, neckAt, slotX, DROP_R, MAX_DROPS, MERGE_MS} from './drops.js';

const WORKING = [240, 176, 150, 0.8];
const WAITING = [255, 140, 60, 1];
const INSIDE = 20;               // px of the layer behind the pill (at least its corner radius)
const NECK_ROOT = 8;             // half thickness of the neck where it leaves the pill
const TIP = 3.5;                 // a waiting drop hangs: its tip is this much above the round part

export class DropLayer {
    /** @param {() => void} onRest  everything is in its place (and merged drops are gone) */
    constructor(onRest) {
        this._field = new DropField();
        this._onRest = onRest;
        this._tl = null;
        this._h = 0;
        this._shown = true;
        this.actor = new St.Widget({reactive: false});
        this._area = new St.DrawingArea({reactive: false});
        this._area.connect('repaint', () => this._paint());
        this._extra = new St.Label({style_class: 'di-drops-extra', visible: false});
        this.actor.add_child(this._area);
        this.actor.add_child(this._extra);
        // hidden (fullscreen, lock screen): nobody sees the movement, jump to its end
        this.actor.connect('notify::mapped', () => {
            if (this.actor && !this.actor.mapped)
                this._finish();
        });
        // the shell destroys its actors before it disables extensions
        this.actor.connect('destroy', () => {
            this._tl?.stop();
            this._tl = null;
            this.actor = this._area = this._extra = null;
        });
    }

    get count() {
        return this._field.drops.length;
    }

    /** True while frames are being drawn (used by tests). */
    get moving() {
        return this._tl !== null;
    }

    /** The closed pill, in the parent's coordinates: its right edge, top and height. */
    setPill(right, y, h) {
        if (!this.actor)
            return;
        this.actor.set_position(right - INSIDE, y);
        if (h === this._h)
            return;
        this._h = h;
        this._area.set_size(INSIDE + dropsWidth(MAX_DROPS), h);
        this._placeExtra();
        this._area.queue_repaint();
    }

    /**
     * @param {Array<{key, state}>} drops  first = next to the pill
     * @param {number} extra  sessions without a drop
     * @param {boolean} animate
     * @returns {number} ms until a drop that left this list has flowed back (0: nothing to see)
     */
    set(drops, extra, animate) {
        if (!this.actor)
            return 0;
        // adjustAnimationTime: 0 when animations are switched off in GNOME
        const anim = animate && this._shown && this.actor.mapped && adjustAnimationTime(1) > 0;
        const keys = new Set(drops.map(d => d.key));
        const leaving = anim && this._field.drops.some(d => !keys.has(d.key));
        this._lastCount = drops.length;
        this._extra.text = extraText(extra);
        this._extra.visible = extra > 0;
        this._placeExtra();
        if (this._field.set(drops, anim)) {
            this._start();
        } else {
            this._stop();
            this._area.queue_repaint();
            this._onRest?.();
        }
        return leaving ? MERGE_MS : 0;
    }

    /** Drops belong to the closed pill: they go when it opens and return once it has closed. */
    setShown(shown) {
        if (!this.actor || shown === this._shown)
            return;
        this._shown = shown;
        this.actor.remove_all_transitions();
        if (!shown)
            this._finish();
        this.actor?.ease({
            opacity: shown ? 255 : 0,
            duration: shown ? C.FADE_IN_MS : C.FADE_OUT_MS,
            mode: C.EASE_FADE,
        });
    }

    _placeExtra() {
        const [, h] = this._extra.get_preferred_height(-1);
        this._extra.set_position(INSIDE + slotX(Math.max(1, this._lastCount ?? 1) - 1) + DROP_R + 4,
            Math.round((this._h - h) / 2));
    }

    _start() {
        if (this._tl)
            return;
        let last = 0;
        const tl = new Clutter.Timeline({actor: this._area, duration: 60000, repeat_count: -1});
        tl.connect('new-frame', (_t, ms) => {
            if (!this._area)
                return;
            const dt = Math.max(0, Math.min(100, ms - last));
            last = ms;
            const moving = this._field.step(dt);
            this._area.queue_repaint();
            if (!moving) {
                this._stop();
                this._onRest?.();
            }
        });
        this._tl = tl;
        tl.start();
    }

    _stop() {
        this._tl?.stop();
        this._tl = null;
    }

    _finish() {
        if (!this._tl)
            return;
        this._stop();
        this._field.finish();
        this._area?.queue_repaint();
        this._onRest?.();
    }

    _paint() {
        const cr = this._area.get_context();
        try {
            const [w, h] = this._area.get_surface_size();
            const mid = h / 2;
            // Never on the pill itself: its body may be translucent (glass) or have the
            // album's colours, and the drop would shine through.
            const r = Math.min(C.EXPANDED_RADIUS, Math.floor(h / 2), INSIDE);
            cr.setFillRule(Cairo.FillRule.EVEN_ODD);
            cr.rectangle(0, 0, w, h);
            cr.newSubPath();
            cr.moveTo(0, 0);
            cr.arc(INSIDE - r, r, r, -Math.PI / 2, 0);
            cr.arc(INSIDE - r, h - r, r, 0, Math.PI / 2);
            cr.lineTo(0, h);
            cr.closePath();
            cr.clip();
            cr.setFillRule(Cairo.FillRule.WINDING);
            cr.translate(INSIDE, 0);
            for (const d of this._field.drops)
                this._paintDrop(cr, d, mid);
        } finally {
            cr.$dispose();
        }
    }

    /** One path per drop (neck + body), so the translucent colour is laid down once. */
    _paintDrop(cr, {x, sag}, mid) {
        const [r, g, b, a] = WORKING.map((v, i) => v + (WAITING[i] - v) * sag);
        cr.setSourceRGBA(r / 255, g / 255, b / 255, a);
        const cy = mid + 1.5 * sag;
        const n = neckAt(x);
        if (n > 0 && x > 0) {
            const root = NECK_ROOT * n, end = DROP_R * 0.9, waist = DROP_R * 0.75 * n;
            cr.moveTo(-4, mid - root);
            cr.curveTo(x * 0.25, mid - waist, x * 0.55, mid - waist, x, cy - end);
            cr.lineTo(x, cy + end);
            cr.curveTo(x * 0.55, mid + waist, x * 0.25, mid + waist, -4, mid + root);
            cr.closePath();
        }
        const R = DROP_R + 0.4 * sag;
        if (sag > 0.01) {
            // the round part and the two tangents that meet in the tip
            const d = R + TIP * sag, t = Math.acos(R / d);
            cr.moveTo(x, cy - d);
            cr.arc(x, cy, R, -Math.PI / 2 + t, 1.5 * Math.PI - t);
            cr.closePath();
        } else {
            cr.newSubPath();
            cr.arc(x, cy, R, 0, 2 * Math.PI);
            cr.closePath();
        }
        cr.fill();
    }

    destroy() {
        this._onRest = null;
        this.actor?.destroy();
    }
}
