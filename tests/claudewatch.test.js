// gjs -m tests/claudewatch.test.js
// Real files in a temporary folder: a fake ~/.claude/projects and a fake /proc.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {ClaudeWatch, GRACE_MS, judge, lastRecord} from '../damla@10sinan.github.io/lib/claudeWatch.js';

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; print(`FAIL ${m}`); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);

const ID = '0f594716-20de-4758-8386-dc788d9d2687';
const rec = (type, t, content, more = {}) => JSON.stringify({type, sessionId: ID, cwd: '/p/x', isSidechain: false,
    timestamp: new Date(t).toISOString(), message: {role: type, content}, ...more});
const say = (t, text, more) => rec('assistant', t, [{type: 'text', text}], more);
const use = (t, id = 'T1', more) => rec('assistant', t, [{type: 'tool_use', id, name: 'Bash', input: {command: 'x'}}], more);
const result = (t, text = 'out', id = 'T1') => rec('user', t, [{type: 'tool_result', tool_use_id: id, content: text}]);
const esc = (t, tool = false) => rec('user', t, [{type: 'text',
    text: `[Request interrupted by user${tool ? ' for tool use' : ''}]`}], {interruptedMessageId: 'm'});
const other = '{"type":"file-history-snapshot","snapshot":{}}';

// ---------------------------------------------------------------- the last record
ok(lastRecord('') === null && lastRecord('no json\n{"type":"user"') === null, 'nothing readable: null');
eq(lastRecord([say(1000, 'a'), esc(2000), other, other, ''].join('\n')).t, 2000, 'records of other kinds are skipped');
eq(lastRecord([say(1000, 'a'), use(2000, 'S', {isSidechain: true})].join('\n')).t, 1000, 'sub-agents are skipped');
eq(lastRecord([say(1000, 'a'), '{"type":"user","sess'].join('\n')).t, 1000, 'a half-written last line is skipped');
ok(lastRecord(say(1000, 'a'), true) === null, 'cut text: its first line is not complete');

const pend = (...l) => lastRecord(l.join('\n')).pending === true;
ok(pend(use(1)) && !pend(use(1), result(2)), 'one call: open until its result');
ok(pend(use(1, 'A'), use(2, 'B'), result(3, '', 'A')) && pend(use(1, 'A'), use(2, 'B'), result(3, '', 'B')),
    'two calls at once, one is back: still open');
eq(lastRecord([use(1000, 'A'), use(2000, 'B'), result(3000, '', 'A')].join('\n')).t, 3000, '... and the time is the last record');
ok(!pend(use(1, 'A'), use(2, 'B'), result(3, '', 'A'), result(4, '', 'B')), 'both are back');
ok(pend(use(1, 'A'), result(2, '', 'A'), use(3, 'B'), use(4, 'C'), result(5, '', 'C')), 'only the first of the next round is open');
ok(pend(use(1), rec('assistant', 2, [{type: 'server_tool_use', id: 'S', name: 'advisor', input: {}}])) &&
    pend(use(1), rec('user', 2, [{type: 'text', text: 'note'}], {isMeta: true})) && pend(use(1), say(2, 'meanwhile')),
    'something else was written while the call is open');
ok(!pend(use(1), result(2), say(3, 'done')), 'a finished turn has nothing open');
ok(!pend(use(1, 'X'), esc(2), rec('user', 3, 'next')) && !pend(use(1, 'X'), rec('user', 3, 'next'), use(4), result(5)),
    'an old call without a result does not count in a later turn');

