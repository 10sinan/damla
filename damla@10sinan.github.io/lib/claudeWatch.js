// Is a Claude Code session that has a drop still at work? The hook says when a
// prompt starts and when Claude is done, but not when you press Esc, close the
// terminal, or when Claude stops on an API error. Three things tell:
//
//   the process   the nearest ancestor of the hook that is called "claude"
//   the log       the last record of ~/.claude/projects/<project>/<session>.jsonl
//   the status    ~/.claude/sessions/<pid>.json says "idle". Not documented, so it only
//                 helps: an Esc before Claude wrote anything leaves no trace in the log
//
// Only read, only while there are drops (lib/claudeNotifier.js), nothing is sent.
// Whatever cannot be found or read changes nothing: the age limit of
// Sessions.prune() stays the rule then.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {parseActivity} from './claudeAgents.js';
import {listDir, parseProcStat, tryReadText} from './proc.js';

Gio._promisify(Gio.File.prototype, 'read_async', 'read_finish');
Gio._promisify(Gio.InputStream.prototype, 'read_bytes_async', 'read_bytes_finish');
Gio._promisify(Gio.InputStream.prototype, 'close_async', 'close_finish');

export const POLL_MS = 5000;
export const GRACE_MS = 2000;    // Claude goes on right after an Esc when a message was queued
const TAIL = 128 * 1024;         // bytes read from the end of the log
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const INTERRUPTED = '[Request interrupted by user';

/**
 * The last thing the session itself did (sub-agents are skipped), or null. `pending`: a
 * tool call has no result yet, also when another one of the same turn is back already.
 * @param {string} text   end of a log
 * @param {boolean} cut   the text starts in the middle of a line
 */
export function lastRecord(text, cut = false) {
    const lines = text.split('\n');
    const back = new Set();   // tool calls that have their result
    let last = null;
    for (let i = lines.length - 1; i >= (cut ? 1 : 0); i--) {
        const ev = parseActivity(lines[i]);
        if (!ev || ev.sidechain)
            continue;
        last ??= ev;
        if (ev.tool && !back.has(ev.tool.id)) {
            last.pending = true;
            break;
        }
        // only this turn's calls: an old one that never got a result says nothing. Other
        // records (text, thinking, server tools) may come while a call is still open.
        if (ev.prompt !== undefined || ev.failed)
            break;
        ev.results?.forEach(id => back.add(id));
    }
    return last;
}

/**
 * @param {number} promptAt      when the running prompt was sent
 * @param {boolean|null} alive   Claude's process; null = never found
 * @param {object|null} last     lastRecord()
 * @param {number} idleSince     Claude Code says it is idle since then; 0 = it does not say so
 * @param {number} now           all times: wall clock, ms
 * @returns {{end: boolean, seenAt: number}} end: it does not work any more.
 *   seenAt: the last time it surely did (0 = unknown)
 */
export function judge({promptAt, alive, last, idleSince = 0}, now) {
    if (alive === false)
        return {end: true, seenAt: 0};
    // never with an open tool call: it may be the one that waits for your permission
    if (!last?.pending && idleSince > promptAt && now - idleSince >= GRACE_MS)
        return {end: true, seenAt: 0};
    if (!last)
        return {end: false, seenAt: 0};
    const stopped = last.failed || last.prompt?.startsWith(INTERRUPTED);
    if (stopped)
        return {end: last.t > promptAt && now - last.t >= GRACE_MS, seenAt: 0};
    // A tool call without a result: a long command, or a sub-agent with its own log. Nothing
    // else counts as "still at work" for ever, or a lost "done" would leave its drop for good.
    if (last.pending && alive)
        return {end: false, seenAt: now};
    return {end: false, seenAt: Math.min(last.t, now)};
}

