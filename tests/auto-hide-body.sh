#!/usr/bin/env bash
# Setting auto-hide: the islands stay in the top edge, the nearest one drops out for the pointer.
# A real (virtual) pointer moves here, so GNOME's pointer watcher is part of the test.
# Run inside the private session of tests/headless-smoke.sh:
#   BODY=tests/auto-hide-body.sh tests/headless-smoke.sh 1 [screenshot-dir]
set -u

ev() {
    gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell \
        --method org.gnome.Shell.Eval "$1" 2>&1 |
        sed -E "s/^\(true, //; s/\)$//; s/\\\\//g; s/^'\"?//; s/\"?'$//"
}
shot() {
    [ -n "$SHOTS" ] || return 0
    gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell/Screenshot \
        --method org.gnome.Shell.Screenshot.ScreenshotArea "$2" "$3" "$4" "$5" false "$SHOTS/$1.png" >/dev/null
}
. "$CHECKS"
dset() { gsettings --schemadir "$HERE/$UUID/schemas" set "$SCHEMA" "$@"; }
dreset() { gsettings --schemadir "$HERE/$UUID/schemas" reset "$SCHEMA" "$1"; }
EXT='Main.extensionManager.lookup("'"$UUID"'").stateObj'
ISL="$EXT._islands"
C="$ISL.find(i => i._id === 'center')"
ST="$ISL.find(i => i._id === 'stats')"
Q="$ISL.find(i => i._id === 'qs')"
WATCH="$EXT._features.find(f => f.constructor.name === 'EdgeReveal')"
STAGES="[$ST, $C, $Q].map(i => i._stage).join()"

gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell enabled-extensions "['$HELPER', '$UUID']"
# this machine's own events (heat, charger, headset ...) must not drop in between
dset events "[]"
gnome-shell --headless --wayland --wayland-display=di-wl-test --no-x11 --virtual-monitor 1920x1080 > "$SANDBOX/shell.log" 2>&1 &
SHELL_PID=$!
for i in $(seq 1 60); do
    gnome-extensions info "$UUID" 2>/dev/null | grep -q "State: ACTIVE\|State: ERROR" && break
    sleep 0.5
done
sleep 2
# the welcome dialog holds a grab that keeps hover from every other actor; the pointer starts in the hot corner
ev "Main.layoutManager.modalDialogGroup.get_children().forEach(d => d.close?.()); true" >/dev/null
ev "globalThis.__ptr = imports.gi.Clutter.get_default_backend().get_default_seat().create_virtual_device(imports.gi.Clutter.InputDeviceType.POINTER_DEVICE); globalThis.__mv = (x, y) => __ptr.notify_absolute_motion(global.get_current_time() * 1000, x, y); true" >/dev/null
# the first move of a new device can lose one axis: repeat until the pointer is there, away from every island
for i in $(seq 1 20); do
    ev "__mv(960, 1000 - $i); true" >/dev/null; sleep 0.2
    [ "$(ev "global.get_pointer().slice(0, 2).join()")" = "960,$((1000 - i))" ] && break
done
ev "Main.overview.hide(); true" >/dev/null; sleep 2
ev "Main.messageTray.getSources().forEach(s => s.destroy()); true" >/dev/null; sleep 1
mv() { ev "__mv($1, $2); true" >/dev/null; }
away() { mv 960 1000; sleep "${1:-1.6}"; }
# every painted frame of an island: stage, size of the body, is its content on screen, mode, are its sides and shoulders on whole pixels,
# is its content visible although the pill is too narrow for it
rec() { ev "globalThis.__f = []; const i = $1; globalThis.__fid = global.stage.connect('after-paint', () => __f.push([i._stage, Math.round(i._bg.width), Math.round(i._bg.height), i._compactBox.mapped, i.mode, [i._bg.x, i._bg.width, i._shoulder].every(Number.isInteger), i.mode === 'compact' && i._compactBox.mapped && i._compactBox.opacity > 0 && i._bg.width < 0.85 * i._rects.compact.w])); true" >/dev/null; }
stop() { ev "global.stage.disconnect(__fid); true" >/dev/null; }

