// gjs -m tests/drops.test.js
import {Sessions, pickDrops, slotX, dropsWidth, DropField, neckAt, breathAt,
    MAX_DROPS, DROP_R, BIRTH_MS, MERGE_MS, BREATH_MS} from '../damla@10sinan.github.io/lib/drops.js';

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; print(`FAIL ${m}`); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);

// ---------------------------------------------------------------- sessions
{
    const s = new Sessions();
    ok(s.working('a', {project: 'p'}, 0) === true, 'first prompt: a new drop');
    ok(s.working('a', {project: 'p'}, 5) === false, 'second prompt of the same session: no new drop');
    ok(s.waiting('a', 6) === true && s.get('a').state === 'waiting', 'waiting recolours the drop');
    ok(s.resume('a') === true && s.get('a').state === 'working', 'answered: back to working');
    ok(s.resume('a') === false, 'resume of a working session changes nothing');
    s.waiting('a', 7);
    s.working('a', {project: 'p'}, 8);
    ok(s.get('a').state === 'working', 'a new prompt ends the waiting');
    ok(s.done('a') === true && s.size === 0, 'done removes it');
    ok(s.done('a') === false, 'done of an unknown session');
    // Claude Code reports "waiting for your input" about a minute after it finished
    ok(s.waiting('a', 70) === false && s.size === 0, 'done, then waiting: the drop does not come back');
}
{
    const s = new Sessions({max: 3, staleMs: 100});
    for (const [i, k] of ['a', 'b', 'c', 'd'].entries())
        s.working(k, {project: k}, i);
    eq(s.list().map(x => x.key).sort(), ['b', 'c', 'd'], 'bounded: the oldest goes');
    s.working('b', {project: 'b'}, 90);
    s.prune(150);
    eq(s.list().map(x => x.key), ['b'], 'sessions that never reported back are dropped');
    s.seen('b', 180);
    s.seen('b', 120);
    s.seen('gone', 180);
    ok(s.prune(280) === false && s.size === 1, 'seen at work: the age counts from there, never backwards');
    ok(s.prune(281) === true && s.size === 0, '... and ends from there');
}

// ---------------------------------------------------------------- which drops, which order
{
    const mk = (key, born, state = 'working') => ({key, born, state});
    eq(pickDrops([]), {drops: [], extra: 0}, 'none');
    eq(pickDrops([mk('a', 1), mk('b', 2)]).drops.map(d => d.key), ['b', 'a'], 'newest next to the pill');
    eq(pickDrops([mk('a', 1, 'waiting'), mk('b', 2)]).drops.map(d => d.key), ['b', 'a'],
        'waiting does not change the order');
    const many = Array.from({length: 7}, (_, i) => mk(`s${i}`, i, i === 0 ? 'waiting' : 'working'));
    const p = pickDrops(many);
    ok(p.drops.length === MAX_DROPS && p.extra === 7 - MAX_DROPS, 'five drops, the rest is a number');
    ok(p.drops.some(d => d.key === 's0'), 'the waiting one is always visible, however old');
    eq(p.drops.map(d => d.key), ['s6', 's5', 's4', 's3', 's0'], 'newest of the others, in order');
}

// ---------------------------------------------------------------- places
ok(slotX(0) - DROP_R > 2, 'the first drop does not touch the pill');
ok(slotX(1) - slotX(0) > 2 * DROP_R, 'drops do not touch each other');
ok(dropsWidth(0, 0) === 0, 'no drops: no space');
ok(dropsWidth(3, 0) >= slotX(2) + DROP_R, 'the space holds all the drops');
ok(dropsWidth(5, 2) > dropsWidth(5, 0), '+N needs space');
ok(Number.isInteger(dropsWidth(3, 0)) && Number.isInteger(dropsWidth(5, 12)), 'whole pixels');

