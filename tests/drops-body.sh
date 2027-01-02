#!/usr/bin/env bash
# Claude drops next to the centre pill (lib/drops.js, lib/dropLayer.js, lib/claudeNotifier.js).
# Run inside the private session of tests/headless-smoke.sh (about a minute):
#   BODY=tests/drops-body.sh tests/headless-smoke.sh 1 [screenshot-dir]
set -u

ev() {   # evaluate JS inside the shell, print the result without GVariant noise
    gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell \
        --method org.gnome.Shell.Eval "$1" 2>&1 |
        sed -E "s/^\(true, //; s/\)$//; s/\\\\//g; s/^'\"?//; s/\"?'$//"
}
shot() {   # name
    [ -n "$SHOTS" ] || return 0
    gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell/Screenshot \
        --method org.gnome.Shell.Screenshot.ScreenshotArea 800 0 320 40 false "$SHOTS/$1.png" >/dev/null
}
. "$CHECKS"
dset() { gsettings --schemadir "$HERE/$UUID/schemas" set "$SCHEMA" "$@"; }
hook() {   # event, session, [project]
    echo "{\"hook_event_name\":\"$1\",\"cwd\":\"/p/${3:-proj}\",\"session_id\":\"$2\",\"message\":\"Claude needs your permission to use Bash\"}" |
        python3 "$HERE/tools/damla-claude-hook"
}
EXT='Main.extensionManager.lookup("'"$UUID"'").stateObj'
C="$EXT._islands.find(i => i._id === 'center')"
NF="$EXT._features.find(f => f._sessions)"
drops() { ev "($C._drops?._field.drops ?? []).sort((a, b) => a.x - b.x).map(d => d.key + ':' + d.x.toFixed(0) + ':' + d.sag.toFixed(0)).join(' ')"; }
centre() { ev "Math.round($C.actor.x + $C._bg.x + $C._bg.width / 2)"; }
quiet() { ev "$C.endActivity(); true" >/dev/null; sleep 0.8; }

gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell enabled-extensions "['$HELPER', '$UUID']"
# this machine's own heat or full disk must not drop in between
dset events "['power', 'battery-low', 'wifi', 'bluetooth', 'privacy', 'lockkey', 'layout']"
gnome-shell --headless --wayland --wayland-display=di-wl-test --no-x11 --virtual-monitor 1920x1080 > "$SANDBOX/shell.log" 2>&1 &
SHELL_PID=$!
for i in $(seq 1 60); do
    gnome-extensions info "$UUID" 2>/dev/null | grep -q "State: ACTIVE\|State: ERROR" && break
    sleep 0.5
done
ev "Main.overview.hide()" >/dev/null
sleep 3
ev "Main.messageTray.getSources().forEach(s => s.destroy())" >/dev/null; sleep 1
MID="$(centre)"

echo "== a session starts"
expect "no session: no layer" "$(ev "String($C._drops)")" 'null'
# every drawn frame: x of the first drop
ev "globalThis.__x = []; globalThis.__spy = setInterval(() => { const d = $C._drops?._field.drops[0]; if (d) __x.push(+d.x.toFixed(1)); }, 15); true" >/dev/null
hook UserPromptSubmit s1 damla; sleep 0.9
ev "clearInterval(__spy); true" >/dev/null
expect "birth: starts in the pill, passes the neck, ends in place" "$(ev "[__x[0] < 3, __x.some(x => x > 0 && x < 9), __x.at(-1)].join(':')")" 'true:true:13'
echo "     x: $(ev "[...new Set(__x)].join(' ')")"
expect "name in the pill" "$(ev "$NF._name?.text + ':' + $NF._name?.visible + ':' + ($NF._name?.get_parent() === $C._compactRow)")" 'damla:true:true'
shot drops-name
expect "at rest: no clock" "$(ev "$C._drops.moving")" 'false'
expect "the pill stays in the middle (name)" "$(centre)" "$MID"
sleep 2.8
expect "name gone after 3 s, drop stays" "$(ev "String($NF._name) + ':' + String($C._accessory)") $(drops)" 'null:null s1:13:0'
expect "the pill stays in the middle (1 drop)" "$(centre)" "$MID"
shot drops-1

