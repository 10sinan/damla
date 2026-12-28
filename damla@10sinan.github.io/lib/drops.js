// Claude drops: every running Claude Code session is a small drop next to the
// centre pill (pure logic and geometry, unit-tested; drawn by lib/dropLayer.js).
//
//   Sessions    which sessions run / wait for you (fed by the Claude Code hook)
//   pickDrops   at most MAX_DROPS of them, in a stable order
//   DropField   where every drop is right now: leaving the pill, resting, flowing back
//
// Distances are px from the right edge of the pill, along its middle line; a
// drop with a negative x is still inside the pill.

export const MAX_DROPS = 5;
export const DROP_R = 4;
export const BIRTH_MS = 620;
export const MERGE_MS = 340;
export const SHIFT_MS = 300;     // making room, sagging
export const BREATH_MS = 3200;   // a working drop: one time paler and back

const FIRST_X = 13;              // centre of the drop next to the pill
const PITCH = 13;                // centre to centre
const TAIL = 4;                  // space after the last drop
const DIGIT_W = 7;               // "+12" after the drops (9pt, bold)
const INSIDE_X = -DROP_R - 2;    // hidden in the pill: where a birth starts and a merge ends
const BREATH_LOW = 0.45;
const NECK_X = 12;               // the neck breaks when the drop is this far out

const clamp01 = v => Math.max(0, Math.min(1, v));
const easeOut = t => 1 - (1 - t) ** 3;
const easeInOut = t => t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
/** Slow start (the neck stretches), then it lets go and settles with a small overshoot. */
const easeBirth = t => {
    const s = 1.4, u = t ** 1.5 - 1;
    return 1 + (s + 1) * u ** 3 + s * u ** 2;
};

/** Centre of the i-th resting drop (0 = next to the pill). */
export function slotX(i) {
    return FIRST_X + i * PITCH;
}

/** Text after the drops for the sessions that have none. */
export function extraText(extra) {
    return extra > 0 ? `+${extra}` : '';
}

/** Space the drops need to the right of the pill (whole px). */
export function dropsWidth(count, extra = 0) {
    if (count <= 0)
        return 0;
    return slotX(count - 1) + DROP_R + TAIL + extraText(extra).length * DIGIT_W;
}

/** Thickness of the neck between the pill and a drop at x: 1 (one body) .. 0 (broken). */
export function neckAt(x) {
    return x <= 0 ? 1 : clamp01(1 - x / NECK_X) ** 0.6;
}

/** How bright a working drop is, ms after it started to breathe: 1 .. BREATH_LOW, starts at 1. */
export function breathAt(ms) {
    return 1 - (1 - BREATH_LOW) * (1 - Math.cos(2 * Math.PI * ms / BREATH_MS)) / 2;
}

/** The Claude Code sessions that run right now. Times are ms of any steady clock. */
export class Sessions {
    constructor({max = 32, staleMs = 30 * 60 * 1000} = {}) {
        this._max = max;
        this._staleMs = staleMs;
        this._map = new Map();
    }

    get size() {
        return this._map.size;
    }

    get(key) {
        return this._map.get(key) ?? null;
    }

    list() {
        return [...this._map.values()];
    }

    /** A prompt was sent. True if this is a new session (a drop is born). */
    working(key, info, now) {
        const old = this._map.get(key);
        // bounded: the session id comes from whoever called the bridge
        if (!old && this._map.size >= this._max) {
            const oldest = this.list().sort((a, b) => a.since - b.since)[0];
            this._map.delete(oldest.key);
        }
        this._map.set(key, {...info, key, state: 'working', born: old?.born ?? now, since: now});
        return !old;
    }

    /**
     * It waits for you. Only a session that has a drop changes: Claude Code also
     * says "waiting for your input" some time after it finished, and that must
     * not bring the drop of a finished session back.
     */
    waiting(key, now) {
        const s = this._map.get(key);
        if (!s)
            return false;
        s.since = now;
        const changed = s.state !== 'waiting';
        s.state = 'waiting';
        return changed;
    }

    /** You answered, or looked at its window. True if it was waiting. */
    resume(key) {
        const s = this._map.get(key);
        if (s?.state !== 'waiting')
            return false;
        s.state = 'working';
        return true;
    }

    done(key) {
        return this._map.delete(key);
    }

