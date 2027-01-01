// Draws the liquid that fills the pill up to a level (volume, brightness, charging):
// how it moves is in lib/liquid.js. It lies on the pill's body and below its content,
// and follows the pill while that morphs (Island._onBgChanged).
//
// Frames are drawn only while the liquid moves; at rest it is one painted texture.
import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {adjustAnimationTime} from 'resource:///org/gnome/shell/misc/animationUtils.js';

import * as C from './constants.js';
import {Liquid, surfaceX} from './liquid.js';

const BUBBLES = 6;

export class LiquidLayer {
    /**
     * @param {{level: number, color: {r, g, b}, from?: number, bubbles?: boolean}} fill
     *   from: level it starts at (without it: already there, only sloshing)
     */
    constructor({level, color, from, bubbles = false}) {
        this._liquid = new Liquid(from ?? level);
        this._color = color;
        this._radius = [0, 0, 0, 0];
        this._shoulder = 0;
        this._tl = null;
        this.fading = false;
        this.actor = new St.DrawingArea({reactive: false, opacity: 0});
        this.actor.connect('repaint', () => this._paint());
        // hidden (fullscreen, lock screen): nobody sees the movement, jump to its end
        this.actor.connect('notify::mapped', () => {
            if (!this.actor)
                return;
            if (this.actor.mapped)
                this._start();
            else
                this._finish();
        });
        // the shell destroys its actors before it disables extensions
        this.actor.connect('destroy', () => {
            this._stop();
            this.actor = null;
        });
        this._liquid.setLevel(level);
        this._liquid.splash();
        if (bubbles)
            this._liquid.addBubbles(BUBBLES);
    }

    /** After it was added to its parent. */
    show() {
        this._start();
        this.actor?.ease({opacity: 255, duration: C.FADE_IN_MS, mode: C.EASE_FADE});
    }

    /** True while frames are being drawn (used by tests). */
    get moving() {
        return this._tl !== null;
    }

    get level() {
        return this._liquid.level;
    }

    update({level, color}) {
        this._color = color;
        this._liquid.setLevel(level);
        this._start();
        this.actor?.queue_repaint();
    }

    /**
     * The pill's body, in the parent's coordinates; radius per corner [tl, tr, br, bl].
     * shoulder > 0: it hangs from the screen edge, the liquid runs into the shoulders too.
     */
    setGeometry(x, y, w, h, radius, shoulder = 0) {
        if (!this.actor)
            return;
        this._radius = radius;
        this._shoulder = shoulder;
        this.actor.set_position(x - shoulder, y);
        this.actor.set_size(Math.max(1, w + 2 * shoulder), Math.max(1, h));
        this.actor.queue_repaint();
    }

    fadeOut(onGone) {
        if (!this.actor)
            return;
        this.fading = true;
        this.actor.remove_all_transitions();
        this.actor.ease({opacity: 0, duration: C.FADE_OUT_MS, mode: C.EASE_FADE, onComplete: onGone});
    }

    _start() {
        if (this._tl || !this.actor?.mapped || this._liquid.resting)
            return;
        // 0 when animations are switched off in GNOME
        if (!(adjustAnimationTime(1) > 0)) {
            this._finish();
            return;
        }
        let last = 0;
        const tl = new Clutter.Timeline({actor: this.actor, duration: 60000, repeat_count: -1});
        tl.connect('new-frame', (_t, ms) => {
            if (!this.actor)
                return;
            const dt = Math.max(0, ms - last) / 1000;
            last = ms;
            this._liquid.step(dt);
            this.actor.queue_repaint();
            if (this._liquid.resting)
                this._stop();
        });
        this._tl = tl;
        tl.start();
    }

    _stop() {
        this._tl?.stop();
        this._tl = null;
    }

    _finish() {
        this._stop();
        this._liquid.finish();
        this.actor?.queue_repaint();
    }

    _paint() {
        const cr = this.actor.get_context();
        try {
            const w = this.actor.width, h = this.actor.height;
            const level = this._liquid.level;
            if (level <= 0.001)
                return;
            const [tl, tr, br, bl] = this._radius.map(v => Math.max(0, v)), s = this._shoulder;
            cr.newSubPath();
            if (s > 0)
                cr.arcNegative(w, s, s, -Math.PI / 2, -Math.PI);
            else
                cr.arc(w - tr, tr, tr, -Math.PI / 2, 0);
            cr.arc(w - s - br, h - br, br, 0, Math.PI / 2);
            cr.arc(s + bl, h - bl, bl, Math.PI / 2, Math.PI);
            if (s > 0)
                cr.arcNegative(0, s, s, 0, -Math.PI / 2);
            else
                cr.arc(tl, tl, tl, Math.PI, 1.5 * Math.PI);
            cr.closePath();
            cr.clip();

            const x = surfaceX(level, w, s);
            const front = this._liquid.front(), n = front.length - 1;
            const line = () => front.forEach((off, i) => cr.lineTo(x + off, h * i / n));
            const {r, g, b} = this._color;
            cr.setSourceRGBA(r / 255, g / 255, b / 255, 1);
            cr.moveTo(0, 0);
            line();
            cr.lineTo(0, h);
            cr.closePath();
            cr.fill();

            cr.setSourceRGBA(1, 1, 1, 0.45);
            for (const p of this._liquid.bubbles) {
                if (p.y <= 0)
                    continue;
                cr.newSubPath();
                cr.arc(p.x * x, h * (1 - p.y), p.r, 0, 2 * Math.PI);
                cr.fill();
            }
            // light on the surface
            cr.newPath();
            line();
            cr.setSourceRGBA(1, 1, 1, 0.55);
            cr.setLineWidth(1.5);
            cr.stroke();
        } finally {
            cr.$dispose();
        }
    }

    destroy() {
        this.actor?.destroy();
    }
}