echo "== the pill glides to its new width (name in, name out)"
# every frame: left and right edge of the pill, the clock, the first drop (stage px)
ev "globalThis.__f = []; const CC = $C; const clock = CC._compactRow.get_children().find(c => c.style_class?.includes('di-clock-box')); globalThis.__fid = global.stage.connect('after-paint', () => { const l = CC.actor.x + CC._bg.x; __f.push([l, l + CC._bg.width, clock.get_transformed_position()[0], CC._drops ? CC.actor.x + CC._drops.actor.x + 20 : -1]); }); true" >/dev/null
hook UserPromptSubmit n1 uzunproje; sleep 4.6
ev "global.stage.disconnect(__fid); globalThis.__step = i => Math.round(Math.max(...__f.map((f, n) => n && f[i] >= 0 && __f[n - 1][i] >= 0 ? Math.abs(f[i] - __f[n - 1][i]) : 0))); true" >/dev/null
echo "     widths: $(ev "__f.map(f => Math.round(f[1] - f[0])).filter((w, i, a) => w !== a[i - 1]).join(' ')")"
expect "grows and shrinks over several widths" "$(ev "new Set(__f.map(f => Math.round(f[1] - f[0]))).size >= 8")" 'true'
expect "clock stays at the left edge (±1.5)" "$(ev "(o => Math.max(...o) - Math.min(...o) <= 1.5)(__f.map(f => f[2] - f[0]))")" 'true'
expect "drops stay at the right edge (±1.5)" "$(ev "__f.filter(f => f[3] >= 0).every(f => Math.abs(f[3] - f[1]) <= 1.5)")" 'true'
echo "     biggest step per frame (px): left $(ev "__step(0)") right $(ev "__step(1)") clock $(ev "__step(2)")"
expect "nothing left over" "$(ev "[$C._resizing, $C._compactBox.translation_x, $C._phase].join(':')")" 'false:0:closed'
hook Stop n1; sleep 0.9; quiet

echo "== it waits for you"
hook UserPromptSubmit s2 other; sleep 0.8
hook Notification s1 damla; sleep 0.8
expect "island opens as before" "$(ev "$C.activityKey + ':' + $C.mode")" 'claude:activity'
expect "drops hidden while it is open" "$(ev "$C._drops._shown + ':' + $C._drops.actor.opacity")" 'false:0'
quiet
expect "back on the closed pill" "$(ev "$C._drops._shown + ':' + $C._drops.actor.opacity")" 'true:255'
expect "waiting one hangs, order unchanged" "$(drops)" 's2:13:0 s1:26:1'
sleep 2.5; shot drops-waiting
hook UserPromptSubmit s1 damla; sleep 0.6
expect "a new prompt: working again" "$(drops)" 's2:13:0 s1:26:0'

echo "== it is done"
ev "globalThis.__t0 = Date.now(); globalThis.__open = 0; globalThis.__min = 99; globalThis.__spy = setInterval(() => { if (!__open && $C.mode === 'activity') __open = Date.now() - __t0; const d = $C._drops?._field.drops.find(d => d.key === 's1'); if (d) __min = Math.min(__min, d.x); }, 10); true" >/dev/null
hook Stop s1 damla; sleep 0.9
ev "clearInterval(__spy); true" >/dev/null
expect "the drop reaches the pill before the island opens" "$(ev "(__min < 2) + ':' + (__open >= 330)")" 'true:true'
expect "then 'Claude is done'" "$(ev "$C.activityKey")" 'claude'
quiet
expect "one drop left, moved up" "$(drops)" 's2:13:0'
hook Notification s1 damla; sleep 0.5
expect "done, then 'waiting for your input': no drop comes back" "$(ev "$NF._sessions.size") $(ev "$C.activityKey")" '1 claude'
quiet

