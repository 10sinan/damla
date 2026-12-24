// A Quick Settings page growing out of its card and shrinking back into it: the pure
// part (no Clutter), tested with `gjs -m tests/qstabs.test.js`. modules/qs/tabs.js draws it.

const easeOutCubic = k => 1 - (1 - k) ** 3;
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * Where the transition is. Two values move at once:
 *   p     the box, 0 = the card, 1 = the page (ease-out)
 *   fade  -1 = general shown, 0 = neither, +1 = page shown. General and the page cannot be
 *         laid out together, so one fades out first and the layout is swapped at 0.
 * aim() can be called at any time; both carry on from where they are.
 */
export class GrowState {
    constructor({moveMs, leaveMs, arriveMs}) {
        this._ms = {moveMs, leaveMs, arriveMs};
        this.p = 0;
        this._fade = -1;
        this._to = 0;
        this._from = 0;
        this._t = 0;
    }

    /** Head for the page (true) or for general (false). */
    aim(page) {
        this._to = page ? 1 : 0;
        this._from = this.p;
        this._t = 0;
    }

    step(ms) {
        const {moveMs, leaveMs, arriveMs} = this._ms;
        this._t += ms;
        const k = Math.min(1, this._t / moveMs);
        this.p = k === 1 ? this._to : lerp(this._from, this._to, easeOutCubic(k));

        const dir = this._to ? 1 : -1;
        let left = ms;
        if (this._fade * dir < 0) {
            const need = Math.abs(this._fade) * leaveMs;
            if (left < need) {
                this._fade += dir * left / leaveMs;
                return;
            }
            this._fade = 0;
            left -= need;
        }
        this._fade = dir * Math.min(1, Math.abs(this._fade) + left / arriveMs);
    }

    finish() {
        this.p = this._to;
        this._fade = this._to ? 1 : -1;
    }

    /** opacity of the general screen, 0..1 */
    get general() {
        return Math.max(0, -this._fade);
    }

    /** opacity of the page, 0..1 */
    get page() {
        return Math.max(0, this._fade);
    }

    /** the page is laid out (true) or general (false) */
    get swapped() {
        return this._fade > 0 || (this._fade === 0 && this._to === 1);
    }

    get done() {
        return this.p === this._to && this._fade === (this._to ? 1 : -1);
    }
}

export const lerpRect = (a, b, t) => ({
    x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t),
});

/** Between two {r, g, b (0-255), a (0-1)} colours, premultiplied: a clear one adds no tint. */
export function lerpColor(a, b, t) {
    const alpha = lerp(a.a, b.a, t);
    if (alpha <= 0)
        return {r: b.r, g: b.g, b: b.b, a: 0};
    const ch = k => lerp(a[k] * a.a, b[k] * b.a, t) / alpha;
    return {r: ch('r'), g: ch('g'), b: ch('b'), a: alpha};
}

/**
 * Alpha for a surface lying under a card with background alpha `a` that is shown at
 * opacity `o`, so that the two together look like `a` at every step of the card's fade.
 */
export function underAlpha(a, o) {
    const rest = 1 - a * o;
    return rest <= 0 ? 0 : a * (1 - o) / rest;
}
