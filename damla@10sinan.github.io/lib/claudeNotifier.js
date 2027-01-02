// Claude Code notifications in the centre island: when Claude finishes or
// waits for you (permission / input), the island grows like a notification
// preview with a wavy orange outline. Not shown while Claude's own window
// (VS Code / terminal) is focused, or while Do Not Disturb is on. In fullscreen
// the island is hidden: the latest notification is shown when that ends.
// While Claude works, its session is a drop next to the pill (lib/drops.js);
// the drop turns orange and hangs while Claude waits for you. A session that was
// stopped or closed says nothing: lib/claudeWatch.js finds out, its drop just goes.
// Colour only: no Claude logo is drawn.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {ClaudeBridge} from './claudeBridge.js';
import {ClaudeWatch, POLL_MS} from './claudeWatch.js';
import {Timer} from './disposer.js';
import {Sessions, pickDrops} from './drops.js';
import {_, _f} from './i18n.js';
import * as C from './constants.js';

const ORANGE = [217, 119, 87];
const LIGHT = [255, 186, 150];
const NAME_MS = 3000;     // the project's name in the pill when a session starts
export const MAX_QUEUED_PERMISSIONS = 8;   // waiting behind the one on screen
const PERMISSION_ARM_MS = 800;   // Allow / Deny take no click before this: it was meant for what was there before

const nowMs = () => GLib.get_monotonic_time() / 1000;

export class ClaudeNotifier {
    constructor(island, config = {}) {
        this._island = island;
        this._config = config;
        this._notif = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
        this._sessions = new Sessions();
        this._watch = new ClaudeWatch();
        this._pollTimer = new Timer();
        this._polling = false;
        this._clickWin = null;            // the window a click on the notification opens
        this._name = null;                // label in the pill while a new session's name shows
        this._nameTimer = new Timer();
        this._done = new Map();           // session -> {timer, ev}: "Claude is done" waits for its drop to flow back
        this._missed = null;              // {key, ev} that came in fullscreen (the latest one)
        this._perm = [];   // queued permission requests [{req, reply, win}]
        this._permShown = null;
        this._nextTimer = new Timer();   // pause before the next queued permission request
        this._bridge = new ClaudeBridge(ev => this._onEvent(ev), (req, reply) => this._onPermission(req, reply));
        // last: nobody disconnects it if the bridge above throws
        this._focusId = global.display.connect('notify::focus-window', () => this._onFocus());
        this._fullscreenId = global.display.connect('in-fullscreen-changed', () => this._onFullscreen());
    }

    _onEvent(ev) {
        const key = ev.session || ev.project;
        if (ev.kind === 'working') {
            this._cancelDone(key);   // it already runs again
            this._forgetMissed(key);
            const born = this._sessions.working(key,
                {project: ev.project, pids: ev.pids, session: ev.session, promptAt: Date.now()}, nowMs());
            this._syncDrops();
            this._pollTimer.schedule(100, () => this._poll());   // finds the process while it is surely there
            if (born)
                this._showName(ev.project);
            return;
        }
        if (ev.kind === 'waiting') {
            this._markWaiting(key, ev);
            // both use the same activity: a "done" from before must not replace this one later
            this._flushDone();
            this._show(ev);
            return;
        }
        this._cancelDone(key);
        // The notification hides the drops: let this one flow back into the pill first.
        // One timer per session: two may finish together.
        const ms = this._sessions.done(key) ? this._syncDrops() : 0;
        if (!ms) {
            this._show(ev);
            return;
        }
        const timer = new Timer();
        this._done.set(key, {timer, ev});
        timer.schedule(ms, () => {
            this._done.delete(key);
            this._show(ev);
        });
    }

    _cancelDone(key) {
        this._done.get(key)?.timer.clear();
        this._done.delete(key);
    }

    /** Show the waiting "Claude is done" notifications now, in the order they came. */
    _flushDone() {
        for (const [key, {ev}] of [...this._done]) {
            this._cancelDone(key);
            this._show(ev);
        }
    }

    // ------------------------------------------------------------ permission buttons

