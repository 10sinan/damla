// Pixels for the music card's "poster" look, built once per track and card size
// (no per-frame effect): a soft, darkened copy of the cover filling the card, and
// the cover itself with rounded left corners fading out to the right.
// Pure functions on byte arrays, so they run without GNOME Shell (tests/poster.test.js).

import {clamp} from './color.js';

/** Anti-aliased alpha (0..1) of a pixel centre at distance (dx, dy) into a corner square of radius r. */
function cornerAlpha(dx, dy, r) {
    return dx > 0 && dy > 0 ? clamp(r - Math.hypot(dx, dy) + 0.5, 0, 1) : 1;
}

/**
 * Are two 16 x 16 covers ({pixels, ch, stride}) the same picture? Another file or size of
 * one cover differs by a few levels per channel after scaling.
 */
export function sameCover(a, b) {
    if (!a || !b)
        return false;
    let sum = 0;
    for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
            for (let c = 0; c < 3; c++)
                sum += Math.abs(a.pixels[y * a.stride + x * a.ch + c] - b.pixels[y * b.stride + x * b.ch + c]);
        }
    }
    return sum / (16 * 16 * 3) < 6;
}

/**
 * Is this 16 x 16 picture an app's icon instead of a cover? Chrome sends its own round logo for
 * a song without a cover. Looked at one pixel in from the corners: a cover with rounded corners
 * is opaque there.
 */
export function isAppIcon({pixels, ch, stride}) {
    return ch === 4 && [[1, 1], [14, 1], [1, 14], [14, 14]].every(([x, y]) => pixels[y * stride + x * ch + 3] < 128);
}

/** One box-blur pass (radius 1) along x then y on an n x n float RGB array, edges clamped. */
function boxBlur(f, n) {
    const tmp = new Float32Array(f.length);
    const pass = (from, to, step) => {
        for (let a = 0; a < n; a++) {
            for (let b = 0; b < n; b++) {
                for (let c = 0; c < 3; c++) {
                    let sum = 0;
                    for (let k = -1; k <= 1; k++) {
                        const bb = clamp(b + k, 0, n - 1);
                        const [x, y] = step ? [a, bb] : [bb, a];
                        sum += from[(y * n + x) * 3 + c];
                    }
                    const [x, y] = step ? [a, b] : [b, a];
                    to[(y * n + x) * 3 + c] = sum / 3;
                }
            }
        }
    };
    pass(f, tmp, false);
    pass(tmp, f, true);
}

/**
 * The card's background: the centre band of a small square cover (`srcPx` x `srcPx`),
 * cropped to the card's aspect, blurred and stretched smoothly to `w` x `h`, every
 * channel multiplied by (1 - darken), with all four corners rounded by `radius`.
 * A light cover is darkened further, until the brightest point (0..1) it shows is at most
 * `maxLuma`, so white text stays readable on it.
 * -> RGBA bytes, rowstride w * 4.
 */
export function backdropRgba(src, srcCh, srcStride, srcPx, w, h, radius, darken, maxLuma = 1) {
    const n = srcPx;
    const f = new Float32Array(n * n * 3);
    for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
            for (let c = 0; c < 3; c++)
                f[(y * n + x) * 3 + c] = src[y * srcStride + x * srcCh + c];
        }
    }
    // a small cover stretched over a wide card: soften it first so no edge stays hard
    for (let i = 0; i < 3; i++)
        boxBlur(f, n);

    // cover-fit band in source pixels
    const bandW = w >= h ? n : n * w / h;
    const bandH = w >= h ? n * h / w : n;
    const bandX = (n - bandW) / 2, bandY = (n - bandH) / 2;
    // the brightest point of the part the card shows (the text sits on it), not the
    // whole cover's average
    let luma = 0;
    for (let y = Math.floor(bandY); y < Math.ceil(bandY + bandH); y++) {
        for (let x = Math.floor(bandX); x < Math.ceil(bandX + bandW); x++) {
            const i = (y * n + x) * 3;
            luma = Math.max(luma, (0.299 * f[i] + 0.587 * f[i + 1] + 0.114 * f[i + 2]) / 255);
        }
    }
    const keep = luma > 0 ? Math.min(1 - darken, maxLuma / luma) : 1 - darken;
    const r = Math.min(radius, w / 2, h / 2);
    const out = new Uint8Array(w * h * 4);
    const px = (x, y, c) => f[(clamp(y, 0, n - 1) * n + clamp(x, 0, n - 1)) * 3 + c];
    for (let y = 0; y < h; y++) {
        const sy = bandY + (y + 0.5) / h * bandH - 0.5;
        const y0 = Math.floor(sy), ty = sy - y0;
        for (let x = 0; x < w; x++) {
            const sx = bandX + (x + 0.5) / w * bandW - 0.5;
            const x0 = Math.floor(sx), tx = sx - x0;
            const o = (y * w + x) * 4;
            for (let c = 0; c < 3; c++) {
                const top = px(x0, y0, c) * (1 - tx) + px(x0 + 1, y0, c) * tx;
                const bottom = px(x0, y0 + 1, c) * (1 - tx) + px(x0 + 1, y0 + 1, c) * tx;
                out[o + c] = Math.round((top * (1 - ty) + bottom * ty) * keep);
            }
            const dx = x + 0.5 < r ? r - (x + 0.5) : x + 0.5 > w - r ? x + 0.5 - (w - r) : 0;
            const dy = y + 0.5 < r ? r - (y + 0.5) : y + 0.5 > h - r ? y + 0.5 - (h - r) : 0;
            out[o + 3] = Math.round(255 * cornerAlpha(dx, dy, r));
        }
    }
    return out;
}

/**
 * The cover on the card's left edge: `px` x `px`, its two left corners rounded by
 * `radius`, opaque up to `fadeFrom` of its width and fading linearly to transparent
 * at the right edge (fadeFrom 1 = no fade). -> RGBA bytes, rowstride px * 4.
 */
export function posterCoverRgba(src, srcCh, srcStride, px, radius, fadeFrom) {
    const out = new Uint8Array(px * px * 4);
    const r = Math.min(radius, px / 2);
    for (let y = 0; y < px; y++) {
        for (let x = 0; x < px; x++) {
            const i = y * srcStride + x * srcCh;
            const o = (y * px + x) * 4;
            out[o] = src[i];
            out[o + 1] = src[i + 1];
            out[o + 2] = src[i + 2];
            const u = (x + 0.5) / px;
            const fade = fadeFrom >= 1 || u <= fadeFrom ? 1 : 1 - (u - fadeFrom) / (1 - fadeFrom);
            const dx = x + 0.5 < r ? r - (x + 0.5) : 0;
            const dy = y + 0.5 < r ? r - (y + 0.5) : y + 0.5 > px - r ? y + 0.5 - (px - r) : 0;
            const a = srcCh === 4 ? src[i + 3] : 255;
            out[o + 3] = Math.round(a * fade * cornerAlpha(dx, dy, r));
        }
    }
    return out;
}
