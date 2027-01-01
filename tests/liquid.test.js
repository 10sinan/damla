// gjs -m tests/liquid.test.js
import {Liquid, MAX_WAVE, surfaceX} from '../damla@10sinan.github.io/lib/liquid.js';

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; print(`FAIL ${m}`); } };
const wave = l => Math.max(...l.front().map(Math.abs));
const run = (l, limit = 5, dt = 1 / 60) => {
    let t = 0, peak = 0;
    while (!l.resting && t < limit) {
        l.step(dt);
        t += dt;
        peak = Math.max(peak, wave(l));
    }
    return {t, peak};
};

const still = new Liquid(0.6);
ok(still.level === 0.6 && still.resting && wave(still) === 0, 'starts still at its level');

const l = new Liquid(0.3);
l.setLevel(0.7);
ok(!l.resting, 'a new level sets it in motion');
const r = run(l);
ok(l.resting && r.t < 2.5, `it comes to rest (${r.t.toFixed(2)} s)`);
ok(l.level === 0.7 && wave(l) === 0, `rests exactly at the level, with a flat front (${l.level})`);
ok(r.peak > 0.5 && r.peak <= MAX_WAVE, `the front sloshes within its limit (${r.peak.toFixed(2)} px)`);

const small = new Liquid(0.5), big = new Liquid(0.5);
small.setLevel(0.51);
big.setLevel(0.6);
ok(run(small).peak < run(big).peak, 'a bigger step sloshes more');

const same = new Liquid(0.5);
same.setLevel(0.5);
ok(same.resting, 'the same level again does not start a frame');

const held = new Liquid(0);
let peak = 0;
for (let i = 1; i <= 100; i++) {   // volume key held down: 30 steps per second
    held.setLevel(i / 100);
    held.step(1 / 30);
    peak = Math.max(peak, wave(held));
}
ok(peak <= MAX_WAVE, `a held key stays within the limit (${peak.toFixed(2)} px)`);
run(held);
ok(held.resting && held.level === 1, 'and still comes to rest');

const slow = new Liquid(0);
slow.setLevel(1);
for (let i = 0; i < 10; i++)
    slow.step(3);
ok(slow.front().every(Number.isFinite) && slow.level >= 0 && slow.level <= 1.2, 'long frames stay stable');

const range = new Liquid(0.5);
range.setLevel(7);
run(range);
ok(range.level === 1, 'levels are limited to 0..1');
range.setLevel(-3);
run(range);
ok(range.level === 0, 'levels are limited to 0..1 (low)');
range.setLevel(NaN);
ok(range.resting && range.level === 0, 'a level that is no number is ignored');

const fizz = new Liquid(0.5);
fizz.addBubbles(5);
ok(fizz.bubbles.length === 5 && !fizz.resting, 'bubbles are motion');
run(fizz);
ok(fizz.bubbles.length === 0 && fizz.resting, 'bubbles leave, then it rests');

const cut = new Liquid(0);
cut.setLevel(0.4);
cut.addBubbles(3);
cut.finish();
ok(cut.resting && cut.level === 0.4 && wave(cut) === 0 && !cut.bubbles.length, 'finish jumps to the end');

// a hanging pill, 200 px wide, with 9 px of shoulder on each side: the level belongs to the pill
const at = (level, s, want) => Math.abs(surfaceX(level, 200 + 2 * s, s) - want) < 1e-6;
ok(at(0.04, 9, 17) && at(0.5, 9, 109), 'level within the pill, not from the shoulder');
ok(at(1, 9, 218), 'full: the other shoulder too');
ok(at(0.3, 0, 60), 'no shoulders');

print(fails ? `${fails} FAILED` : 'liquid ok');
if (fails)
    imports.system.exit(1);