echo "== off (default): nothing changes"
expect "all out, no watcher" "$(ev "$STAGES + ' ' + !!$WATCH")" "shown,shown,shown false"
HB="JSON.stringify([$ST, $C, $Q].map(i => [i._hb.y, i._hb.h]))"
HB0="$(ev "$HB")"

echo "== on: in the edge until the pointer comes"
dset auto-hide true; sleep 2
expect "hidden, and never shown on the way" "$(ev "$STAGES + ' ' + !!$WATCH")" "hidden,hidden,hidden true"
# nothing painted, nothing kept busy; but there for everything that uses an island
GONE="(i => [i.visible, i._bg.opacity, i._shoulders.some(a => a.visible) || i._light.visible, i._compactBox.mapped, i._bg.has_style_class_name('di-island-' + i._id)].join())"
for i in "$ST" "$C" "$Q"; do
    expect "visible to features; no body, shoulders, content or class" "$(ev "$GONE($i)")" true,0,false,false,false
done
expect "hover still works at the pill's place" "$(ev "$HB")" "$HB0"
shot hidden 0 0 1920 60
rec "$C"; mv 800 45; sleep 1.2; stop
expect "pointer near the edge: the nearest one only" "$(ev "$STAGES")" hidden,shown,hidden
expect "as a drop first, then the pill" "$(ev "[...new Set(__f.map(f => f[0]))].join()")" drop,shown   # no frame at all before that
expect "the drop: narrow and lower than the pill" "$(ev "[__f.filter(f => f[0] === 'drop').every(f => f[1] <= 32), __f.some(f => f[1] <= 32 && f[2] > $C._rects.compact.h)].join()")" true,true
expect "no stop in between: every frame moves until the pill is there" "$(ev "const a = __f.findIndex(f => f[0] === 'drop') + 1, b = __f.findIndex(f => f[0] === 'shown' && f[1] >= $C._rects.compact.w - 2); let n = 0; for (let i = a + 1; i < b; i++) n += __f[i][1] === __f[i - 1][1] && __f[i][2] === __f[i - 1][2]; n <= 2")" true
expect "no light line beside a shoulder on the way: all on whole pixels" "$(ev "__f.every(f => f[5])")" true
expect "the clock is not cut off by the sides" "$(ev "__f.some(f => f[6])")" false
echo "   frames: $(ev "__f.filter((f, i) => i === 0 || f[0] !== __f[i - 1][0] || i % 4 === 0).map(f => f.slice(0, 3).join(':')).join(' ')")"
expect "the pill is whole" "$(ev "[$C._bg.width === $C._rects.compact.w, $C._bg.height === Main.layoutManager.panelBox.height, $C._compactBox.opacity, $C._bg.opacity, $C.mode, $C._bg.has_style_class_name('di-island-center')].join()")" true,true,255,255,compact,true
shot nearest 0 0 1920 60
mv 300 5; sleep 0.25
expect "moving on to the left: that one comes, the other stays a moment" "$(ev "[$ST._stage !== 'hidden', $C._stage].join()")" true,shown
sleep 1.4
expect "... and goes" "$(ev "$STAGES")" shown,hidden,hidden
mv 1700 5; sleep 1.8
expect "the right one" "$(ev "$STAGES")" hidden,hidden,shown
rec "$Q"; mv 1700 900; sleep 0.3
expect "pointer gone: not at once" "$(ev "$Q._stage")" shown
# the watcher is silent once the pointer rests: the timer must be its own
sleep 1.5; stop
expect "... then back as a drop, and nothing is left" "$(ev "[...new Set(__f.map(f => f[0]))].join() + ' ' + $GONE($Q)")" "shown,drop,hidden true,0,false,false,false"