echo "== stop and a new prompt at once; two done together"
hook UserPromptSubmit s1; sleep 0.8
ev "globalThis.__shown = []; globalThis.__show = $NF._show; $NF._show = function (e) { __shown.push(e.kind + ' ' + e.session); return __show.call(this, e); }; true" >/dev/null
ev "$NF._onEvent({kind: 'done', session: 's1', project: 'p', message: '', pids: []}); $NF._onEvent({kind: 'working', session: 's1', project: 'p', message: '', pids: []}); true" >/dev/null; sleep 0.9
expect "it runs again: no 'Claude is done'" "$(ev "__shown.length")" '0'
expect "one working drop" "$(drops)" 's1:13:0 s2:26:0'
ev "for (const s of ['s1', 's2']) $NF._onEvent({kind: 'done', session: s, project: s, message: '', pids: []}); true" >/dev/null; sleep 0.9
expect "both are announced" "$(ev "__shown.join(', ')")" 'done s1, done s2'
expect "no drops: layer gone, panel space given back" "$(ev "String($C._drops) + ':' + $C._dropsW")" 'null:0'
quiet; hook UserPromptSubmit s1; hook UserPromptSubmit s2; sleep 0.8
ev "__shown = []; $NF._onEvent({kind: 'done', session: 's1', project: 'a', message: '', pids: []}); $NF._onEvent({kind: 'waiting', session: 's2', project: 'b', message: 'needs your permission to use Bash', pids: []}); true" >/dev/null; sleep 0.8
expect "done, then another one waits: the later news stays" "$(ev "__shown.join(', ') + ' / ' + $NF._sub?.text.split(' ')[0]")" 'done s1, waiting s2 / b'
quiet; hook Stop s2; sleep 0.8; quiet
ev "delete $NF._show; true" >/dev/null

echo "== many sessions"
for i in 1 2 3 4 5 6 7; do hook UserPromptSubmit "m$i"; done; sleep 1
expect "five drops and +2" "$(ev "$C._drops.count + ':' + $C._drops._extra.text + ':' + $C._drops._extra.visible")" '5:+2:true'
hook Notification m1; sleep 0.4; quiet
expect "the oldest one waits: it is visible" "$(ev "$C._drops._field.drops.some(d => d.key === 'm1' && d.sag === 1)")" 'true'
sleep 2.5
expect "the pill stays in the middle (5 drops, +2)" "$(centre)" "$MID"
expect "drops start at the pill" "$(ev "Math.round($C._drops.actor.x + 20 - $C._bg.x - $C._bg.width)")" '0'
expect "the slot covers them" "$(ev "(s => s.x + s.width >= $C.actor.x + $C._drops.actor.x + $C._drops._extra.x + $C._drops._extra.width)($C._slot.anchor())")" 'true'
shot drops-many

echo "== opening the island over them"
ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 0.8
expect "expanded: hidden" "$(ev "$C._drops.actor.opacity")" '0'
hook Stop m7; sleep 0.3
expect "done while it is open: gone at once" "$(ev "$C._drops._field.drops.some(d => d.key === 'm7') + ':' + $C._drops.moving")" 'false:false'
ev "$C._hold(false); $C._collapseAll(false); true" >/dev/null; sleep 0.8; quiet
expect "closed: shown" "$(ev "$C._drops.actor.opacity")" '255'