    /** It surely was at work then (lib/claudeWatch.js): the age limit counts from there. */
    seen(key, t) {
        const s = this._map.get(key);
        if (s)
            s.seen = Math.max(s.seen ?? t, t);
    }

    /** A session that was not heard of for too long is dropped. True if there was one. */
    prune(now) {
        const before = this._map.size;
        for (const [k, s] of this._map) {
            if (now - Math.max(s.since, s.seen ?? s.since) > this._staleMs)
                this._map.delete(k);
        }
        return this._map.size !== before;
    }

    clear() {
        this._map.clear();
    }
}

/**
 * The sessions that get a drop: waiting ones first, then the newest. The order on
 * screen is by age only (newest next to the pill), so a drop never jumps when its state changes.
 * @returns {{drops: Array<{key, state}>, extra: number}}
 */
export function pickDrops(list, max = MAX_DROPS) {
    const newest = (a, b) => b.born - a.born;
    const drops = [...list]
        .sort((a, b) => (b.state === 'waiting') - (a.state === 'waiting') || newest(a, b))
        .slice(0, max)
        .sort(newest)
        .map(({key, state}) => ({key, state}));
    return {drops, extra: Math.max(0, list.length - drops.length)};
}

/** One value on its way from a to b. */
class Tween {
    constructor(v) {
        this.v = this._a = this.to = v;
        this._t = this._ms = 0;
        this._ease = easeOut;
    }

    go(to, ms, ease) {
        if (to === this.to)
            return;
        this._a = this.v;
        this.to = to;
        this._t = 0;
        this._ms = ms;
        this._ease = ease;
    }

    step(dt) {
        if (this._t >= this._ms)
            return false;
        this._t += dt;
        this.v = this._t >= this._ms ? this.to : this._a + (this.to - this._a) * this._ease(this._t / this._ms);
        return this._t < this._ms;
    }

    finish() {
        this._t = this._ms;
        this.v = this.to;
    }
}

/** The drops on screen and their movement. Draws nothing and has no clock of its own. */
export class DropField {
    constructor() {
        this._items = new Map();   // key -> {key, x: Tween, sag: Tween, leaving}
    }

    /** [{key, x, sag}]: x = centre from the pill edge, sag = 0 (round, pale) .. 1 (hanging, orange). */
    get drops() {
        return [...this._items.values()].map(d => ({key: d.key, x: d.x.v, sag: d.sag.v}));
    }

    /** Is there a drop of a working session (not one that waits or flows back)? */
    get working() {
        return [...this._items.values()].some(d => !d.leaving && d.sag.to === 0);
    }

    get moving() {
        return [...this._items.values()].some(d => d.leaving || d.x._t < d.x._ms || d.sag._t < d.sag._ms);
    }

    /**
     * @param {Array<{key, state}>} list  the drops to show, first = next to the pill
     * @param {boolean} animate  false: everything is in its place at once
     * @returns {boolean} true if something moves now (call step() every frame)
     */
    set(list, animate) {
        const keep = new Set(list.map(d => d.key));
        for (const [key, d] of this._items) {
            if (!keep.has(key) && !d.leaving) {
                d.leaving = true;
                d.x.go(INSIDE_X, MERGE_MS, easeInOut);
            }
        }
        list.forEach(({key, state}, i) => {
            const sag = state === 'waiting' ? 1 : 0;
            let d = this._items.get(key);
            const out = !d || d.leaving;   // comes out of the pill (or turns around on its way in)
            if (!d) {
                d = {key, x: new Tween(INSIDE_X), sag: new Tween(sag), leaving: false};
                this._items.set(key, d);
            }
            d.leaving = false;
            d.x.go(slotX(i), out ? BIRTH_MS : SHIFT_MS, out ? easeBirth : easeOut);
            d.sag.go(sag, SHIFT_MS, easeOut);
        });
        if (!animate)
            this.finish();
        return this.moving;
    }

    /** Advance by dt ms. True while something still moves. */
    step(dt) {
        for (const [key, d] of this._items) {
            const moving = d.x.step(dt);
            d.sag.step(dt);
            if (d.leaving && !moving)
                this._items.delete(key);
        }
        return this.moving;
    }

    finish() {
        for (const [key, d] of this._items) {
            d.x.finish();
            d.sag.finish();
            if (d.leaving)
                this._items.delete(key);
        }
    }
}
