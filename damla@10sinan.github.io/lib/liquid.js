// Liquid that fills the pill up to a level, from the left (pure maths, unit-tested;
// drawn by lib/liquidLayer.js). The level is on a spring; the front is a short string
// of points that slosh when the level changes and calm down again.
import {Spring} from './spring.js';

export const MAX_WAVE = 4;       // px a point of the front may be away from the level

const NODES = 12;                // points along the front, top to bottom
const STEP = 1 / 240;            // fixed sub-step (s)
const MAX_DT = 1 / 20;
const PULL = 120, DAMP = 6, COUPLING = 900;
const KICK_PER_PCT = 8, MIN_KICK = 12, MAX_KICK = 45;   // px/s
const REST_WAVE = 0.15, REST_VEL = 2;
const BUBBLE_S = 0.9;            // time from the bottom to the top

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * Where the front stands, in px from the tip of the left shoulder. The level is that of the pill
 * between its shoulders (`s` px each, `w` = all three); the last 5 % also fill the right one.
 */
export function surfaceX(level, w, s) {
    return s + (w - 2 * s) * level + s * (clamp(level, 0.95, 1) - 0.95) / 0.05;
}

export class Liquid {
    constructor(level = 0) {
        this._spring = new Spring(0.45, 0.7);   // in percent
        this._spring.reset(clamp(level, 0, 1) * 100);
        this._h = new Array(NODES).fill(0);
        this._v = new Array(NODES).fill(0);
        this._waving = false;
        this.bubbles = [];                      // {x, y, r}: x / y 0..1 of the filled part, y up
    }

    get level() {
        return this._spring.x / 100;
    }

    get resting() {
        return !this._waving && !this.bubbles.length && this._spring.x === this._spring.target;
    }

    /** Offsets of the front from the level (px, + = further right), top to bottom. */
    front() {
        return [...this._h];
    }

    /** Flow to a new level (0..1). */
    setLevel(level) {
        if (!Number.isFinite(level))
            return;
        const target = clamp(level, 0, 1) * 100;
        const d = target - this._spring.target;
        if (Math.abs(d) < 0.01)
            return;
        this._spring.target = target;
        this.splash(Math.sign(d) * clamp(Math.abs(d) * KICK_PER_PCT, MIN_KICK, MAX_KICK));
    }

    /** Set the front in motion: the top one way, the bottom the other. `kick` in px/s. */
    splash(kick = MAX_KICK) {
        for (let i = 0; i < NODES; i++) {
            const y = i / (NODES - 1);
            this._v[i] = clamp(this._v[i] + kick * (Math.cos(Math.PI * y) + 0.5 * Math.cos(2 * Math.PI * y)),
                -2 * MAX_KICK, 2 * MAX_KICK);
        }
        this._waving = true;
    }

    addBubbles(n) {
        for (let i = 0; i < n; i++)   // spread out; a negative y starts later
            this.bubbles.push({x: ((i + 1) * 0.618) % 1, y: -i * 0.18, r: 1.2 + (i % 3) * 0.6});
    }

    step(dt) {
        const t = clamp(dt, 0, MAX_DT);
        const s = this._spring;
        if (s.x !== s.target) {
            s.step(t);
            if (s.resting)
                s.reset(s.target);
        }
        if (this._waving)
            this._stepWave(t);
        for (const b of this.bubbles)
            b.y += t / BUBBLE_S;
        this.bubbles = this.bubbles.filter(b => b.y < 1);
    }

    _stepWave(t) {
        const h = this._h, v = this._v;
        for (let left = t; left > 1e-9; left -= STEP) {
            const dt = Math.min(STEP, left);
            for (let i = 0; i < NODES; i++) {
                const up = h[Math.max(0, i - 1)], down = h[Math.min(NODES - 1, i + 1)];
                v[i] += (-PULL * h[i] - DAMP * v[i] + COUPLING * (up + down - 2 * h[i])) * dt;
            }
            for (let i = 0; i < NODES; i++)
                h[i] = clamp(h[i] + v[i] * dt, -MAX_WAVE, MAX_WAVE);
        }
        if (h.every(x => Math.abs(x) < REST_WAVE) && v.every(x => Math.abs(x) < REST_VEL))
            this._calm();
    }

    _calm() {
        this._h.fill(0);
        this._v.fill(0);
        this._waving = false;
    }

    /** Jump to the end of every movement. */
    finish() {
        this._spring.reset(this._spring.target);
        this._calm();
        this.bubbles = [];
    }
}