// ---------------------------------------------------------------- neck
ok(neckAt(0) === 1 && neckAt(slotX(0)) === 0, 'neck: full at the pill, broken at rest');
{
    let mono = true;
    for (let x = 0; x < slotX(0); x += 0.5) {
        if (neckAt(x + 0.5) > neckAt(x))
            mono = false;
    }
    ok(mono, 'the neck only gets thinner on the way out');
}

// ---------------------------------------------------------------- breath
ok(breathAt(0) === 1 && Math.abs(breathAt(BREATH_MS) - 1) < 1e-9, 'breath: starts bright, no jump after a round');
ok(breathAt(BREATH_MS / 2) < 0.5 && breathAt(BREATH_MS / 2) > 0.2, 'paler in the middle, never gone');
{
    const f = new DropField();
    ok(f.working === false, 'no drops: nobody works');
    f.set([{key: 'a', state: 'waiting'}], false);
    ok(f.working === false, 'only a waiting one');
    f.set([{key: 'a', state: 'waiting'}, {key: 'b', state: 'working'}], false);
    ok(f.working === true, 'one works');
    f.set([{key: 'a', state: 'waiting'}], true);
    ok(f.working === false, 'the working one flows back');
}

// ---------------------------------------------------------------- movement
const run = (f, ms, dt = 16) => {
    let moving = true;
    for (let t = 0; t < ms; t += dt)
        moving = f.step(dt);
    return moving;
};
{
    const f = new DropField();
    ok(f.set([{key: 'a', state: 'working'}], true) === true, 'a birth moves');
    ok(f.drops[0].x < 0, 'it starts inside the pill');
    const seen = [];
    for (let t = 0; t < BIRTH_MS; t += 16) {
        f.step(16);
        seen.push(neckAt(f.drops[0].x));
    }
    ok(seen.some(n => n > 0 && n < 1), 'the neck is seen while it leaves');
    ok(run(f, 100) === false, 'at rest: nothing left to draw');
    ok(f.drops[0].x === slotX(0), 'on its place');

    f.set([{key: 'b', state: 'working'}, {key: 'a', state: 'waiting'}], true);
    run(f, BIRTH_MS + 50);
    eq(f.drops.map(d => [d.key, d.x, d.sag]).sort(), [['a', slotX(1), 1], ['b', slotX(0), 0]],
        'a new drop pushes the old one out; waiting sags');

    ok(f.set([{key: 'b', state: 'working'}], true) === true, 'a merge moves');
    ok(f.drops.length === 2, 'still there while it flows back');
    run(f, MERGE_MS + 32);
    eq(f.drops.map(d => d.key), ['b'], 'gone after the merge');

    // Stop, then a new prompt of the same session while the drop flows back
    f.set([], true);
    run(f, MERGE_MS / 2);
    const mid = f.drops[0].x;
    f.set([{key: 'b', state: 'working'}], true);
    ok(Math.abs(f.drops[0].x - mid) < 1e-9, 'turned around where it was');
    run(f, BIRTH_MS + 50);
    eq(f.drops.map(d => [d.key, d.x]), [['b', slotX(0)]], 'one working drop again');
}
{
    const f = new DropField();
    ok(f.set([{key: 'a', state: 'waiting'}], false) === false, 'no animation: nothing moves');
    eq(f.drops.map(d => [d.x, d.sag]), [[slotX(0), 1]], 'no animation: already in place');
    f.set([], false);
    ok(f.drops.length === 0, 'no animation: gone at once');
    f.set([{key: 'a', state: 'working'}], true);
    f.set([{key: 'a', state: 'working'}, {key: 'b', state: 'working'}], true);
    f.finish();
    ok(f.moving === false && f.drops.every(d => d.x > 0), 'finish() jumps to the end');
    ok(f.set([{key: 'a', state: 'working'}, {key: 'b', state: 'working'}], true) === false, 'same list: no movement');
}

print(fails ? `${fails} FAILED` : 'drops ok');
imports.system.exit(fails ? 1 : 0);
