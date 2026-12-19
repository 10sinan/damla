// gjs -m tests/claudeusage.test.js
import {parseLine, addEntry, windowStats, formatTokens, splitDuration, billable, WINDOW_MS, calibratedLimit,
    paceOf, outlook, PACE_MS, glance}
    from '../damla@10sinan.github.io/lib/claudeUsage.js';

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; print(`FAIL ${m}`); } };
const H = 3600000;
const T0 = Date.parse('2026-11-18T08:20:00Z');

const line = (id, iso, u) => JSON.stringify({timestamp: iso, message: {id, usage: u}});

ok(parseLine('not json "usage"') === null, 'garbage ignored');
ok(parseLine('{"a":1}') === null, 'no usage ignored');
ok(parseLine(line('m1', 'bad-date', {input_tokens: 1})) === null, 'bad timestamp ignored');
const p = parseLine(line('m1', '2026-11-18T08:20:00Z',
    {input_tokens: 2, output_tokens: 300, cache_creation_input_tokens: 1000, cache_read_input_tokens: 50000}));
ok(p && p.id === 'm1' && p.t === T0 && billable(p) === 1302, `parse + billable (${p && billable(p)})`);

// the same message is logged once per content block: keep the max, count once
const by = new Map();
addEntry(by, {...p, output: 10});
addEntry(by, {...p, output: 300});
addEntry(by, {...p, output: 120});
ok(by.size === 1 && by.get('m1').output === 300, 'dedupe keeps the max per message');

const e = (t, tokens) => ({id: `x${t}`, t, input: tokens, output: 0, cacheWrite: 0, cacheRead: 0});
const today = Date.parse('2026-11-18T00:00:00Z');

let w = windowStats([e(T0, 100), e(T0 + H, 200), e(T0 + 2 * H, 300)], T0 + 3 * H, today);
ok(w.active && w.used === 600 && w.messages === 3, `one window sums (${w.used})`);
ok(w.start === Date.parse('2026-11-18T08:00:00Z') && w.end === w.start + WINDOW_MS, 'window starts on the hour, lasts 5 h');

w = windowStats([e(T0, 100), e(T0 + 6 * H, 50)], T0 + 6.5 * H, today);
ok(w.active && w.used === 50 && w.start === Date.parse('2026-11-18T14:00:00Z'), `a message after 5 h opens a new window (${w.used})`);

w = windowStats([e(T0, 100)], T0 + 6 * H, today);
ok(!w.active && w.used === 0, 'no active window once the 5 h passed');
ok(w.today === 100, 'today total still counted');

w = windowStats([], T0, today);
ok(!w.active && w.today === 0, 'no data');

ok(formatTokens(950) === '950' && formatTokens(1234) === '1.2K' && formatTokens(12400) === '12K', 'K format');
ok(formatTokens(2_500_000) === '2.5M' && formatTokens(48_000_000) === '48M', 'M format');
const d = splitDuration(2.5 * H);
ok(d.h === 2 && d.m === 30, 'duration split');
ok(splitDuration(1000).m === 1, 'rounds up to a minute');

ok(calibratedLimit(1_400_000, 7) === 20_000_000, 'calibration: 1.4M at 7% -> 20M');
ok(calibratedLimit(0, 50) === 0 && calibratedLimit(1000, 0) === 0 && calibratedLimit(1000, 120) === 0, 'calibration rejects bad input');

// pace: tokens per minute over the last 15 min of the session
const M = 60000;
const S = T0;   // session start
ok(paceOf([e(S + 50 * M, 3000), e(S + 55 * M, 3000)], S + 60 * M, S) === 400, 'pace: 6000 in the last 15 min -> 400/min');
ok(paceOf([e(S + 10 * M, 9000), e(S + 59 * M, 1500)], S + 60 * M, S) === 100, 'pace: older messages do not count');
ok(paceOf([e(S + 2 * M, 1000)], S + 4 * M, S) === 250, 'pace: a young session is measured from its start');
ok(paceOf([e(S, 5000)], S + 1000, S) === 5000, 'pace: at least one minute is assumed');
ok(paceOf([], S + 60 * M, S) === 0 && PACE_MS === 15 * M, 'pace: nothing lately');

// outlook: where the session ends up at this pace
let o = outlook({used: 1_000_000, limit: 0, pace: 10_000, now: S, end: S + 100 * M});
ok(o.atReset === 2_000_000 && o.share === null && o.runsOutAt === null, 'outlook without a limit: only the total');
o = outlook({used: 1_000_000, limit: 1_500_000, pace: 10_000, now: S, end: S + 100 * M});
ok(o.runsOutAt === S + 50 * M && o.share === 2_000_000 / 1_500_000, 'outlook: runs out after 50 min');
o = outlook({used: 1_000_000, limit: 4_000_000, pace: 10_000, now: S, end: S + 100 * M});
ok(o.runsOutAt === null && o.share === 0.5, 'outlook: lasts, half used by the reset');
o = outlook({used: 5_000_000, limit: 4_000_000, pace: 0, now: S, end: S + 100 * M});
ok(o.runsOutAt === S, 'outlook: already over the limit');
o = outlook({used: 100, limit: 1000, pace: 0, now: S + 200 * M, end: S + 100 * M});
ok(o.atReset === 100 && o.runsOutAt === null, 'outlook: no pace, past the end');

// glance: the open panel's answer
{
    const end = S + 5 * H, now = S + H;
    let g = glance({used: 100, limit: 1000, pace: 1, now, end});   // +240 by the reset
    ok(g.kind === 'ok' && Math.abs(g.usedFrac - 0.1) < 1e-9 && Math.abs(g.reachFrac - 0.34) < 1e-9, 'glance: lasts');
    g = glance({used: 500, limit: 1000, pace: 10, now, end});        // 500 more in 50 min
    ok(g.kind === 'short' && g.runsOutAt === now + 50 * M && g.reachFrac === 1, 'glance: runs out, bar capped');
    g = glance({used: 1200, limit: 1000, pace: 0, now, end});
    ok(g.kind === 'over' && g.usedFrac === 1, 'glance: used up');
    g = glance({used: 300, limit: 0, pace: 1, now, end});           // no limit: scaled to where it leads
    ok(g.kind === 'unknown' && g.reachFrac === 1 && Math.abs(g.usedFrac - 300 / 540) < 1e-9, 'glance: no limit');
    g = glance({used: 0, limit: 0, pace: 0, now, end});
    ok(g.kind === 'unknown' && g.usedFrac === 0 && g.reachFrac === 0, 'glance: nothing at all');
}

print(fails ? `${fails} FAILED` : 'claudeusage ok');
imports.system.exit(fails ? 1 : 0);