echo "== permission buttons"
dset claude-permission-buttons true; sleep 1.5
NF="$EXT._features.find(f => f._sessions)"
expect "rebuilt island starts without drops" "$(ev "String($C._drops) + ':' + $NF._sessions.size")" 'null:0'
hook UserPromptSubmit s1; sleep 0.7
ask() { ev "globalThis.__ans = ''; $NF._onPermission({project: 'p', tool: 'Bash', summary: 'ls', pids: [], session: 's1'}, d => { globalThis.__ans = d; }); true" >/dev/null; sleep 1; }   # the buttons take no click in the first 0.8 s
btn() { ev "$C._activityInner.get_child().get_child_at_index(2).get_children()[$1].emit('clicked', 1); true" >/dev/null; sleep 1.5; }
state() { ev "__ans + ':' + $NF._sessions.get('s1').state"; }
ask; expect "asked: waiting" "$(state)" ':waiting'
btn 1; expect "allowed: working" "$(state)" 'allow:working'
ask; btn 0; expect "denied: working" "$(state)" 'deny:working'
ask; quiet; expect "closed without an answer: still waiting" "$(state)" 'ask:waiting'
ask; ev "$NF._onPermission({project: 'p', tool: 'Bash', summary: 'pwd', pids: [], session: 's1'}, () => {}); true" >/dev/null
btn 1; expect "allowed, but a second request waits: still waiting" "$(state)" 'allow:waiting'
btn 1; expect "both answered: working" "$(state)" 'allow:working'
ask; quiet
# two windows of one process, no title names the project: a guess must not count as "looked at"
ev "globalThis.__wins = ['x', 'y'].map(t => ({get_pid: () => 7, get_title: () => t, located_on_workspace: () => true})); global.display.list_all_windows = () => __wins; globalThis.__guess = [$NF._windowFor({pids: [7], project: 'p'}) === __wins[0], $NF._windowFor({pids: [7], project: 'p'}, true), $NF._windowFor({pids: [7], project: 'Y'}, true) === __wins[1]].join(':'); delete global.display.list_all_windows; true" >/dev/null
expect "several windows: only a sure match" "$(ev "__guess")" 'true::true'
# the guessed window (the first) is in front: that is no reason to keep the drop pale
ev "global.display.list_all_windows = () => __wins; Object.defineProperty(global.display, 'focus_window', {value: __wins[0], configurable: true}); globalThis.__e = (kind, project, session) => $NF._onEvent({kind, project, session, message: '', pids: [7]}); globalThis.__st = s => $NF._sessions.get(s)?.state; globalThis.__r = []; __e('working', 'p', 'w1'); __e('waiting', 'p', 'w1'); __r.push(__st('w1')); $NF._sessions.resume('w1'); $NF._onPermission({project: 'p', tool: 'Bash', summary: 'ls', pids: [7], session: 'w1'}, d => __r.push(d)); __r.push(__st('w1')); __e('working', 'x', 'w2'); __e('waiting', 'x', 'w2'); __r.push(__st('w2')); delete global.display.focus_window; true" >/dev/null
expect "guessed window in front: waiting; surely in front: not" "$(ev "__r.join(' ')")" 'waiting ask waiting working'
ev "__e('done', 'x', 'w2'); __e('waiting', 'y', 'w1'); true" >/dev/null; sleep 0.8
expect "a click opens the window of the text on screen" "$(ev "($NF._clickWin === __wins[1]) + ':' + $NF._sub?.text.split(' ')[0]")" 'true:y'
quiet
ev "__e('done', 'y', 'w1'); delete global.display.list_all_windows; true" >/dev/null; sleep 0.8; quiet
ev "globalThis.__w = $NF._windowFor; $NF._windowFor = () => global.display.focus_window; Object.defineProperty(global.display, 'focus_window', {value: {}, configurable: true}); $NF._onFocus(); delete global.display.focus_window; delete $NF._windowFor; true" >/dev/null
expect "looked at its window: working" "$(ev "$NF._sessions.get('s1').state")" 'working'

echo "== the island is hidden while a drop flows back"
hook UserPromptSubmit h1; sleep 0.8
ev "$NF._sessions.clear(); $NF._syncDrops(); $C.actor.hide(); globalThis.__h = [$C._drops?.count, $C._bg.mapped, $C._content.mapped].join(':'); $C.actor.show(); true" >/dev/null; sleep 0.5
expect "jumped to the end, everything unmapped" "$(ev "__h")" '0:false:false'
hook UserPromptSubmit s1; sleep 0.8
expect "shown again: works as before" "$(drops)" 's1:13:0'

echo "== animations off"
gsettings set org.gnome.desktop.interface enable-animations false; sleep 0.4
hook UserPromptSubmit s3; sleep 0.25
expect "in place at once, no clock" "$(drops) $(ev "$C._drops.moving")" 's3:13:0 s1:26:0 false'
hook Stop s3; sleep 0.25
expect "done: gone and announced at once" "$(drops) $(ev "$C.activityKey")" 's1:13:0 claude'
quiet
gsettings reset org.gnome.desktop.interface enable-animations; sleep 0.3

