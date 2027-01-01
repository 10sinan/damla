// gjs -m tests/wave.test.js
import {hangingPoints, perimeterPoints, waveOffset, perimeterLength} from '../damla@10sinan.github.io/lib/wave.js';

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; print(`FAIL ${m}`); } };

const W = 300, H = 80, R = 26;
const pts = perimeterPoints(W, H, R, 3);
const total = perimeterLength(W, H, R);
ok(Math.abs(total - (2 * 248 + 2 * 28 + 2 * Math.PI * 26)) < 1e-6, 'perimeter length');
ok(Math.abs(pts.length - Math.round(total / 3)) <= 1, `even steps (${pts.length})`);

// every point is on the border and its normal points outwards
const cx = W / 2, cy = H / 2;
let onBorder = true, outward = true;
for (const p of pts) {
    if (p.x < -0.01 || p.x > W + 0.01 || p.y < -0.01 || p.y > H + 0.01)
        onBorder = false;
    const dot = (p.x - cx) * p.nx + (p.y - cy) * p.ny;
    if (dot <= 0)
        outward = false;
    if (Math.abs(Math.hypot(p.nx, p.ny) - 1) > 1e-6)
        outward = false;
}
ok(onBorder, 'points stay on the rectangle');
ok(outward, 'normals are unit length and point outwards');

// the loop closes: last point next to the first
const a = pts[0], b = pts[pts.length - 1];
ok(Math.hypot(a.x - b.x, a.y - b.y) < 4, 'loop closes');

// radius clamped to half the height (pill shape)
const pill = perimeterPoints(200, 28, 99, 2);
ok(pill.every(p => p.y >= -0.01 && p.y <= 28.01), 'radius clamped to h/2');

// wave: periodic and seamless at the loop end
const off0 = waveOffset(0, total, 1.3, 2, 30);
const offEnd = waveOffset(total, total, 1.3, 2, 30);
ok(Math.abs(off0 - offEnd) < 1e-9, 'whole number of waves: seamless');
ok(Math.max(...pts.map(p => Math.abs(waveOffset(p.s, total, 0.7, 2.2, 30)))) <= 2.2 + 1e-9, 'amplitude bound');
ok(perimeterPoints(0, 0, 0).length === 0, 'empty rect');

// hanging from the screen edge: shoulder, down, along the bottom, up, shoulder
const S = 9, hang = hangingPoints(W, H, R, S, 3), first = hang[0], end = hang[hang.length - 1];
ok(Math.hypot(first.x + S, first.y) < 1e-6 && Math.hypot(end.x - W - S, end.y) < 1e-6, 'from tip to tip');
ok(hang.every((p, i) => i === 0 || i === hang.length - 1 || p.y > 0), 'nothing along the top edge');
ok(Math.abs(end.s - (2 * Math.PI / 2 * (S + R) + 2 * (H - R - S) + W - 2 * R)) < 1e-6, 'length of the open line');
ok(hang.every((p, i) => i === 0 || Math.abs(Math.hypot(p.x - hang[i - 1].x, p.y - hang[i - 1].y) - 3) < 0.15), 'even steps, no gap');
ok(hang.every(p => Math.abs(Math.hypot(p.nx, p.ny) - 1) < 1e-6), 'unit normals');
// a step along the normal leaves the shape: body with round bottom corners, plus the shoulders
const inside = (x, y) => {
    if (y < 0 || y > H)
        return false;
    const out = x < 0 ? -x : x > W ? x - W : 0;
    if (out > 0)   // in a shoulder: outside the circle that cuts it
        return y < S && out < S && Math.hypot(S - out, S - y) > S;
    const c = x < R ? R : x > W - R ? W - R : x;
    return y < H - R || Math.hypot(x - c, y - (H - R)) < R;
};
ok(hang.slice(1, -1).every(p => inside(p.x - p.nx * 0.5, p.y - p.ny * 0.5) && !inside(p.x + p.nx * 0.5, p.y + p.ny * 0.5)), 'normals point out of the shape');
ok(hangingPoints(60, 12, 26, 4.8).every(p => p.y <= 12.01 && Number.isFinite(p.x)), 'a small pill: radius clamped');

print(fails ? `${fails} FAILED` : 'wave ok');
imports.system.exit(fails ? 1 : 0);