export class ClaudeWatch {
    /** @param {{root?: string, proc?: string}} [paths]  instead of ~/.claude and /proc, for the tests */
    constructor({root, proc = '/proc'} = {}) {
        this._root = root ?? GLib.build_filenamev([GLib.get_home_dir(), '.claude']);
        this._proc = proc;
        this._cancellable = new Gio.Cancellable();
        this._cache = new WeakMap();   // session object -> {proc, path, size, last}
    }

    /**
     * @param {{session: string, pids: number[], promptAt: number}} s  a new object for every prompt
     * @returns {Promise<{end, seenAt}>} see judge()
     */
    async look(s) {
        let c = this._cache.get(s);
        if (!c) {
            c = {proc: await this._findProcess(s.pids), path: null, size: -1, last: null};
            this._cache.set(s, c);
        }
        const alive = c.proc ? (await this._stat(c.proc.pid))?.start === c.proc.start : null;
        if (alive !== false)
            await this._readLog(s.session, c);
        const idleSince = alive && !c.last?.pending ? await this._idleSince(c.proc.pid, s.session) : 0;
        return judge({promptAt: s.promptAt, alive, last: c.last, idleSince}, Date.now());
    }

    async _idleSince(pid, session) {
        const text = await tryReadText(GLib.build_filenamev([this._root, 'sessions', `${pid}.json`]), this._cancellable);
        try {
            const o = JSON.parse(text);
            return o?.sessionId === session && o.status === 'idle' ? Number(o.statusUpdatedAt) || 0 : 0;
        } catch {
            return 0;
        }
    }

    /** A running "claude" process, or null (also for a zombie). */
    async _stat(pid) {
        const p = parseProcStat(await tryReadText(`${this._proc}/${pid}/stat`, this._cancellable) ?? '');
        return p?.comm === 'claude' && p.state !== 'Z' ? p : null;
    }

    /** `pids`: the hook and its ancestors, nearest first. */
    async _findProcess(pids) {
        for (const pid of pids ?? []) {
            const p = await this._stat(pid);
            if (p)
                return p;
        }
        return null;
    }

    async _readLog(session, c) {
        // the id comes over D-Bus: nothing but a UUID may become a part of a path
        if (!UUID.test(session ?? ''))
            return;
        try {
            c.path ??= await this._findLog(`${session}.jsonl`);
            if (!c.path)
                return;   // not written yet: look again next time
            const file = Gio.File.new_for_path(c.path);
            const size = (await file.query_info_async('standard::size', Gio.FileQueryInfoFlags.NONE,
                GLib.PRIORITY_LOW, this._cancellable)).get_size();
            if (size === c.size)
                return;
            const from = Math.max(0, size - TAIL);
            const last = lastRecord(await this._read(file, from, size - from), from > 0);
            c.size = size;
            c.last = last ?? c.last;
        } catch (e) {
            if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                throw e;
            c.path = null;   // moved or deleted: search again
        }
    }

    async _findLog(name) {
        const root = GLib.build_filenamev([this._root, 'projects']);
        for (const dir of await listDir(root, this._cancellable)) {
            const file = Gio.File.new_for_path(GLib.build_filenamev([root, dir, name]));
            try {
                await file.query_info_async('standard::type', Gio.FileQueryInfoFlags.NONE,
                    GLib.PRIORITY_LOW, this._cancellable);
                return file.get_path();
            } catch (e) {
                if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    throw e;
            }
        }
        return null;
    }

    async _read(file, from, length) {
        const stream = await file.read_async(GLib.PRIORITY_LOW, this._cancellable);
        try {
            stream.seek(from, GLib.SeekType.SET, null);
            const buf = new Uint8Array(length);
            let n = 0;
            while (n < length) {
                const part = (await stream.read_bytes_async(length - n, GLib.PRIORITY_LOW, this._cancellable)).toArray();
                if (!part.length)
                    break;
                buf.set(part, n);
                n += part.length;
            }
            return new TextDecoder().decode(buf.subarray(0, n));
        } finally {
            stream.close_async(GLib.PRIORITY_LOW, null).catch(() => {});
        }
    }

    destroy() {
        this._cancellable.cancel();
    }
}