expect "... its content gone before it gets too narrow" "$(ev "__f.some(f => f[6])")" false

echo "== opening"
rec "$C"; mv 960 10; sleep 1.5; stop
expect "on the hidden pill: it comes out, then opens" "$(ev "[...new Set(__f.map(f => f[4] + '-' + f[0]))].join()")" compact-drop,compact-shown,expanded-shown
expect "... also on the way to the open panel" "$(ev "__f.every(f => f[5])")" true
mv 1330 5; sleep 1.5   # beside the open panel, still near the edge
expect "left sideways along the edge: closed, still out" "$(ev "$C.mode + ' ' + $STAGES")" "compact hidden,shown,hidden"
away
mv 60 10; sleep 1.5
expect "the left panel is open" "$(ev "$ST.mode + ' ' + $STAGES")" "expanded shown,hidden,hidden"
mv 600 5; sleep 1   # nearer to the centre pill, but inside the open panel
expect "inside an open panel no neighbour comes out" "$(ev "$ST.mode + ' ' + $STAGES")" "expanded shown,hidden,hidden"
mv 3 3; sleep 0.8
expect "the pointer at the screen's very edge: stays open" "$(ev "$ST.mode")" expanded
away
expect "pointer away: all in the edge" "$(ev "$STAGES + ' ' + $ST.mode")" "hidden,hidden,hidden compact"
mv 800 45; sleep 1.2; rec "$C"   # out: a pointer that crosses it on the way to somewhere else
ev "const G = imports.gi.GLib; __mv(960, 10); G.timeout_add(0, 20, () => { __mv(1120, 45); return false; }); true" >/dev/null
sleep 1; stop
expect "passing by does not open it" "$(ev "__f.some(f => f[4] !== 'compact') + ' ' + $STAGES")" "false hidden,shown,hidden"
mv 960 10; sleep 1.5; mv 960 201; sleep 0.3
ev "Main.overview.show(); true" >/dev/null; sleep 2.5
expect "the overview closes it from under a resting pointer: it goes back" "$(ev "[$C.mode, $C.actor.hover, $C._stage].join()")" compact,false,hidden
ev "Main.overview.hide(); true" >/dev/null; sleep 1.5
expect "... and stays there" "$(ev "$STAGES")" hidden,hidden,hidden
ev "__mv(700, 300); __ptr.notify_button(global.get_current_time() * 1000, 1, 1); true" >/dev/null; sleep 0.2; mv 700 5; sleep 1
expect "a button is held (dragging a window up): nothing comes" "$(ev "$STAGES")" hidden,hidden,hidden
ev "__ptr.notify_button(global.get_current_time() * 1000, 1, 0); true" >/dev/null; sleep 0.2; mv 702 6; sleep 1
expect "... released: it does" "$(ev "$C._stage")" shown
away
dset expand-on-hover false; sleep 2; mv 960 10; sleep 1.5
expect "expand-on-hover off: out, not open" "$(ev "$C.mode + ' ' + $C._stage")" "compact shown"
dreset expand-on-hover; sleep 0.6; away 2