// ---------------------------------------------------------------- what it means
const NOW = 10_000_000, P = NOW - 60_000;
const j = (line, alive = true, promptAt = P) => judge({promptAt, alive, last: line ? lastRecord(line) : null}, NOW);
eq(j(null, false), {end: true, seenAt: 0}, 'process gone: ended');
eq(j(use(NOW - 1), false), {end: true, seenAt: 0}, 'process gone in the middle of a command: ended');
eq(j(null, null), {end: false, seenAt: 0}, 'nothing known: nothing changes');
eq(j(esc(NOW - 5000)), {end: true, seenAt: 0}, 'Esc: ended');
eq(j(esc(NOW - 5000, true)), {end: true, seenAt: 0}, 'Esc at a permission question: ended');
eq(j(esc(NOW - 5000), null), {end: true, seenAt: 0}, 'Esc is enough without a known process');
eq(j(esc(NOW - GRACE_MS + 1)).end, false, 'Esc just now: a queued message may go on');
eq(j(esc(P - 1)), {end: false, seenAt: 0}, 'an old Esc does not end the new prompt');
eq(j(say(NOW - 5000, 'API Error', {isApiErrorMessage: true, error: 'rate_limit'})).end, true, 'API error: ended');
eq(j(say(P - 5000, 'API Error', {isApiErrorMessage: true})).end, false, 'an old API error does not end the new prompt');
eq(j(use(NOW - 3_600_000)), {end: false, seenAt: NOW}, 'a command that runs for an hour: at work now');
eq(j(use(NOW - 3_600_000), null), {end: false, seenAt: NOW - 3_600_000}, '... but only with a living process');
eq(j(say(NOW - 9000, 'text')), {end: false, seenAt: NOW - 9000}, 'other records: at work at that time, not for ever');
eq(j(say(NOW + 9000, 'text')).seenAt, NOW, 'a clock that runs ahead');
{
    const idle = (line, since, alive = true) => judge({promptAt: P, alive, last: line ? lastRecord(line) : null, idleSince: since}, NOW).end;
    const prompt = rec('user', P, 'do it');
    ok(idle(prompt, NOW - 5000) && idle(null, NOW - 5000), 'idle, nothing in the log: Esc before Claude wrote anything');
    ok(!idle(prompt, 0) && !idle(prompt, P - 5000), 'not idle, or idle from before this prompt');
    ok(!idle(prompt, NOW - GRACE_MS + 1), 'idle just now: wait');
    ok(!idle(use(NOW - 5000), NOW - 5000), 'an open tool call may wait for a permission: never by the status');
}
// the words alone mean nothing: this text is also in logs that only quote it
eq(j(result(NOW - 5000, '[Request interrupted by user]')).end, false, 'quoted in a tool result');
eq(j(say(NOW - 5000, '[Request interrupted by user]')).end, false, 'said by Claude');

// ---------------------------------------------------------------- with files
const tmp = GLib.Dir.make_tmp('damla-watch-XXXXXX');
const path = (...p) => GLib.build_filenamev([tmp, ...p]);
const write = (text, ...p) => {
    GLib.mkdir_with_parents(GLib.path_get_dirname(path(...p)), 0o700);
    GLib.file_set_contents(path(...p), text);
};
const stat = (pid, comm, state = 'S', start = 500) =>
    write(`${pid} (${comm}) ${state} 1 1 1 0 -1 4194304 1 0 0 0 5 6 0 0 20 0 1 0 ${start} 1000 200 1`, 'proc', String(pid), 'stat');