    /**
     * Claude Code asks for permission (PermissionRequest hook, waiting on D-Bus).
     * Shown only when the setting is on, you are not already looking at
     * Claude's window and Do Not Disturb is off; otherwise the answer is
     * 'ask' and Claude Code shows its own dialog. Allow / Deny need a mouse
     * click; nothing is ever approved automatically.
     */
    _onPermission(req, reply) {
        // nothing to show = nothing to approve: no blind Allow (the hook already skips these)
        if (!this._island || !this._config?.claudePermissionButtons || !this._notif.get_boolean('show-banners') ||
            !req.summary) {
            reply('ask');
            return;
        }
        const key = req.session || req.project;
        this._markWaiting(key, req);
        const win = this._windowFor({pids: req.pids, project: req.project});
        if (this._isFocused(win)) {
            reply('ask');
            return;
        }
        // Any process of this user can call the D-Bus method: a flood of
        // requests must not pile up without end. Real Claude sessions rarely
        // wait on more than one or two at once; the rest get Claude Code's dialog.
        if (this._perm.length >= MAX_QUEUED_PERMISSIONS) {
            reply('ask');
            return;
        }
        this._perm.push({req, reply, win, key});
        this._nextPermission();
    }

    _nextPermission() {
        if (this._permShown || !this._perm.length || !this._island)
            return;
        const item = this._perm.shift();
        this._permShown = item;
        let answered = false;
        const answer = decision => {
            if (answered)
                return;
            answered = true;
            item.reply(decision);
            this._permShown = null;
            // 'ask': Claude Code's own dialog is open now, it still waits for you. So does a
            // session with another request in the queue.
            if (decision !== 'ask' && !this._perm.some(p => p.key === item.key) &&
                this._sessions.resume(item.key))
                this._syncDrops();
            this._island?.endActivity('claude-permission');
            // the next waiting request, after the island has settled
            this._nextTimer.schedule(450, () => this._nextPermission());
        };
        item.answer = answer;
        const shown = this._island.showActivity('claude-permission', {
            priority: 3,
            duration: 45000,
            leaveMs: 20000,     // moving the pointer away must not cancel it quickly
            build: () => this._buildPermission(item),
            update: () => {},
            onEnd: () => {
                this._island?.setOutlineEffect(null);
                // closed / timed out / replaced without a click: Claude Code's own dialog decides
                if (!answered)
                    answer('ask');
            },
        }, item);
        if (!shown) {
            answered = true;
            this._permShown = null;
            item.reply('ask');
            this._nextPermission();
            return;
        }
        this._island.setOutlineEffect({color: ORANGE, color2: LIGHT, amp: 2.4, speed: 1.4, wavelength: 28});
        // on screen only from here on: before, ease() would finish at once
        item.buttons?.set_opacity(90);
        item.buttons?.ease({opacity: 255, duration: PERMISSION_ARM_MS, mode: C.EASE_LEAVE});
    }

    _buildPermission(item) {
        const {req, answer} = item;
        const box = new St.BoxLayout({style_class: 'di-claude-perm', orientation: Clutter.Orientation.VERTICAL});
        const head = new St.BoxLayout({style_class: 'di-event di-claude-event', y_align: Clutter.ActorAlign.CENTER});
        const badge = new St.Bin({style_class: 'di-claude-badge', y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({icon_size: 18, icon_name: 'dialog-password-symbolic'})});
        const col = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        col.add_child(new St.Label({style_class: 'di-event-title',
            text: _f('Claude wants to use %s', req.tool || _('a tool'))}));
        const sub = new St.Label({style_class: 'di-event-sub', text: req.project});
        sub.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        col.add_child(sub);
        head.add_child(badge);
        head.add_child(col);
        box.add_child(head);

        if (req.summary) {
            // wrapped, never ellipsized: what you allow must be fully visible
            // (the hook sends at most 120 characters, so this stays a few lines)
            const cmd = new St.Label({style_class: 'di-claude-cmd', text: req.summary});
            cmd.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
            cmd.clutter_text.line_wrap = true;
            cmd.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
            box.add_child(cmd);
        }
        const row = new St.BoxLayout({style_class: 'di-claude-btnrow'});
        const deny = new St.Button({style_class: 'di-claude-btn di-claude-deny', label: _('Deny'),
            can_focus: false, x_expand: true});
        const allow = new St.Button({style_class: 'di-claude-btn di-claude-allow', label: _('Allow'),
            can_focus: false, x_expand: true});
        // The question can take the place of an open panel, right under a pointer that is about to click.
        const from = nowMs() + PERMISSION_ARM_MS;
        deny.connect('clicked', () => nowMs() >= from && answer('deny'));
        allow.connect('clicked', () => nowMs() >= from && answer('allow'));
        row.add_child(deny);
        row.add_child(allow);
        box.add_child(row);
        item.buttons = row;
        row.connect('destroy', () => {
            item.buttons = null;
        });
        box.add_child(new St.Label({style_class: 'di-claude-perm-hint',
            text: _('No answer: Claude Code asks as usual')}));
        return box;
    }