echo "== used while hidden: drops down and goes back"
VOL="imports.gi.Gio.ThemedIcon.new('audio-volume-medium-symbolic')"
ev "Main.osdWindowManager.showAll($VOL, null, 0.5, 1); true" >/dev/null; sleep 1
expect "volume: in the island, not GNOME's own" "$(ev "[$C.activityKey, $C.mode, $C._bg.height >= $C._rects.compact.h, Main.osdWindowManager._osdWindows[0].visible].join()")" osd,activity,true,false
shot osd 560 0 800 80
sleep 3
expect "... and back in the edge, no content left" "$(ev "$STAGES + ' ' + $GONE($C)")" "hidden,hidden,hidden true,0,false,false,false"
notify-send -a Test "While hidden" "Body"; sleep 1.2
expect "a notification" "$(ev "$C.mode")" activity
mv 960 10; sleep 1; away 6
expect "... and back" "$(ev "$C.mode + ' ' + $STAGES")" "compact hidden,hidden,hidden"
ev "Main.panel.toggleQuickSettings(); true" >/dev/null; sleep 1.2
expect "Super+S opens the right one" "$(ev "$Q.mode + ' ' + $Q.pinned")" "expanded true"
ev "Main.panel.toggleQuickSettings(); true" >/dev/null; sleep 1.5
expect "... and closes it into the edge, the pointer resting" "$(ev "$Q.mode + ' ' + $Q._stage")" "compact hidden"
ev "Main.panel.toggleCalendar(); true" >/dev/null; sleep 1.5
expect "GNOME's calendar menu: its pill is out as long" "$(ev "$C._slot.menuOpen + ' ' + $C._stage")" "true shown"
ev "Main.panel.toggleCalendar(); true" >/dev/null; sleep 1.5
expect "... and goes with it" "$(ev "$C._slot.menuOpen + ' ' + $C._stage")" "false hidden"

echo "== changes while hidden"
rec "$C"
echo '{"hook_event_name":"UserPromptSubmit","cwd":"/home/x/projects/a-long-project-name","session_id":"s1"}' | python3 "$HERE/tools/damla-claude-hook"; sleep 1.5; stop
expect "a Claude session starts: the pill stays in" "$(ev "__f.every(f => f[2] < 2) + ' ' + $C._stage")" "true hidden"
expect "... and its drop does not show beside it" "$(ev "$C._drops?.count + ':' + $C._drops?.actor.opacity")" 1:0
mv 800 5; sleep 1.2
expect "out: with the drop, at the width it has now" "$(ev "[$C._drops?.actor.opacity, $C._bg.width === $C._rects.compact.w, $C._rects.compact.w >= $C._compactRow.get_preferred_width(-1)[1]].join()")" 255,true,true
away
echo '{"hook_event_name":"SessionEnd","cwd":"/home/x/projects/a-long-project-name","session_id":"s1"}' | python3 "$HERE/tools/damla-claude-hook"; sleep 1
ev "globalThis.__max = 0; globalThis.__old = $C; globalThis.__fid = global.stage.connect('after-paint', () => { __max = Math.max(__max, ...$ISL.map(i => i._bg?.height ?? 0)); }); true" >/dev/null
dset show-seconds true; sleep 2.5; stop
expect "a setting changes: rebuilt without a flash" "$(ev "($C !== __old) + ' ' + (__max < 2)")" "true true"
expect "... still in" "$(ev "$STAGES")" hidden,hidden,hidden
mv 800 5; sleep 1; dreset show-seconds; sleep 2.2
expect "rebuilt with the pointer resting at the edge: the right one is out" "$(ev "$STAGES")" hidden,shown,hidden
away