const watch = () => new ClaudeWatch({root: path('claude'), proc: path('proc')});
const remove = f => {
    if (f.query_file_type(Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null) === Gio.FileType.DIRECTORY) {
        const en = f.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
        for (let i; (i = en.next_file(null));)
            remove(f.get_child(i.get_name()));
    }
    f.delete(null);
};
try {
    const now = Date.now();
    const s = {session: ID, pids: [90, 91, 92, 93], promptAt: now - 60_000};
    stat(90, 'python3');
    stat(91, 'claude');
    stat(92, 'terminal');
    stat(93, 'claude', 'S', 7);
    write('', 'claude', 'projects', 'other', 'x.jsonl');
    let w = watch();
    eq(await w.look(s), {end: false, seenAt: 0}, 'no log yet');
    write(`${use(now - 50_000)}\n`, 'claude', 'projects', '-p-x', `${ID}.jsonl`);
    let v = await w.look(s);
    ok(!v.end && v.seenAt >= now, 'the log appears later; a command runs');
    write([use(now - 50_000), result(now - 40_000), say(now - 30_000, 'ü'.repeat(200_000)), esc(now - 20_000), other, ''].join('\n'),
        'claude', 'projects', '-p-x', `${ID}.jsonl`);
    ok((await w.look(s)).end, 'Esc is found at the end of a long log');
    ok(!(await w.look({...s, promptAt: now})).end, 'a new prompt: a new look');
    // cut inside a record that is longer than the part that is read
    write([esc(now - 20_000), say(now - 10_000, 'x'.repeat(200_000))].join('\n'), 'claude', 'projects', '-p-x', `${ID}.jsonl`);
    eq(await watch().look(s), {end: false, seenAt: 0}, 'no complete record in the part that is read: unknown');
    write(`${use(now - 50_000)}\n`, 'claude', 'projects', '-p-x', `${ID}.jsonl`);

    w = watch();
    ok(!(await w.look(s)).end, 'running');
    stat(91, 'claude', 'S', 501);
    ok((await w.look(s)).end, 'the pid belongs to a new process: ended');
    stat(91, 'claude');
    w = watch();
    await w.look(s);
    stat(91, 'claude', 'Z');
    ok((await w.look(s)).end, 'a zombie: ended');
    stat(91, 'claude');
    w = watch();
    await w.look(s);
    remove(Gio.File.new_for_path(path('proc', '91')));
    ok((await w.look(s)).end, 'process gone: ended (not the claude further up)');
    eq((await watch().look({...s, pids: [90, 92, 12345]})).end, false, 'no claude process known: not ended');
    eq(await watch().look({session: ID, pids: undefined, promptAt: now}), {end: false, seenAt: now - 50_000}, 'no pids');

    // the id comes over D-Bus
    write(`${esc(now - 20_000)}\n`, 'secret.jsonl');
    write(`${esc(now - 20_000)}\n`, 'claude', 'secret.jsonl');
    for (const id of ['../../secret', '..', '', undefined, `${ID}/../${ID}`, 's1'])
        eq(await watch().look({session: id, pids: [], promptAt: now - 60_000}), {end: false, seenAt: 0}, `not a session id: ${id}`);
    eq(await new ClaudeWatch({root: path('nowhere'), proc: path('proc')}).look(s), {end: false, seenAt: 0}, 'no ~/.claude/projects');

    // the status file of the process
    const log = l => write(`${l}\n`, 'claude', 'projects', '-p-x', `${ID}.jsonl`);
    const status = o => write(typeof o === 'string' ? o : JSON.stringify({pid: 91, sessionId: ID, status: 'idle',
        statusUpdatedAt: now - 20_000, ...o}), 'claude', 'sessions', '91.json');
    const ends = async () => (await watch().look(s)).end;
    stat(91, 'claude');
    log(rec('user', now - 60_000, 'do it'));
    ok(!await ends(), 'no status file: nothing changes');
    status({});
    ok(await ends(), 'idle: ended');
    status({status: 'busy'});
    ok(!await ends(), 'busy');
    status({sessionId: 'x'});
    ok(!await ends(), 'the status of another session');
    for (const bad of ['', '{', 'null', '[]', '{"status":"idle"}'])
        ok((status(bad), !await ends()), `unreadable status: ${bad}`);
    status({statusUpdatedAt: 'soon'});
    ok(!await ends(), 'no time in it');
    status({});
    log(use(now - 30_000));
    ok(!await ends(), 'idle, but a tool call is open');

    w = watch();
    const p = w.look(s);
    w.destroy();
    let threw = false;
    try {
        await p;
    } catch (e) {
        threw = e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED) === true;
    }
    ok(threw, 'destroyed while looking: cancelled');
} catch (e) {
    fails++;
    print(`FAIL ${e}\n${e.stack}`);
} finally {
    remove(Gio.File.new_for_path(tmp));
}

print(fails ? `${fails} FAILED` : 'claudewatch ok');
imports.system.exit(fails ? 1 : 0);