    // ------------------------------------------------------------ the drops next to the pill

    /** @returns {number} ms until a finished session's drop has flowed back (0: nothing moves) */
    _syncDrops() {
        if (!this._island)
            return 0;
        const {drops, extra} = pickDrops(this._sessions.list());
        return this._island.setDrops(drops, extra);
    }

    /** Sessions that ended without a word (Esc, closed terminal, API error) lose their drop. */
    async _poll() {
        if (this._polling)
            return;   // the running one schedules the next
        this._polling = true;
        try {
            let changed = false;
            for (const s of this._sessions.list()) {
                const {end, seenAt} = await this._watch.look(s);
                if (!this._island)
                    return;
                if (this._sessions.get(s.key) !== s)
                    continue;   // done, or a new prompt, while we looked
                if (end) {
                    changed = this._sessions.done(s.key) || changed;
                    this._forgetMissed(s.key);
                } else if (seenAt)
                    this._sessions.seen(s.key, nowMs() - (Date.now() - seenAt));
            }
            changed = this._sessions.prune(nowMs()) || changed;
            if (changed)
                this._syncDrops();
        } catch (e) {
            if (!this._island)
                return;   // cancelled by destroy()
            console.warn(`[damla] claude session check failed: ${e.message}`);
        } finally {
            this._polling = false;
        }
        if (this._sessions.size)
            this._pollTimer.schedule(POLL_MS, () => this._poll(), true);
    }

    /** Its drop calls you, unless you are surely looking at that window (a guess is not enough). */
    _markWaiting(key, {pids, project}) {
        if (!this._isFocused(this._windowFor({pids, project}, true)) && this._sessions.waiting(key, nowMs()))
            this._syncDrops();
    }

    /** You are looking at Claude's window now: its drop no longer has to call you. */
    _onFocus() {
        const focus = global.display.focus_window;
        if (!focus)
            return;
        if (this._missed && this._windowFor(this._missed.ev, true) === focus)
            this._missed = null;
        let changed = false;
        for (const s of this._sessions.list()) {
            if (s.state === 'waiting' && this._windowFor(s, true) === focus)
                changed = this._sessions.resume(s.key) || changed;
        }
        if (changed)
            this._syncDrops();
    }

    /** Fullscreen ended: what came meanwhile, unless it is out of date (_forgetMissed, _onFocus). */
    _onFullscreen() {
        if (!this._missed || !this._island?.visible)
            return;
        const {ev} = this._missed;
        this._missed = null;
        this._show(ev);
    }

    _forgetMissed(key) {
        if (this._missed?.key === key)
            this._missed = null;
    }

    /** The project of a session that just started, in the pill for a moment. */
    _showName(project) {
        if (!this._island || !project)
            return;
        let label = this._name;
        if (!label) {
            label = this._name = new St.Label({style_class: 'di-claude-name', opacity: 0,
                y_align: Clutter.ActorAlign.CENTER});
            label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            label.connect('destroy', () => {
                if (this._name === label)
                    this._name = null;
            });
        }
        label.text = project;
        this._island.setCompactAccessory(label);   // also re-measures the pill
        label.ease({opacity: 255, duration: C.FADE_IN_MS, mode: C.EASE_FADE});
        this._nameTimer.schedule(NAME_MS, () => this._hideName());
    }

    _hideName() {
        const label = this._name;
        this._name = null;
        // a name that came meanwhile has replaced (and destroyed) this label
        label?.ease({opacity: 0, duration: C.FADE_OUT_MS, mode: C.EASE_FADE, onComplete: () => {
            if (!this._name)
                this._island?.setCompactAccessory(null);
        }});
    }

    /**
     * The window Claude runs in: one whose process is an ancestor of the hook.
     * @param {boolean} [sure]  null instead of a guess when one process has several windows
     *   and no title names the project
     */
    _windowFor(ev, sure = false) {
        const pids = new Set(ev.pids);
        if (!pids.size)
            return null;
        const wins = global.display.list_all_windows().filter(w => pids.has(w.get_pid()));
        if (wins.length <= 1)
            return wins[0] ?? null;
        const p = ev.project.toLowerCase();
        return wins.find(w => (w.get_title() ?? '').toLowerCase().includes(p)) ?? (sure ? null : wins[0]);
    }