echo "== fullscreen, no monitor, animations off, disable"
mv 800 5; sleep 1.2; mv 960 1000
ev "globalThis.__mon = Main.layoutManager.primaryMonitor; Main.layoutManager.primaryMonitor = null; true" >/dev/null; sleep 0.8   # when it should hide
ev "Main.layoutManager.primaryMonitor = __mon; Main.layoutManager.emit('monitors-changed'); true" >/dev/null; sleep 0.6
expect "no monitor for a moment: not stuck as a drop" "$(ev "$C._stage + ' ' + $C._bg.height")" "hidden 0"
mv 800 5; sleep 1.2
expect "... and comes out as ever" "$(ev "$C._stage + ' ' + ($C._bg.width === $C._rects.compact.w)")" "shown true"
away
ev "$C.setHidden(false); true" >/dev/null; sleep 0.1
ev "$C.actor.hide(); true" >/dev/null; sleep 0.2
expect "off screen in the middle of a reveal: no spring is left" "$(ev "!$C._springTl && $C._stage !== 'drop'")" true
ev "$C.setHidden(true); $C.actor.show(); true" >/dev/null; sleep 0.4
expect "back: in the edge" "$(ev "$C._stage + ' ' + !$C._springTl")" "hidden true"
ev "imports.gi.St.Settings.get().inhibit_animations(); $C.setHidden(false); true" >/dev/null
expect "animations off: out at once" "$(ev "[$C._stage, $C._bg.width === $C._rects.compact.w, $C._compactBox.opacity].join()")" shown,true,255
ev "$C.setHidden(true); imports.gi.St.Settings.get().uninhibit_animations(); true" >/dev/null
expect "... and in at once" "$(ev "$C._stage + ' ' + $C._bg.height")" "hidden 0"
ev "globalThis.__rev = $WATCH; globalThis.__watcher = __rev._watch.watcher; true" >/dev/null
expect "one pointer watch" "$(ev "__watcher._watches.length")" 1
mv 800 5; sleep 0.15; gnome-extensions disable "$UUID"; sleep 0.8   # in the middle of a reveal
expect "disabled half-way: no pointer watch, no timer left" "$(ev "__watcher._watches.length + ' ' + __rev._timer.active")" "0 false"
gnome-extensions enable "$UUID"; sleep 2; away
dset auto-hide false; sleep 1.8
expect "off again: all out, no watcher" "$(ev "$STAGES + ' ' + !!$WATCH")" "shown,shown,shown false"

echo "== setting hide-panel"
BOX="Main.layoutManager.panelBox"
TOP="Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex).y"
# what a click would hit, in a gap of the panel and on a panel button
HIT="[500, 1400].map(x => { const a = global.stage.get_actor_at_pos(imports.gi.Clutter.PickMode.REACTIVE, x, 12); return !!a && $BOX.contains(a); }).join()"
PLACE="JSON.stringify([$ST, $C, $Q].map(i => [i._hangs, i.compactRect.x, i.compactRect.y, i.compactRect.h]))"
P0="$(ev "$PLACE")"; H0="$(ev "$BOX.height")"
expect "off (default): the panel is there and takes clicks" "$(ev "$BOX.opacity + ' ' + $HIT + ' ' + $TOP")" "255 true,true $H0"
ev "globalThis.__wa = 0; globalThis.__waId = global.display.connect('workareas-changed', () => __wa++); true" >/dev/null
dset hide-panel true; sleep 2
expect "on: not drawn, clicks go through, its space is kept for the islands" "$(ev "$BOX.opacity + ' ' + $HIT + ' ' + $TOP")" "0 false,false $H0"
expect "the islands hang where they were" "$(ev "$PLACE + ' ' + $STAGES")" "$P0 shown,shown,shown"
shot nopanel 0 0 1920 60
ev "Main.panel.toggleCalendar(); true" >/dev/null; sleep 1
expect "Super+V still opens GNOME's calendar, on screen" "$(ev "const m = Main.panel.statusArea.dateMenu.menu, [x, y] = m.actor.get_transformed_position(); [m.isOpen, m.actor.mapped, y >= 0 && y < 60].join()")" true,true,true
ev "Main.panel.toggleCalendar(); true" >/dev/null; sleep 1
dset liquid-glass true; sleep 2
ev "$C.togglePin(); true" >/dev/null; sleep 1.5
expect "liquid glass does not show the panel either" "$(ev "$C.mode + ' ' + $C._glass._panel.opacity")" "expanded 0"
ev "$C.togglePin(); true" >/dev/null; sleep 1; dreset liquid-glass; sleep 1.5
dset auto-hide true; sleep 2
expect "the islands hide too: windows get the whole screen" "$(ev "$TOP + ' ' + $STAGES")" "0 hidden,hidden,hidden"
ev "__wa = 0; true" >/dev/null; dset show-seconds true; sleep 2; dreset show-seconds; sleep 2
expect "another setting changes: windows stay put" "$(ev "__wa + ' ' + $TOP")" "0 0"
# a maximised window: its title bar, with the close button, is where the panel was
WAYLAND_DISPLAY=di-wl-test GDK_BACKEND=wayland gjs -c "imports.gi.versions.Gtk = '4.0'; const {Gtk, GLib} = imports.gi; Gtk.init(); const w = new Gtk.Window({title: 'big'}); w.maximize(); w.present(); new GLib.MainLoop(null, false).run();" >/dev/null 2>&1 &
WIN=$!; sleep 3
W="global.get_window_actors().map(a => a.meta_window).find(w => w.title === 'big')"
expect "a maximised window starts at the very top" "$(ev "$W.get_frame_rect().y")" 0
UNDER="(r => { const a = global.stage.get_actor_at_pos(imports.gi.Clutter.PickMode.REACTIVE, r.x + r.w / 2, 12); return $ISL.some(i => i.actor.contains(a)); })"
expect "a click where a pill hides goes to the window" "$(ev "[$ST, $C, $Q].map(i => $UNDER(i.compactRect)).join()")" false,false,false
mv 1850 14; sleep 1.2
expect "the pointer on the title bar: nothing comes" "$(ev "$STAGES")" hidden,hidden,hidden
mv 960 0; sleep 2
expect "at the very edge, resting: it comes and opens" "$(ev "$C.mode + ' ' + $STAGES")" "expanded hidden,shown,hidden"
shot nopanel-open 300 0 1320 600
away
expect "pointer away: back in, and the window has its clicks" "$(ev "$C.mode + ' ' + $STAGES + ' ' + $UNDER($C.compactRect)")" "compact hidden,hidden,hidden false"
mv 700 0; sleep 1.2; mv 800 30; sleep 1
expect "on from the edge towards the pill: it waits" "$(ev "$C._stage")" shown
away
ev "$W.make_fullscreen(); true" >/dev/null; sleep 1.5
expect "fullscreen: no island" "$(ev "[$ST, $C, $Q].some(i => i.visible)")" false
ev "$W.unmake_fullscreen(); true" >/dev/null; sleep 1.5
expect "... and after it the panel is still hidden" "$(ev "$BOX.opacity + ' ' + $HIT + ' ' + $TOP")" "0 false,false 0"
gnome-extensions disable "$UUID"; sleep 1.5
expect "disabled: GNOME's panel is back, with its space and clicks" "$(ev "$BOX.opacity + ' ' + $HIT + ' ' + $TOP")" "255 true,true $H0"
gnome-extensions enable "$UUID"; sleep 2.5
expect "enabled: hidden again" "$(ev "$BOX.opacity + ' ' + $TOP")" "0 0"
kill $WIN; away