echo "== breathing"
paints() { ev "globalThis.__n = 0; globalThis.__pid = $C._drops._area.connect('repaint', () => __n++); true" >/dev/null; sleep 1; ev "$C._drops._area.disconnect(__pid); __n"; }
breath() { ev "$C._drops.breathing + ':' + $C._drops.moving"; }
expect "a working drop breathes, nothing moves" "$(breath)" 'true:false'
n="$(paints)"; expect "a few repaints per second ($n)" "$([ "$n" -ge 3 ] && [ "$n" -le 7 ] && echo yes)" 'yes'
for i in 1 2 3; do sleep 0.7; shot "breath-$i"; done
hook Notification s1; sleep 0.8; quiet
expect "only a waiting drop: still" "$(breath) $(paints)" 'false:false 0'
hook UserPromptSubmit s1; sleep 0.6
expect "working again: breathes again" "$(breath)" 'true:false'
ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 0.6
expect "island open: still" "$(breath)" 'false:false'
ev "$C._hold(false); $C._collapseAll(false); true" >/dev/null; sleep 0.8; quiet
expect "closed: breathes" "$(breath)" 'true:false'
ev "$C.actor.hide(); globalThis.__b = $C._drops.breathing; $C.actor.show(); true" >/dev/null; sleep 0.3
expect "hidden: still, shown: breathes" "$(ev "__b") $(breath)" 'false true:false'
gsettings set org.gnome.desktop.interface enable-animations false; sleep 0.4
expect "animations off: still and bright" "$(breath) $(ev "$C._drops._breathT0")" 'false:false 0'
gsettings reset org.gnome.desktop.interface enable-animations; sleep 0.4
expect "animations on: breathes" "$(breath)" 'true:false'

echo "== ended without a word"
NF="$EXT._features.find(f => f._sessions)"
LOGS="$SANDBOX/logs"; mkdir -p "$LOGS/projects/-p" "$LOGS/sessions"
printf '#!/bin/bash\nmkfifo "$0.f"; exec 3<>"$0.f"; read -u 3\n' > "$SANDBOX/claude"; chmod +x "$SANDBOX/claude"
"$SANDBOX/claude" & CLAUDE=$!
sleep 0.3; expect "the stand-in is called claude" "$(cat /proc/$CLAUDE/comm)" 'claude'
U1=11111111-1111-4111-8111-111111111111; U2=22222222-2222-4222-8222-222222222222
# session, seconds from now, content, [more fields]: the last record of its log
log() { printf '{"type":"%s","sessionId":"%s","cwd":"/p","isSidechain":false,"timestamp":"%s","message":{"content":[%s]}%s}\n' \
    "$3" "$1" "$(date -u -d "$2 seconds" +%FT%T.000Z)" "$4" "${5:-}" >> "$LOGS/projects/-p/$1.jsonl"; }
ESC='{"type":"text","text":"[Request interrupted by user]"}'
start() { ev "$NF._onEvent({kind: 'working', session: '$1', project: 'p', message: '', pids: [$CLAUDE]}); true" >/dev/null; }
back() { ev "$NF._sessions.get('$1').promptAt -= $2 * 1000; true" >/dev/null; }   # as if sent that long ago
poll() { ev "$NF._poll(); true" >/dev/null; sleep 0.9; }
here() { ev "[$NF._sessions.get('$U1'), $NF._sessions.get('$U2')].map(s => s?.state ?? '-').join(' ') + ' / ' + String($C.activityKey)"; }
ev "$NF._watch._root = '$LOGS'; globalThis.__shown = 0; $NF._show = () => __shown++; true" >/dev/null
log $U1 -90 user "$ESC"; start $U1; start $U2; sleep 0.8; poll
expect "an old Esc does not end a new prompt" "$(here)" 'working working / null'
back $U1 60; log $U1 -10 user "$ESC"; poll
expect "Esc: its drop is gone, no news" "$(here) $(ev "__shown")" '- working / null 0'
expect "one drop less on the screen" "$(ev "$C._drops._field.drops.some(d => d.key === '$U1')")" 'false'
start $U1; sleep 0.5; expect "a new prompt brings it back" "$(here)" 'working working / null'
back $U1 60; log $U1 -10 user "$ESC"; log $U1 -9 assistant '{"type":"text","text":"on"}'; poll
expect "Claude went on after the Esc" "$(here)" 'working working / null'
log $U1 -8 assistant '{"type":"text","text":"API Error"}' ',"isApiErrorMessage":true'; poll
expect "API error: gone" "$(here)" '- working / null'
ev "$NF._onEvent({kind: 'waiting', session: '$U2', project: 'p', message: '', pids: [$CLAUDE]}); true" >/dev/null
back $U2 60; log $U2 -5 user "$ESC"; poll
expect "Esc while it waits for you: gone" "$(here)" '- - / null'
start $U1; start $U2; sleep 0.4
log $U1 -7000 assistant '{"type":"tool_use","id":"t","name":"Bash","input":{}}'; log $U2 -7000 assistant '{"type":"text","text":"x"}'
ev "for (const u of ['$U1', '$U2']) { $NF._sessions.get(u).since -= 3600e3; $NF._sessions.get(u).seen = undefined; } true" >/dev/null; poll
expect "an hour old: stays with a running command, else goes" "$(here)" 'working - / null'
start $U2; sleep 0.4; back $U2 60
printf '{"sessionId":"%s","status":"idle","statusUpdatedAt":%s000}' $U2 "$(date -d '-10 seconds' +%s)" > "$LOGS/sessions/$CLAUDE.json"; poll
expect "Esc before Claude wrote anything (idle): gone" "$(here)" 'working - / null'
rm "$LOGS/sessions/$CLAUDE.json"
# a new prompt while the check reads: the old answer must not end it
ev "globalThis.__look = $NF._watch.look; $NF._watch.look = async function (s) { $NF._watch.look = __look; $NF._onEvent({kind: 'working', session: s.key, project: 'p', message: '', pids: []}); return {end: true, seenAt: 0}; }; true" >/dev/null
ev "$NF._sessions.list().filter(s => s.key !== '$U1').forEach(s => $NF._sessions.done(s.key)); true" >/dev/null
ev "$NF._poll(); true" >/dev/null; sleep 0.3
expect "a new prompt during the check: stays" "$(here)" 'working - / null'
start $U1; start $U2; sleep 0.5
kill $CLAUDE; wait $CLAUDE 2>/dev/null; sleep 6
expect "terminal closed: gone within the usual check (no call from the test)" "$(here)" '- - / null'
expect "nobody left: no more checks, no layer" "$(ev "$NF._pollTimer.active + ':' + String($C._drops)")" 'false:null'
ev "delete $NF._show; true" >/dev/null
hook UserPromptSubmit s1; sleep 0.8