    /** Is this window in front of you right now? */
    _isFocused(win) {
        return !!win && win === global.display.focus_window &&
            win.located_on_workspace(global.workspace_manager.get_active_workspace());
    }

    _show(ev) {
        if (!this._island)
            return;
        if (!this._notif.get_boolean('show-banners'))
            return;   // Do Not Disturb (also during meeting mode)
        const win = this._windowFor(ev);
        if (this._isFocused(win))
            return;   // you are already looking at Claude
        if (!this._island.visible) {
            this._missed = {key: ev.session || ev.project, ev};
            return;
        }
        const permission = /permission/i.test(ev.message);
        const view = {
            kind: ev.kind,
            title: ev.kind === 'done' ? _('Claude is done')
                : permission ? _('Claude needs permission') : _('Claude is waiting for you'),
            sub: [ev.project, this._translate(ev.message)].filter(Boolean).join(' · '),
        };
        // not in the closure below: a second event updates the same activity, whose onClick stays
        this._clickWin = win;
        const shown = this._island.showActivity('claude', {
            priority: 2,
            duration: ev.kind === 'done' ? 6000 : 15000,
            build: () => this._build(),
            update: v => this._update(v),
            onClick: () => {
                const w = this._clickWin;
                if (w && !w.is_override_redirect?.())
                    Main.activateWindow(w);
            },
            onEnd: () => this._island?.setOutlineEffect(null),
        }, view);
        if (shown) {
            this._island.setOutlineEffect(ev.kind === 'done'
                ? {color: ORANGE, color2: LIGHT, amp: 1.3, speed: 0.8, wavelength: 36}
                : {color: ORANGE, color2: LIGHT, amp: 1.9, speed: 1.4, wavelength: 30});
        }
    }

    /** Claude Code's messages are English; the usual ones get a translation. */
    _translate(msg) {
        let m = /needs your permission to use (.+)$/i.exec(msg);
        if (m)
            return _f('wants to use %s', m[1]);
        if (/waiting for your input/i.test(msg))
            return _('waiting for your reply');
        return msg;
    }

    _build() {
        const box = new St.BoxLayout({style_class: 'di-event di-claude-event', y_align: Clutter.ActorAlign.CENTER});
        this._badge = new St.Bin({style_class: 'di-claude-badge', y_align: Clutter.ActorAlign.CENTER});
        this._icon = new St.Icon({icon_size: 18, icon_name: 'utilities-terminal-symbolic'});
        this._badge.set_child(this._icon);
        const col = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        this._title = new St.Label({style_class: 'di-event-title'});
        this._sub = new St.Label({style_class: 'di-event-sub'});
        this._sub.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        col.add_child(this._title);
        col.add_child(this._sub);
        box.add_child(this._badge);
        box.add_child(col);
        box.connect('destroy', () => {
            this._badge = this._icon = this._title = this._sub = null;
        });
        return box;
    }

    _update(v) {
        if (!this._title)
            return;
        this._title.text = v.title;
        this._sub.text = v.sub;
        this._icon.icon_name = v.kind === 'done' ? 'object-select-symbolic' : 'utilities-terminal-symbolic';
        // a little pop on the badge every time a new event arrives
        this._badge.set_pivot_point(0.5, 0.5);
        this._badge.set_scale(0.6, 0.6);
        this._badge.ease({scale_x: 1, scale_y: 1, duration: C.POP_MS, mode: C.EASE_POP});
    }

    destroy() {
        for (const {reply} of this._perm ?? [])
            reply('ask');
        this._perm = [];
        this._permShown?.answer?.('ask');   // schedules the next request ...
        this._permShown = null;
        this._nextTimer?.clear();           // ... which must not outlive us
        this._pollTimer.clear();
        this._watch.destroy();
        if (this._focusId) {
            global.display.disconnect(this._focusId);
            this._focusId = 0;
        }
        if (this._fullscreenId) {
            global.display.disconnect(this._fullscreenId);
            this._fullscreenId = 0;
        }
        this._missed = null;
        for (const key of [...this._done.keys()])
            this._cancelDone(key);
        this._nameTimer.clear();
        this._sessions.clear();
        this._island?.setDrops([], 0, false);
        if (this._name)
            this._island?.setCompactAccessory(null);
        this._name = this._clickWin = null;
        this._bridge?.destroy();
        this._bridge = null;
        if (this._island?.activityKey === 'claude')
            this._island.endActivity('claude');
        this._island?.setOutlineEffect(null);
        this._island = null;
        this._notif = null;
    }
}