echo "== animation speed"
# ms from the first drop frame until the pill has its width
TIME="(() => { const t = __t.find(f => f[1] === 'drop')[0], e = __t.find(f => f[1] === 'shown' && f[2] >= $C._rects.compact.w - 2)[0]; return e - t; })()"
took() { ev "globalThis.__t = []; globalThis.__fid = global.stage.connect('after-paint', () => __t.push([Date.now(), $C._stage, $C._bg.width])); true" >/dev/null; mv 700 0; sleep "$1"; stop; ev "$TIME"; away 3; }
SLOW="$(took 2.5)"; dset animation-duration 150; sleep 2; FAST="$(took 2)"
expect "animation-duration also sets how fast an island drops out ($SLOW ms at 420, $FAST ms at 150)" "$([ "$FAST" -lt $((SLOW * 6 / 10)) ] && echo faster)" faster
dreset animation-duration; sleep 2

# the shell stops while the pointer moves: its actors go before the extension is disabled
dset auto-hide true; sleep 1.5
ev "globalThis.__run = setInterval(() => __mv(900 + Math.floor(Math.random() * 80), 20), 15); true" >/dev/null; sleep 0.5
ev "$C.setBodyTint({a: {r: 200, g: 0, b: 0}, b: {r: 0, g: 0, b: 200}}); true" >/dev/null   # ...and a colour is fading in

finish_shell $SHELL_PID
