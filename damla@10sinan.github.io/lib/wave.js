// Geometry for the wavy outline (pure maths, unit-tested).
//
// perimeterPoints() walks the border of a rounded rectangle at even steps and
// gives, for every point, the outward normal. The outline effect pushes each
// point out by waveOffset(): a sine travelling along the border.
// hangingPoints() does the same for an island that hangs from the screen edge: an open
// line from the tip of one shoulder to the tip of the other, nothing along the top.

/**
 * @param {number} w  width
 * @param {number} h  height
 * @param {number} r  corner radius (clamped to min(w, h) / 2)
 * @param {number} step  distance between points (px)
 * @returns {Array<{x, y, nx, ny, s}>}  s = distance along the border from the top-left straight
 */
export function perimeterPoints(w, h, r, step = 3) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    const sw = w - 2 * r, sh = h - 2 * r, arc = Math.PI * r / 2;
    // segments clockwise from the top-left end of the top edge
    const segs = [
        {len: sw, at: t => ({x: r + t, y: 0, nx: 0, ny: -1})},
        {len: arc, at: t => corner(w - r, r, -Math.PI / 2 + t / Math.max(r, 1e-9))},
        {len: sh, at: t => ({x: w, y: r + t, nx: 1, ny: 0})},
        {len: arc, at: t => corner(w - r, h - r, t / Math.max(r, 1e-9))},
        {len: sw, at: t => ({x: w - r - t, y: h, nx: 0, ny: 1})},
        {len: arc, at: t => corner(r, h - r, Math.PI / 2 + t / Math.max(r, 1e-9))},
        {len: sh, at: t => ({x: 0, y: h - r - t, nx: -1, ny: 0})},
        {len: arc, at: t => corner(r, r, Math.PI + t / Math.max(r, 1e-9))},
    ];
    function corner(cx, cy, a) {
        const nx = Math.cos(a), ny = Math.sin(a);
        return {x: cx + nx * r, y: cy + ny * r, nx, ny};
    }
    return walk(segs, step, true);
}

/** Even steps along the segments; an open line also gets its end point. */
function walk(segs, step, closed) {
    const total = segs.reduce((a, s) => a + s.len, 0);
    if (total <= 0)
        return [];
    const n = Math.max(8, Math.round(total / step));
    const d = total / n;
    const out = [];
    let seg = 0, segStart = 0;
    for (let i = 0; i < n + (closed ? 0 : 1); i++) {
        const s = i * d;
        while (seg < segs.length - 1 && s > segStart + segs[seg].len) {
            segStart += segs[seg].len;
            seg++;
        }
        const p = segs[seg].at(Math.min(segs[seg].len, s - segStart));
        out.push({...p, s});
    }
    return out;
}

/**
 * @param {number} w  width of the body (the shoulders stick out on both sides)
 * @param {number} h  height
 * @param {number} r  radius of the two bottom corners
 * @param {number} sh  size of the concave shoulders
 * @returns {Array<{x, y, nx, ny, s}>}  from the left shoulder's tip (-sh, 0) to the right one's (w + sh, 0)
 */
export function hangingPoints(w, h, r, sh, step = 3) {
    r = Math.max(0, Math.min(r, w / 2, h - sh));
    const q = Math.PI / 2, side = h - r - sh;
    // arc around (cx, cy); dir 1: the body is inside it, -1: outside (a shoulder)
    const arc = (cx, cy, rad, from, turn, dir) => ({len: rad * q, at: t => {
        const a = from + turn * t / Math.max(rad, 1e-9), x = Math.cos(a), y = Math.sin(a);
        return {x: cx + x * rad, y: cy + y * rad, nx: dir * x, ny: dir * y};
    }});
    return walk([
        arc(-sh, sh, sh, -q, 1, -1),
        {len: side, at: t => ({x: 0, y: sh + t, nx: -1, ny: 0})},
        arc(r, h - r, r, 2 * q, -1, 1),
        {len: w - 2 * r, at: t => ({x: r + t, y: h, nx: 0, ny: 1})},
        arc(w - r, h - r, r, q, -1, 1),
        {len: side, at: t => ({x: w, y: h - r - t, nx: 1, ny: 0})},
        arc(w + sh, sh, sh, 2 * q, 1, -1),
    ], step, false);
}

/** Outward offset of a point `s` px along the border. A whole number of waves fits the loop. */
export function waveOffset(s, total, phase, amp, wavelength) {
    const waves = Math.max(1, Math.round(total / wavelength));
    return amp * Math.sin(2 * Math.PI * (waves * s / total) - phase);
}

/** Total border length of a rounded rectangle. */
export function perimeterLength(w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    return 2 * (w - 2 * r) + 2 * (h - 2 * r) + 2 * Math.PI * r;
}