echo "== with music, then with liquid glass"
EDGE="Math.round($C._drops.actor.x + 20 - $C._bg.x - $C._bg.width)"
mkdir -p "$SANDBOX/art"; python3 "$HERE/tests/fake-player.py" "$SANDBOX/art" & FAKE=$!
sleep 2.5; quiet
W0="$(ev "Math.round($C._bg.width)")"
expect "music in the pill: drop next to it, pill in the middle" "$(drops) $(ev "$EDGE") $(centre)" "s1:13:0 0 $MID"
expect "music is really there" "$(ev "$C._modules.find(m => m.constructor.id === 'music')._compact.visible + ':' + ($W0 > 100)")" 'true:true'
shot drops-music
kill $FAKE; sleep 3.5   # the card is held for 2 s (gap between songs)
expect "music gone: drop follows the narrower pill" "$(ev "$EDGE + ':' + ($C._bg.width < $W0)")" '0:true'
dset liquid-glass true; sleep 1.5
NF="$EXT._features.find(f => f._sessions)"
hook UserPromptSubmit g1; sleep 0.9
expect "glass: drops between the glass and the pill" "$(ev "(k => k.indexOf($C._glass.actor) < k.indexOf($C._drops.actor) && k.indexOf($C._drops.actor) < k.indexOf($C._bg))($C._root.get_children())")" 'true'
sleep 2.6; shot drops-glass
hook Stop g1; sleep 0.9
expect "glass: done as usual" "$(ev "$C.activityKey + ':' + String($C._drops)")" 'claude:null'
quiet

if [ -n "$SHOTS" ]; then   # still frames of the movement, for the eye
    ev "$NF._sessions.clear(); $NF._syncDrops(); true" >/dev/null; sleep 4
    ev "globalThis.__L = $C._drops; true" >/dev/null
    for ms in 60 140 200 260 340 520; do
        ev "$C.setDrops([], 0, false); $C.setDrops([{key: 'f', state: 'working'}]); (l => { l._tl.stop(); l._field.step($ms); l._area.queue_repaint(); })($C._drops); true" >/dev/null; sleep 0.2
        shot "birth-$ms"
    done
    ev "$C.setDrops([], 0, false); true" >/dev/null
fi

echo "== the shell stops while a drop is moving"
hook UserPromptSubmit s9
finish_shell "$SHELL_PID"
