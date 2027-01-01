#!/usr/bin/env bash
# Runs inside the private D-Bus session started by tests/headless-smoke.sh.
set -u

ev() {   # evaluate JS inside the shell, print the result without GVariant noise
    gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell \
        --method org.gnome.Shell.Eval "$1" 2>&1 |
        sed -E "s/^\(true, //; s/\)$//; s/\\\\//g; s/^'\"?//; s/\"?'$//"
}
shot() {   # name x y w h
    [ -n "$SHOTS" ] || return 0
    gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell/Screenshot \
        --method org.gnome.Shell.Screenshot.ScreenshotArea "$2" "$3" "$4" "$5" false "$SHOTS/$1.png" >/dev/null
    echo "   screenshot: $SHOTS/$1.png"
}
# expect / expect_re / fail / finish_shell: failures make tests/headless-smoke.sh exit 1
. "$CHECKS"
dset() { gsettings --schemadir "$HERE/$UUID/schemas" set "$SCHEMA" "$@"; }
dreset() { gsettings --schemadir "$HERE/$UUID/schemas" reset "$SCHEMA" "$1"; }

EXT='Main.extensionManager.lookup("'"$UUID"'").stateObj'
ISL="$EXT._islands"
C="$ISL.find(i => i._id === 'center')"
Q="$ISL.find(i => i._id === 'qs')"
ST="$ISL.find(i => i._id === 'stats')"
ACT="Main.panel.statusArea.activities"
DM="Main.panel.statusArea.dateMenu"
QSB="Main.panel.statusArea.quickSettings"
state() {   # $1 = island expression
    ev "JSON.stringify({x:$1.actor.x, y:$1.actor.y, w:$1.actor.width, h:$1.actor.height, mode:$1.mode, bg:[$1._bg.x,$1._bg.y,$1._bg.width,$1._bg.height], modules:$1._modules.map(m=>m.constructor.id)})"
}
COUNTS="JSON.stringify({islands: $ISL.length, features: $EXT._features.length, uiGroup: Main.layoutManager.uiGroup.get_n_children(), tracked: Main.layoutManager._trackedActors.length})"
SLOTS="JSON.stringify({activities:{opacity:$ACT.container.opacity, w:$ACT.container.width, natural:$ACT.container.get_preferred_width(-1)[1]}, clock:{opacity:$DM.container.opacity, w:$DM.container.width, natural:$DM.container.get_preferred_width(-1)[1]}, qs:{opacity:$QSB.container.opacity, w:$QSB.container.width, natural:$QSB.container.get_preferred_width(-1)[1]}})"

# An existing user's saved lists (before the statistics island existed):
dset center-modules "['music', 'calendar', 'notifications', 'cpu', 'ram', 'temp']"
dset center-compact-modules "['music', 'cpu', 'ram']"

gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell enabled-extensions "['$HELPER', '$UUID']"

gnome-shell --headless --wayland --wayland-display=di-wl-test --no-x11 --virtual-monitor 1920x1080 > "$SANDBOX/shell.log" 2>&1 &
SHELL_PID=$!
for i in $(seq 1 60); do
    gnome-extensions info "$UUID" 2>/dev/null | grep -q "State: ACTIVE\|State: ERROR" && break
    sleep 0.5
done
ev "Main.overview.hide()" >/dev/null
sleep 2
ev "Main.messageTray.getSources().forEach(s => s.destroy())" >/dev/null
sleep 3

echo "== after start"
gnome-extensions info "$UUID" | grep -E "State"
echo "   counts: $(ev "$COUNTS")"
echo "   slots:  $(ev "$SLOTS")"
echo "   center: $(state "$C")"
echo "   stats:  $(state "$ST")"
echo "   qs:     $(state "$Q")"
shot center-compact 560 0 800 60
shot stats-compact 0 0 500 60
shot qs-compact 1520 0 400 60

echo "== settings migration (old saved lists -> new layout)"
echo "   center-modules=$(gsettings --schemadir "$HERE/$UUID/schemas" get "$SCHEMA" center-modules)"
echo "   center-compact-modules=$(gsettings --schemadir "$HERE/$UUID/schemas" get "$SCHEMA" center-compact-modules)"
echo "   stats-modules=$(gsettings --schemadir "$HERE/$UUID/schemas" get "$SCHEMA" stats-modules)"
echo "   stats-compact-modules=$(gsettings --schemadir "$HERE/$UUID/schemas" get "$SCHEMA" stats-compact-modules)"
echo "   layout-version=$(gsettings --schemadir "$HERE/$UUID/schemas" get "$SCHEMA" layout-version)"
echo "   Activities replaced: opacity=$(ev "$ACT.container.opacity") stats pill x=$(ev "Math.round($ST._bg.x + $ST.actor.x)") (starts at the left edge)"

echo "== what Lokscrn relies on (style, and the names it finds the island by)"
dset accent-color "'#123456'"; dset language "'en'"; sleep 1.2
expect "lockScreenStyle" "$(ev "JSON.stringify($EXT.lockScreenStyle())")" '{"version":1,"accent":"#123456","language":"en"}'
expect "names" "$(ev "(() => { const all = a => [a, ...a.get_children().flatMap(all)]; const h = Main.layoutManager.uiGroup.get_children().filter(a => a.has_style_class_name?.('di-hitbox-center')); const has = n => h.length === 1 && all(h[0]).filter(a => a.mapped && a.has_style_class_name?.(n)).length; return [h.length, has('di-island-center'), has('di-clock')].join(':'); })()")" 1:1:1
dreset accent-color; dreset language; sleep 1.2

echo "== smoothness: relayouts + radius during one expand/collapse (T1, T8)"
ev "global._di = {hb: 0, inner: 0, row: 0, frames: 0, bad: 0, radii: []};
    const c = $C;
    global._diIds = [
      [c.actor, c.actor.connect('notify::allocation', () => global._di.hb++)],
      [c._expandedInner, c._expandedInner.connect('notify::allocation', () => global._di.inner++)],
      [c._compactRow, c._compactRow.connect('notify::allocation', () => global._di.row++)],
      [c._bg, c._bg.connect('notify::allocation', () => {
          const d = global._di; d.frames++;
          const r = Math.max(...c._radius);   // [tl, tr, br, bl]
          if (r > Math.floor(c._bg.height / 2)) d.bad++;
          if (d.radii[d.radii.length - 1] !== r) d.radii.push(r);
          (d.sizes ??= []).push([Math.round(imports.gi.GLib.get_monotonic_time() / 1000) % 100000, Math.round(c._bg.width), Math.round(c._bg.height)]);
      })]];
    true" >/dev/null
ev "$C.actor.hover = true; true" >/dev/null
sleep 0.06; shot morph-060 560 0 800 200
echo "   60 ms in: spring running=$(ev "!!$C._springTl") blur on expanded=$(ev "$C._expandedBox.get_effect('di-blur')?.radius") on compact=$(ev "$C._compactBox.get_effect('di-blur')?.radius")"
sleep 0.06; shot morph-120 560 0 800 200
sleep 0.12; shot morph-240 560 0 800 200
sleep 0.4;  shot center-expanded 460 0 1000 200
echo "   expand:   $(ev "JSON.stringify({...global._di, sizes: undefined})")"
echo "   expand frames [ms, w, h]: $(ev "JSON.stringify(global._di.sizes)")"
echo "   header first: $(ev "$C._expandedInner.get_child_at_index(0) === $C._headerRow && $C._headerRow.visible")  big clock: $(ev "$C._headerRow.get_child_at_index(0).get_child_at_index(0).text")"
ev "Object.assign(global._di, {hb: 0, inner: 0, row: 0, frames: 0, bad: 0, radii: [], sizes: []}); $C.actor.hover = false; true" >/dev/null
sleep 0.08; echo "   80 ms after leave:  mode=$(ev "$C.mode")"
sleep 0.6;  echo "   collapse: $(ev "JSON.stringify({...global._di, sizes: undefined})")  mode=$(ev "$C.mode")"
echo "   collapse frames [ms, w, h]: $(ev "JSON.stringify(global._di.sizes)")"
echo "   spring: bouncy=$(ev "$C._cfg.spring") blur=$(ev "$C._cfg.morphBlur") duration=$(ev "$C._cfg.expandMs") rested: timeline=$(ev "!!$C._springTl") blur effects left=$(ev "[$C._compactBox, $C._expandedBox, $C._activityBox].filter(b => b.get_effect('di-blur')).length")"
ev "$C.actor.hover = true; true" >/dev/null; sleep 0.12
W1=$(ev "Math.round($C._bg.width)")
ev "$C.actor.hover = false; true" >/dev/null; sleep 0.25
echo "   reverse mid-morph: width at 120 ms=$W1 -> mode=$(ev "$C.mode") still moving=$(ev "!!$C._springTl")"
sleep 0.8
echo "   after reverse: mode=$(ev "$C.mode") pill=$(ev "JSON.stringify([$C._bg.width, $C._bg.height])") compact rect=$(ev "JSON.stringify([$C._rects.compact.w, $C._rects.compact.h])") blur effects left=$(ev "[$C._compactBox, $C._expandedBox, $C._activityBox].filter(b => b.get_effect('di-blur')).length")"
ev "global._diIds.forEach(([a, id]) => a.disconnect(id)); delete global._diIds; true" >/dev/null

echo "== hit area: the gap between pill and panel edge belongs to the island"
pick() {
    ev "const a = global.stage.get_actor_at_pos(imports.gi.Clutter.PickMode.REACTIVE, $1, $2); a === $C.actor || $C.actor.contains(a) ? 'island' : (a?.get_name?.() || a?.constructor?.name || String(a))"
}
PL="$(ev "Math.round($C.actor.x)")"
PW="$(ev "Math.round($C.actor.width)")"
CX=$((PL + PW / 2))
echo "   pill ($CX,15): $(pick "$CX" 15) | top edge ($CX,0): $(pick "$CX" 0) | left gap: $(pick $((PL+1)) 15) | right gap: $(pick $((PL+PW-2)) 15) | outside: $(pick $((PL-6)) 15)"

echo "== OSD"
VOL="imports.gi.Gio.ThemedIcon.new('audio-volume-medium-symbolic')"
ev "Main.osdWindowManager.showAll($VOL, null, 0.5, 1); true" >/dev/null; sleep 0.6
echo "   volume 50%: activity=$(ev "$C.activityKey") text=$(ev "$C._activityInner.get_child().get_child_at_index(2).text") gnomeOsdVisible=$(ev "Main.osdWindowManager._osdWindows[0].visible")"
expect "OSD: liquid at the level" "$(ev "$C._fill?._liquid._spring.target + ' ' + $C._fill?.fading")" "50 false"
expect "OSD: liquid covers the pill and its shoulders" "$(ev "const a = $C._fill.actor, b = $C._bg, s = $C._shoulder; s > 0 && [a.x + s - b.x, a.y - b.y, a.width - 2 * s - b.width, a.height - b.height].every(v => Math.abs(v) < 0.5)")" true
shot osd 560 0 800 80
ev "Main.osdWindowManager.showAll($VOL, null, 0.6, 1); true" >/dev/null; sleep 0.1
echo "   volume 60% (in place): text=$(ev "$C._activityInner.get_child().get_child_at_index(2).text") morphRunning=$(ev "!!$C._springTl")"
ev "Main.osdWindowManager.showAll(imports.gi.Gio.ThemedIcon.new('input-keyboard-symbolic'), 'Caps Lock', null, null); true" >/dev/null; sleep 0.3
echo "   caps-lock style OSD -> GNOME: gnomeOsdVisible=$(ev "Main.osdWindowManager._osdWindows[0].visible")"
sleep 2
echo "   after 2 s: mode=$(ev "$C.mode")"
expect "OSD ended: no liquid left" "$(ev "$C._fill === null")" true
ev "Main.osdWindowManager.showAll($VOL, null, 1.2, 1.5); true" >/dev/null; sleep 0.6
expect "over 100 %: relative to max" "$(ev "Math.round($C._fill._liquid._spring.target)")" 80
shot osd-over 560 0 800 80
sleep 2.2
gsettings set org.gnome.desktop.interface enable-animations false; sleep 0.5
ev "Main.osdWindowManager.showAll($VOL, null, 0.4, 1); true" >/dev/null; sleep 0.2
ev "Main.osdWindowManager.showAll($VOL, null, 0.8, 1); true" >/dev/null; sleep 0.1
expect "OSD, animations off: at the level, still" "$(ev "$C._fill.level + ' ' + $C._fill.moving")" "0.8 false"
sleep 2
expect "OSD, animations off: no liquid left" "$(ev "$C._fill === null")" true
gsettings reset org.gnome.desktop.interface enable-animations; sleep 0.5

echo "== OSD twice, separated in time (the 2nd one must not be blank)"
ev "Main.osdWindowManager.showAll($VOL, null, 0.3, 1); true" >/dev/null; sleep 2.2
ev "Main.osdWindowManager.showAll($VOL, null, 0.7, 1); true" >/dev/null; sleep 0.5
expect "first OSD ended, second: activity" "$(ev "$C.activityKey")" osd
expect "first OSD ended, second: text" "$(ev "$C._activityInner.get_child().get_child_at_index(2).text")" "70%"
sleep 2

echo "== notification preview"
NP="$EXT._features.find(f => f.constructor.name === 'NotificationPreview')"
ev "Main.notify('Toplanti 5 dk sonra', 'Proje gozden gecirme - oda 3'); true" >/dev/null; sleep 0.8
echo "   diag: watched=$(ev "$NP._sources.size")"
echo "   activity=$(ev "$C.activityKey") title=$(ev "$C._activityInner.get_child().get_child_at_index(1).get_child_at_index(1).text") trayTranslation=$(ev "Main.messageTray.translation_y")"
shot notification 460 0 1000 120
dset notification-duration 1500; sleep 0.8
ev "Main.notify('Ikinci', 'kisa sure'); true" >/dev/null; sleep 0.8
expect "2nd notification after the 1st ended: title" "$(ev "$C._activityInner.get_child()?.get_child_at_index(1)?.get_child_at_index(1)?.text")" Ikinci
sleep 2
echo "   1.5 s preview ended: mode=$(ev "$C.mode")"
ev "Main.osdWindowManager.showAll($VOL, null, 0.4, 1); Main.notify('Ucuncu', 'OSD varken geldi'); true" >/dev/null; sleep 0.6
expect "notification during an OSD: the OSD stays" "$(ev "$C.activityKey")" osd
sleep 1.5
expect "notification after an OSD: no liquid under it" "$(ev "!$C._fill || $C._fill.fading")" true
expect "notification during an OSD: shown after it" "$(ev "$C.activityKey + ' ' + $C._activityInner.get_child()?.get_child_at_index(1)?.get_child_at_index(1)?.text")" "notification Ucuncu"
sleep 2

TITLE="$C._activityInner.get_child()?.get_child_at_index(1)?.get_child_at_index(1)?.text"
notify() {   # title urgency (1 normal, 2 critical)
    gdbus call --session --dest org.freedesktop.Notifications --object-path /org/freedesktop/Notifications \
        --method org.freedesktop.Notifications.Notify test 0 "" "$1" body '[]' "{'urgency': <byte $2>}" -- -1 >/dev/null
}

echo "== notifications while the centre island is open"
ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 0.8
notify Dorduncu 1; sleep 0.8
expect "open island: a notification does not close it" "$(ev "$C.mode + ' ' + $C.activityKey")" "expanded null"
ev "$C._hold(false); true" >/dev/null; sleep 1.2
expect "open island: previewed once it closes" "$(ev "$C.activityKey + ' ' + $TITLE")" "notification Dorduncu"
ev "$C.endActivity(); $C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 0.8
notify Besinci 1; sleep 0.8
ev "$C._modules.find(m => m.constructor.id === 'notifications')._list.get_first_child().emit('clicked', 1); true" >/dev/null; sleep 0.8
expect "open island: clicked in the list, no preview" "$(ev "$C.mode + ' ' + $C.activityKey")" "compact null"
ev "$C._setMode('expanded'); true" >/dev/null; sleep 0.8
notify Kritik 2; sleep 0.8
expect "open island: a critical one is shown at once" "$(ev "$C.activityKey + ' ' + $TITLE")" "notification Kritik"
ev "$C._hold(false); $C.endActivity(); Main.messageTray.getSources().forEach(s => s.destroy()); true" >/dev/null; sleep 1

echo "== notifications in fullscreen (the island is hidden)"
FULL="Main.layoutManager.primaryMonitor.inFullscreen"
wait_full() { for _ in $(seq 1 40); do [ "$(ev "$FULL")" = "$1" ] && break; sleep 0.25; done; sleep 0.6; }
open_full() {
    WAYLAND_DISPLAY=di-wl-test GDK_BACKEND=wayland python3 -c '
import gi
gi.require_version("Gtk", "4.0")
from gi.repository import Gtk
app = Gtk.Application()
def show(a):
    w = Gtk.ApplicationWindow(application=a)
    w.fullscreen()
    w.present()
app.connect("activate", show)
app.run([])' >/dev/null 2>&1 &
    FULL_PID=$!
    wait_full true
}
clear_all() {   # nobody moves the mouse here: GNOME would keep the banner it shows for ever
    ev "Main.messageTray.getSources().forEach(s => s.destroy()); true" >/dev/null; sleep 0.8
}
clear_all
open_full
expect "fullscreen: island hidden" "$(ev "$FULL + ' ' + $C.actor.visible")" "true false"
notify Dorduncu 1; sleep 0.6
expect "fullscreen: a normal notification waits, GNOME's banner stays away" "$(ev "$C.activityKey + ' ' + Main.messageTray.opacity")" "null 0"
kill "$FULL_PID"; wait_full false
expect "fullscreen left: the notification is previewed" "$(ev "$C.activityKey + ' ' + $TITLE")" "notification Dorduncu"
clear_all
open_full
notify Kritik 2; sleep 0.6
expect "fullscreen: GNOME shows a critical one itself" "$(ev "Main.messageTray._notification?.title + ' ' + Main.messageTray.translation_y + ' ' + Main.messageTray.opacity")" "Kritik 0 255"
kill "$FULL_PID"; wait_full false
expect "fullscreen left: banners off-screen again, preview in the island" "$(ev "$C.activityKey + ' ' + $TITLE + ' ' + Main.messageTray.opacity")" "notification Kritik 0"
clear_all
# Claude Code's events: same rule, the latest one comes after fullscreen
claude() {   # kind session [message]
    gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell/Extensions/Damla \
        --method org.gnome.Shell.Extensions.Damla.ClaudeEvent "$1" "proj-$2" "${3:-}" "" "$2" >/dev/null
}
CTITLE="$C._activityInner.get_child()?.get_child_at_index(1)?.get_child_at_index(0)?.text"
claude working f1; claude working f2; sleep 4
open_full
claude done f1; sleep 0.6
expect "fullscreen: Claude is done, nothing to see yet" "$(ev "$C.activityKey + ' ' + $C.actor.visible")" "null false"
kill "$FULL_PID"; wait_full false
expect "fullscreen left: Claude is done" "$(ev "$C.activityKey + ' ' + $CTITLE + ' ' + !!$C._outlineFx")" "claude Claude bitti true"
ev "$C.endActivity(); true" >/dev/null; sleep 0.6
open_full
claude waiting f2 "Claude is waiting for your input"; notify Besinci 1; sleep 0.6
kill "$FULL_PID"; wait_full false
expect "fullscreen left: Claude first ..." "$(ev "$C.activityKey + ' ' + $CTITLE")" "claude Claude seni bekliyor"
ev "$C.endActivity(); true" >/dev/null; sleep 0.6
expect "... then the notification" "$(ev "$C.activityKey + ' ' + $TITLE")" "notification Besinci"
clear_all
open_full
claude waiting f2 "Claude is waiting for your input"; claude working f2; sleep 0.6
kill "$FULL_PID"; wait_full false
expect "fullscreen left: a session that works again says nothing" "$(ev "$C.activityKey")" "null"
open_full
claude done f2; gsettings set org.gnome.desktop.notifications show-banners false; sleep 0.6
kill "$FULL_PID"; wait_full false
expect "fullscreen left: not during Do Not Disturb" "$(ev "$C.activityKey")" "null"
gsettings set org.gnome.desktop.notifications show-banners true; sleep 0.6
dreset notification-duration; sleep 0.5

echo "== screenshot preview (same notification GNOME creates: St.ImageContent icon)"
python3 - "$SANDBOX/shot.png" <<'PY'
import sys, gi
gi.require_version("GdkPixbuf", "2.0")
from gi.repository import GdkPixbuf, GLib
w, h = 480, 300
data = bytearray()
for y in range(h):
    for x in range(w):
        data += bytes((40 + x * 200 // w, 90 + y * 120 // h, 220 - x * 150 // w))
pb = GdkPixbuf.Pixbuf.new_from_bytes(GLib.Bytes.new(bytes(data)), GdkPixbuf.Colorspace.RGB, False, 8, w, h, w * 3)
pb.add_alpha(False, 0, 0, 0).savev(sys.argv[1], "png", [], [])   # GNOME hands over RGBA
PY
ev "Main.notify('x', 'y'); true" >/dev/null; sleep 0.5
ev "const St = imports.gi.St, Cogl = imports.gi.Cogl; const pb = imports.gi.GdkPixbuf.Pixbuf.new_from_file('$SANDBOX/shot.png'); const content = St.ImageContent.new_with_preferred_size(pb.width, pb.height); content.set_bytes(global.stage.context.get_backend().get_cogl_context(), pb.read_pixel_bytes(), Cogl.PixelFormat.RGBA_8888, pb.width, pb.height, pb.rowstride); global._diShot = content; true" >/dev/null
ev "$C.endActivity(); true" >/dev/null; sleep 0.6
ev "const src = Main.messageTray.getSources()[0]; const N = src.notifications[0].constructor; const n = new N({source: src, title: 'Screenshot captured', body: 'You can paste the image from the clipboard', gicon: global._diShot, isTransient: true}); n.addAction('Show in Files', () => {}); src.addNotification(n); true" >/dev/null
sleep 0.5
expect "screenshot preview: activity" "$(ev "$C.activityKey")" screenshot
echo "   thumbnail frame: $(ev "JSON.stringify([Math.round($NP._shotRefs.frame.width), Math.round($NP._shotRefs.frame.height)])") (480x300 fitted into 176x108 -> aspect 1.6) image content set: $(ev "!!$NP._shotRefs.image.content")"
echo "   text: $(ev "$NP._shotRefs.sub.text")"
echo "   shutter flash running: $(ev "$NP._shotRefs.flash.opacity > 0 || $NP._shotRefs.flash.get_transition('opacity') !== null") pop-in running or done: $(ev "$NP._shotRefs.frame.scale_x > 0.7")"
shot screenshot-preview 460 0 1000 150
sleep 5
echo "   after GNOME's own timeout: mode=$(ev "$C.mode")"
dset screenshot-preview false; sleep 1
ev "const src = Main.messageTray.getSources()[0]; const N = src.notifications[0]?.constructor ?? Object.getPrototypeOf(Main.messageTray.getSources()[0].notifications[0] ?? {}).constructor; true" >/dev/null
ev "const src2 = Main.messageTray.getSources()[0]; const N2 = src2.notifications[0].constructor; const n2 = new N2({source: src2, title: 'Screenshot captured', body: 'b', gicon: global._diShot, isTransient: true}); src2.addNotification(n2); true" >/dev/null; sleep 0.8
echo "   screenshot-preview=false -> shown as a normal notification instead: activity=$(ev "$C.activityKey")"
dreset screenshot-preview; sleep 1
ev "$C.endActivity(); true" >/dev/null; sleep 0.5

echo "== hover-only: no click opens GNOME menus"
echo "   hitbox is a plain widget (no clicked signal): $(ev "$C.actor.constructor.name")"

echo "== centre panel: big clock + calendar + notification list + tiles"
dset notification-duration 1000; sleep 0.8
ev "Main.notify('Paket teslim edildi', 'Kapida birakildi'); true" >/dev/null; sleep 2
ev "$C.actor.hover = true; true" >/dev/null; sleep 0.8
echo "   main row: $(ev "JSON.stringify($C._mainRow.get_children().map(c => c.style_class))") tiles: $(ev "$C._tilesRow.get_n_children()") (stats moved to the left island)"
echo "   calendar title: $(ev "$C._modules.find(m => m.constructor.id === 'calendar')._title.text")  today cells: $(ev "$C._modules.find(m => m.constructor.id === 'calendar')._cells.filter(c => c.has_style_class_name('di-cal-today')).length")"
echo "   notification rows: $(ev "$C._modules.find(m => m.constructor.id === 'notifications')._list.get_n_children()")  all acknowledged (dot cleared): $(ev "Main.messageTray.getSources().flatMap(s => s.notifications).every(n => n.acknowledged)")"
echo "   GNOME calendar opened? $(ev "$DM.menu.isOpen")"
echo "   geometry: $(state "$C")"
shot center-panel 300 0 1320 460
ev "$C._modules.find(m => m.constructor.id === 'calendar')._shift(1); true" >/dev/null; sleep 0.2
echo "   next month: $(ev "$C._modules.find(m => m.constructor.id === 'calendar')._title.text")"
ev "$C.actor.hover = false; true" >/dev/null; sleep 0.8
dreset notification-duration; sleep 1   # a settings change rebuilds the islands

echo "== statistics island (top left)"
ev "$ST._hold(true); $ST._setMode('expanded'); true" >/dev/null; sleep 3.5
echo "   modules: $(ev "$ST._modules.map(m => m.constructor.id).join(', ')")"
echo "   main row: $(ev "JSON.stringify($ST._mainRow.get_children().map(c => c.style_class))") tiles: $(ev "$ST._tilesRow.get_n_children()")"
echo "   history samples: cpu=$(ev "$ST._history.series('cpu').length") ram=$(ev "$ST._history.series('ram').length") net=$(ev "$ST._history.series('net-down').length")"
echo "   graph values: $(ev "JSON.stringify(Object.fromEntries(Object.entries($ST._modules.find(m => m.constructor.id === 'graph')._rows).map(([k, r]) => [k, r.value.text])))")"
echo "   top CPU: $(ev "$ST._modules.find(m => m.constructor.id === 'procs')._cpu.rows.filter(r => r.row.opacity > 0).map(r => r.name.text + ' ' + r.value.text).join(' | ')")"
echo "   top memory: $(ev "$ST._modules.find(m => m.constructor.id === 'procs')._mem.rows.filter(r => r.row.opacity > 0).map(r => r.name.text + ' ' + r.value.text).join(' | ')")"
echo "   gpu tile: $(ev "$ST._modules.some(m => m.constructor.id === 'gpu')") disk tile: $(ev "$ST._modules.some(m => m.constructor.id === 'disk')")"
echo "   geometry: $(state "$ST")"
echo "   expands to the right from the left edge: x=$(ev "Math.round($ST._bg.x + $ST.actor.x)") w=$(ev "Math.round($ST._bg.width)")"
shot stats-expanded 0 0 760 420
ev "$ST._hold(false); $ST._setMode('compact'); true" >/dev/null; sleep 0.8

echo "== QS compact icon row (menu-bar style glyphs drawn with Cairo)"
ROW="$Q._compactRow.get_children()[0]"
echo "   children: $(ev "JSON.stringify($ROW.get_children().map(c => ({cls: c.style_class ?? c.constructor.name, vis: c.visible, w: Math.round(c.width), h: Math.round(c.height)})))")"
echo "   visible glyph heights (all 16 = same line): $(ev "JSON.stringify([...new Set($ROW.get_children().filter(c => c.visible && c.style_class === 'di-glyph').map(c => Math.round(c.height)))])")"
echo "   battery: glyph + label '$(ev "$Q._modules.find(m => m.constructor.id === 'qs-status')._batLabel.text")', pill h=$(ev "$Q._bg.height") w=$(ev "$Q._bg.width")"
echo "   state: wifi=$(ev "JSON.stringify($Q._modules.find(m => m.constructor.id === 'qs-status')._wifi._state)") volume=$(ev "JSON.stringify($Q._modules.find(m => m.constructor.id === 'qs-status')._vol._state)") battery=$(ev "JSON.stringify($Q._modules.find(m => m.constructor.id === 'qs-status')._batGlyph._state)")"
QSM="$Q._modules.find(m => m.constructor.id === 'qs-status')"
ev "$QSM._batGlyph.set({pct: 15, charging: false}); $QSM._dnd.actor.show(); $QSM._btIcon.actor.show(); true" >/dev/null; sleep 0.4
shot qs-row-low 1520 0 400 40
ev "$QSM._batGlyph.set({pct: 55, charging: true}); true" >/dev/null; sleep 0.4
shot qs-row-charging 1520 0 400 40
ev "$QSM._batGlyph.set({pct: 100, charging: false}); true" >/dev/null; sleep 0.4
shot qs-row-full 1520 0 400 40
ev "$QSM._wifi.setKind('wired'); true" >/dev/null; sleep 0.4
shot qs-row-wired 1520 0 400 40
ev "$QSM._wifi.setKind('wifi'); $QSM._wifi.set({level: 0, off: true}); $QSM._vol.set({muted: true, level: 0}); true" >/dev/null; sleep 0.4
shot qs-row-off 1520 0 400 40
ev "$QSM._wifi.set({level: 3, off: false}); $QSM._vol.set({muted: false, level: 3}); true" >/dev/null; sleep 0.3
ev "$QSM.tick(); $QSM._syncBt(); $QSM._syncDnd(); true" >/dev/null; sleep 1
shot qs-row 1560 0 360 40

echo "== event indicators"
EH="$EXT._features.find(f => f.constructor.name === 'EventHub')"
ev "$C.endActivity(); $EH.trigger('power', {charging: true, pct: 58}); true" >/dev/null; sleep 0.25
expect "charging: the liquid rises" "$(ev "$C._fill.moving && $C._fill.level < 0.6")" true
shot event-charging-rise 460 0 1000 90
sleep 2.4
expect "charging: at the level, no more frames" "$(ev "$C._fill.level + ' ' + $C._fill.moving")" "0.58 false"
ev "$EH.trigger('wifi', {connected: true, name: 'Baska', wired: false}); true" >/dev/null; sleep 0.8
expect "another event: no liquid" "$(ev "$C._fill === null")" true
for ev_spec in "power|{charging: true, pct: 62}" "power|{charging: false, pct: 61}" "battery-low|{pct: 19, level: 20}" "wifi|{connected: true, name: 'EvAgi', wired: false}" "wifi|{connected: false}" "bluetooth|{connected: true, name: 'Kulaklik', icon: 'audio-headphones-symbolic'}" "privacy|{kind: 'mic', on: true}" "privacy|{kind: 'cam', on: true}"; do
    kind="${ev_spec%%|*}"; data="${ev_spec#*|}"
    ev "$C.endActivity(); true" >/dev/null; sleep 0.3
    ok="$(ev "$EH.trigger('$kind', $data)")"; sleep 0.9
    echo "   $kind $data -> shown=$ok activity=$(ev "$C.activityKey") text='$(viewtxt "$C")'"
    case "$kind$data" in
        battery-low*) shot event-battery 460 0 1000 90 ;;
        privacy*mic*) shot event-mic 460 0 1000 90 ;;
        power*true*) shot event-power 460 0 1000 90 ;;
    esac
done
ev "$C.endActivity(); true" >/dev/null; sleep 0.5
ev "$EH.trigger('wifi', {connected: true, name: 'X', wired: false}); true" >/dev/null; sleep 0.2
echo "   same event twice within 3 s is merged: $(ev "$EH.trigger('wifi', {connected: true, name: 'X', wired: false})")"
ev "$C.endActivity(); $C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 0.8
echo "   not shown while the island is open: $(ev "$EH.trigger('bluetooth', {connected: true, name: 'Y', icon: 'x'})")"
ev "$C._hold(false); $C._setMode('compact'); true" >/dev/null; sleep 0.8
dset events "['wifi']"; sleep 1
echo "   events=[wifi] -> power ignored: $(ev "$EXT._features.find(f => f.constructor.name === 'EventHub').trigger('power', {charging: true, pct: 50})")"
dreset events; sleep 1

echo "== QS panel: sliders + toggles + system (read-only for real system services)"
TG="$Q._modules.find(m => m.constructor.id === 'toggles')"
SY="$Q._modules.find(m => m.constructor.id === 'system')"
# Programmatic hover is reset by Clutter once the pill grows away from the
# (headless) pointer, so open it directly and hold it open for these checks.
ev "$Q._hold(true); $Q._setMode('expanded'); true" >/dev/null; sleep 0.8
echo "   sections: $(ev "JSON.stringify($Q._mainRow.get_children().map(c => c.style_class))")"
echo "   toggles: $(ev "JSON.stringify(Object.fromEntries(Object.entries($TG._toggles).map(([k, t]) => [k, t.actor.visible ? (t.actor.has_style_pseudo_class('checked') ? 'on' : 'off') : 'hidden'])))")"
echo "   geometry: $(state "$Q")"
shot qs-panel 1300 0 620 480
# dark style lives in the sandbox dconf only -> safe to click
BEFORE="$(gsettings get org.gnome.desktop.interface color-scheme)"
ev "$TG._toggles.dark.button.emit('clicked', 1); true" >/dev/null; sleep 0.4
echo "   dark toggle click: color-scheme $BEFORE -> $(gsettings get org.gnome.desktop.interface color-scheme), toggle=$(ev "$TG._toggles.dark.actor.has_style_pseudo_class('checked')")"
gsettings reset org.gnome.desktop.interface color-scheme
TB="$Q._modules.find(m => m.constructor.id === 'qs-tabs')"
expect "genel: hero cards" "$(ev "JSON.stringify($TG._heroes.map(h => h.style_class.includes('di-qs-hero')))")" '[true,true]'
expect "genel: strip chips (power profiles present headless, no airplane)" "$(ev "$TG._strip.get_children().filter(c => c.visible).length")" '5'
expect "qs: expanded width ~450 px" "$(ev "Math.round($Q._bg.width) >= 430 && Math.round($Q._bg.width) <= 480")" 'true'
echo "   qs expanded width: $(ev "Math.round($Q._bg.width)")"
# ON toggles are white (:checked in the stylesheet, no inline accent): the real NM / BT state is
# never touched, the pseudo class is faked on the actor and put back afterwards.
WHITE="(a => { const c = a.get_theme_node().get_background_color(); return [c.red, c.green, c.blue].every(v => v >= 230) && c.alpha >= 200; })"
ev "const h = $TG._toggles.wifi.actor, b = $TG._toggles.night.button.get_child(), n = $TG._toggles.night.actor; global._diChk = [h.has_style_pseudo_class('checked'), n.has_style_pseudo_class('checked')]; h.add_style_pseudo_class('checked'); n.add_style_pseudo_class('checked'); true" >/dev/null; sleep 0.3
expect "on: wifi hero card is white" "$(ev "$WHITE($TG._toggles.wifi.actor)")" 'true'
expect "on: strip chip bubble is white" "$(ev "$WHITE($TG._toggles.night.button.get_child())")" 'true'
shot qs-toggles-on 1300 0 620 480
ev "$TG._toggles.wifi.actor.remove_style_pseudo_class('checked'); $TG._toggles.night.actor.remove_style_pseudo_class('checked'); true" >/dev/null; sleep 0.3
expect "off: wifi hero card is not white" "$(ev "$WHITE($TG._toggles.wifi.actor)")" 'false'
expect "off: strip chip bubble is not white" "$(ev "$WHITE($TG._toggles.night.button.get_child())")" 'false'
ev "const [h, n] = global._diChk; delete global._diChk; if (h) $TG._toggles.wifi.actor.add_style_pseudo_class('checked'); if (n) $TG._toggles.night.actor.add_style_pseudo_class('checked'); true" >/dev/null; sleep 0.2
# strip chips have no visible name: hovering shows a tooltip (with the keep-awake time)
ev "$TG._toggles.awake.actor.hover = true; true" >/dev/null; sleep 0.9
expect_re "strip: tooltip on hover" "$(ev "($TG._tip?.visible ?? false) + ':' + ($TG._tipLabel?.text ?? '')")" 'true:(Uyanık tut|Keep awake).*'
ev "$TG._toggles.awake.actor.hover = false; true" >/dev/null; sleep 0.4
expect "strip: tooltip gone after hover" "$(ev "$TG._tip?.visible ?? false")" 'false'
# a machine with no Wi-Fi device and no Bluetooth adapter: no such pages (faked, nothing written)
ev "global._realNm = $TG._nm; global._realBt = $TG._bt; const wrap = (o, over) => new Proxy(o, {get: (t, k) => k in over ? over[k] : (typeof t[k] === 'function' ? t[k].bind(t) : t[k])}); $TG._nm = wrap(global._realNm, {get_devices: () => []}); $TG._bt = wrap(global._realBt, {default_adapter: null}); $TG._sync(); true" >/dev/null; sleep 0.4
expect "no network devices: no wifi / bluetooth page" "$(ev "$TB.ctx.pages.ids().some(i => ['wifi', 'bluetooth'].includes(i))")" 'false'
ev "$TG._nm = global._realNm; $TG._bt = global._realBt; delete global._realNm; delete global._realBt; $TG._sync(); true" >/dev/null; sleep 0.4
expect "devices back: pages back" "$(ev "['wifi', 'bluetooth'].every(i => $TB.ctx.pages.ids().includes(i))")" 'true'
# a page shorter than General must not shrink the island under the pointer
H_GENERAL="$(ev "$Q._bg.height")"
ev "$TB.ctx.pages.register({id: 'clipboard', build: h => h.add_child(new imports.gi.St.Label({text: 'tiny'}))}); $TB.ctx.pages.open('clipboard'); true" >/dev/null; sleep 1.2
expect "short page: island not shorter than general" "$(ev "$Q._bg.height >= $H_GENERAL - 1")" 'true'
ev "$TB.ctx.pages.close(); true" >/dev/null; sleep 0.8
# the footer's clipboard button follows the page registry (fake page here, real one in the clipboard section)
expect "clipboard page registered: footer button shown" "$(ev "$SY._clipButton.visible")" 'true'
ev "$SY._clipButton.emit('clicked', 1); true" >/dev/null; sleep 0.8
expect "clipboard button opens the clipboard page" "$(ev "$TB.ctx.pages.current")" 'clipboard'
ev "$TB.ctx.pages.close(); $TB.ctx.pages.unregister('clipboard'); true" >/dev/null; sleep 0.8
expect "clipboard page gone: footer button hidden" "$(ev "$SY._clipButton.visible")" 'false'
ev "$TG._heroMore.wifi.emit('clicked', 1); true" >/dev/null; sleep 1.5
expect "wifi page: opened by the Wi-Fi card" "$(ev "$TB.ctx.pages.current + ':' + $TG._netPage")" 'wifi:wifi'
expect "wifi page: title and switch in the header" "$(ev "$TB._pageTitle.text + ':' + ($TB._headEnd.child?.style_class ?? '')")" 'Wi-Fi:di-switch'
echo "   wifi rows=$(ev "$TG._netBox.get_child_at_index(0)?.get_n_children() ?? 0") panelH=$(ev "$Q._bg.height")"
echo "   focus: other sections hidden on the page: $(ev "JSON.stringify($Q._modules.filter(m => $Q._expandedActors.has(m)).map(m => m.constructor.id + ':' + $Q._expandedActors.get(m).visible))")"
shot qs-wifi 1300 0 620 620
# Wi-Fi turned off while its page is open: the page stays and says so
# NM here is the REAL system service: never write to it. Pretend Wi-Fi is off
# through a proxy on this module only, then put the real client back.
ev "global._realNm = $TG._nm; $TG._nm = new Proxy(global._realNm, {get: (t, k) => k === 'wireless_enabled' ? false : (typeof t[k] === 'function' ? t[k].bind(t) : t[k])}); $TG._netSig = null; $TG._renderWifi(); true" >/dev/null; sleep 0.5
expect "wifi page: stays open with wifi off" "$(ev "$TB.ctx.pages.current + ':' + $TG._netBox?.mapped")" 'wifi:true'
expect_re "wifi page: says off" "$(ev "$TG._netBox.get_child_at_index(0).get_child_at_index(0).get_child_at_index(0).text")" 'Wi-Fi off|Wi-Fi kapalı'
ev "$TG._nm = global._realNm; delete global._realNm; true" >/dev/null
ev "$TB.ctx.pages.close(); true" >/dev/null; sleep 0.8
echo "   back: sections restored: $(ev "JSON.stringify($Q._modules.filter(m => $Q._expandedActors.has(m)).map(m => m.constructor.id + ':' + $Q._expandedActors.get(m).visible))")"
expect "wifi page closed: box dropped" "$(ev "$TG._netBox === null && $TG._netPage === null")" 'true'
ev "$TG._heroMore.bt.emit('clicked', 1); true" >/dev/null; sleep 1
expect "bluetooth page: opened by the Bluetooth card" "$(ev "$TB.ctx.pages.current + ':' + $TG._netPage + ':' + $TB._pageTitle.text")" 'bluetooth:bt:Bluetooth'
shot qs-bluetooth 1300 0 620 620
ev "$TB.ctx.pages.close(); true" >/dev/null; sleep 0.8
ev "$SY._powerButton.emit('clicked', 1); true" >/dev/null; sleep 1
expect "system page: opened by power button" "$(ev "$TB.ctx.pages.current")" 'system'
expect_re "system page: session choices (headless offers only log out)" "$(ev "$SY._sessionRow.get_children().filter(c => c.visible).map(c => c.label).join(', ')")" '.*(Log out|Oturumu kapat)'
expect "system page: power-mode segment (service present headless)" "$(ev "$SY._ppSegment?.visible === true && $SY._ppSegment.get_children().filter(c => c.checked).length")" '1'
expect "system page: battery section only with a battery" "$(ev "!!$SY._batSection?.visible === !!$SY._bat")" 'true'
echo "   battery line: $(ev "$SY._batSection?.visible ? $SY._batPageLabel.text + ' / ' + $SY._batTimeLabel.text : 'none'")"
expect "system page: keep awake off at start" "$(ev "$SY._awakeSegment.get_children().findIndex(c => c.checked)")" '0'
# clicking the active power mode keeps it shown as chosen (set() stubbed: the service is real;
# a real click on a toggle_mode button unchecks it before 'clicked')
ev "global._ppSet = $SY._power.set; $SY._power.set = () => {}; const b = $SY._ppSegment.get_children().find(c => c.checked); b.checked = false; b.emit('clicked', 1); true" >/dev/null; sleep 0.3
expect "power mode: active stays checked after a click on it" "$(ev "$SY._ppSegment.get_children().filter(c => c.checked).length")" '1'
ev "$SY._power.set = global._ppSet; delete global._ppSet; true" >/dev/null
# Headless has no org.gnome.SessionManager, so keep-awake cannot really start here:
# check the click asks for 30 min, then fake the remaining time to check the shown step.
# (Power mode is the REAL system service: never clicked here.)
ev "global._awakeSet = []; const c = $EXT._caffeine; global._awakeOrig = c.set; c.set = sec => { global._awakeSet.push(sec); return global._awakeOrig.call(c, sec); }; true" >/dev/null
ev "$SY._awakeSegment.get_child_at_index(1).emit('clicked', 1); true" >/dev/null; sleep 0.5
expect "keep awake: 30 min button asks for 1800 s" "$(ev "JSON.stringify(global._awakeSet)")" '[1800]'
ev "const c = $EXT._caffeine; c.set = global._awakeOrig; delete global._awakeOrig; Object.defineProperty(c, 'remaining', {get: () => 1790, configurable: true}); c._emit(); true" >/dev/null; sleep 0.3
expect "keep awake 30 min shown as chosen" "$(ev "$SY._awakeSegment.get_children().findIndex(c => c.checked)")" '1'
ev "const c = $EXT._caffeine; delete c.remaining; c._emit(); true" >/dev/null; sleep 0.3
expect "keep awake back off" "$(ev "$SY._awakeSegment.get_children().findIndex(c => c.checked)")" '0'
shot qs-power 1300 0 620 480
ev "$TB.ctx.pages.close(); $Q._hold(false); true" >/dev/null; sleep 0.9
echo "   released, pointer elsewhere -> collapsed: $(ev "$Q.mode")"

echo "== QS pages (registry, ‹ Back header, no tab bar)"
TB="$Q._modules.find(m => m.constructor.id === 'qs-tabs')"
SY="$Q._modules.find(m => m.constructor.id === 'system')"
PAGES="JSON.stringify($TB.ctx.pages.ids().sort())"
OTHERS="JSON.stringify($Q._modules.filter(m => m.constructor.id !== 'qs-tabs' && $Q._expandedActors.has(m)).map(m => $Q._expandedActors.get(m).visible))"
ev "$Q._hold(true); $Q._setMode('expanded'); true" >/dev/null; sleep 0.8
expect "pages: starts on general" "$(ev "$TB.ctx.pages.current")" 'general'
expect "pages: registered" "$(ev "$PAGES")" '["bluetooth","sound","system","wifi"]'
expect "pages: no tab bar" "$(ev "$TB._bar === undefined && $TB._buttons === undefined && $TB._tabIds === undefined")" 'true'
expect "pages: header hidden on general" "$(ev "!!$TB._head?.mapped")" 'false'
SEC_BEFORE="$(ev "$OTHERS")"
ev "$TB.ctx.pages.open('system'); true" >/dev/null; sleep 0.8
expect "pages: system page open" "$(ev "$TB.ctx.pages.current + ':' + $TB._host.visible")" 'system:true'
expect "pages: other sections hidden on a page" "$(ev "$Q._modules.filter(m => m.constructor.id !== 'qs-tabs' && $Q._expandedActors.has(m)).some(m => $Q._expandedActors.get(m).visible)")" 'false'
expect_re "pages: header shows back + title" "$(ev "$TB._head.visible + ':' + $TB._back.visible + ':' + $TB._pageTitle.text")" 'true:true:(Sistem|System)'
shot qs-page-system 1300 0 620 520
ev "$TB._back.emit('clicked', 1); true" >/dev/null; sleep 0.8
expect "pages: ‹ Back closes the page" "$(ev "$TB.ctx.pages.current + ':' + $TB._host.visible")" 'general:false'
expect "pages: sections back after ‹ Back" "$(ev "$OTHERS")" "$SEC_BEFORE"
ev "$TB.ctx.pages.open('sound'); true" >/dev/null; sleep 0.8
expect_re "pages: header title follows the page" "$(ev "$TB._pageTitle.text")" 'Ses|Sound'
ev "$Q._hold(false); $Q._collapseAll(false); true" >/dev/null; sleep 0.8
ev "$Q._hold(true); $Q._setMode('expanded'); true" >/dev/null; sleep 0.8
expect "pages: reopens on general" "$(ev "$TB.ctx.pages.current + ':' + $TB._host.visible")" 'general:false'
expect "pages: sections back after reopen" "$(ev "$OTHERS")" "$SEC_BEFORE"
expect "pages: no clipboard page -> no clipboard button" "$(ev "$SY._clipButton.visible")" 'false'
ev "$TB.ctx.pages.open('wifi'); true" >/dev/null; sleep 0.5
dset qs-modules "['toggles']"; sleep 1.8
Q="$ISL.find(i => i._id === 'qs')"
TB="$Q._modules.find(m => m.constructor.id === 'qs-tabs')"
ev "$Q._hold(true); $Q._setMode('expanded'); true" >/dev/null; sleep 0.8
expect "pages: only wifi + bluetooth left" "$(ev "$PAGES")" '["bluetooth","wifi"]'
expect "pages: rebuilt island starts on general" "$(ev "$TB.ctx.pages.current")" 'general'
dset qs-modules "['system']"; sleep 1.8
Q="$ISL.find(i => i._id === 'qs')"
TB="$Q._modules.find(m => m.constructor.id === 'qs-tabs')"
expect "pages: only system left" "$(ev "$PAGES")" '["system"]'
dset qs-modules "[]"; sleep 1.8
Q="$ISL.find(i => i._id === 'qs')"
TB="$Q._modules.find(m => m.constructor.id === 'qs-tabs')"
expect "pages: no pages" "$(ev "$PAGES")" '[]'
dreset qs-modules; sleep 1.8
Q="$ISL.find(i => i._id === 'qs')"
ev "$Q._hold(false); $Q._collapseAll(false); true" >/dev/null; sleep 0.5
echo

echo "== every island hangs from the top edge, closed and open"
MON="global.display.get_monitor_geometry(0)"
POS="(i => { const [x, y] = i._bg.get_transformed_position(); return Math.round(x) + ',' + Math.round(y) + ',' + Math.round(x + i._bg.width); })"
RAD="(i => JSON.stringify(i._radius.map(Math.round)))"
HUNG='\[0,0,([1-9][0-9]*),\2\]'   # \2: expect_re wraps the pattern in ^(…)$
# shoulders beside the body, the light along its bottom: [both shown, left ends at the body, right starts there, light at the bottom]
PARTS="(i => { const b = i._bg, [l, r] = i._shoulders, g = i._light; return [l.visible && r.visible && g.visible, l.x + l.width === b.x, r.x === b.x + b.width, g.y + g.height === b.y + b.height].join(); })"
for i in "$Q" "$ST" "$C"; do
    expect "closed: at y 0, as high as the panel" "$(ev "[$POS($i).split(',')[1], $i._bg.height === Main.layoutManager.panelBox.height].join()")" 0,true
    expect_re "closed: only the bottom corners are round" "$(ev "$RAD($i)")" "$HUNG"
    expect "closed: shoulders and light" "$(ev "$PARTS($i)")" true,true,true,true
done
expect "warning colours the closed meter" "$(ev "const m = $ST._modules.find(x => x._compact?._icon)._compact; const a = m.actor.mapped; m._apply('99%', 0.99, 'crit'); const out = [a, m._value.get_style(), !!m._icon._state.color].join('|'); m._apply('1%', 0.01, 'ok'); out + '|' + m._value.get_style()")" 'true|color: rgb(255,107,94);|true|null'
QX="$(ev "$POS($Q).split(',')[2]")"; SX="$(ev "$POS($ST).split(',')[0]")"
ev "$Q._hold(true); $Q._setMode('expanded'); $ST._hold(true); $ST._setMode('expanded'); true" >/dev/null; sleep 1.5
expect "open: both at y 0, grown from the pill's outer edge" "$(ev "[$POS($Q).split(',').slice(1), $POS($ST).split(',').slice(0, 2)].join()")" "0,$QX,$SX,0"
for i in "$Q" "$ST"; do
    expect_re "open: only the bottom corners are round" "$(ev "$RAD($i)")" "$HUNG"
    expect "open: shoulders and light" "$(ev "$PARTS($i)")" true,true,true,true
done
expect "open: hover up to the screen's edge beside them" "$(ev "[$ST._hb.x === $MON.x, $Q._hb.x + $Q._hb.w === $MON.x + $MON.width].join()")" true,true
expect_re "open: no outline, no second edge" "$(ev "$Q._bg.get_style()")" '.*border-width: 0;'
shot sides-open 0 0 1920 520
ev "$Q._hold(false); $Q._setMode('compact'); $ST._hold(false); $ST._setMode('compact'); true" >/dev/null; sleep 1.2
ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1.5
expect "centre open: at y 0" "$(ev "$POS($C).split(',')[1]")" 0
expect_re "centre open: only the bottom corners are round" "$(ev "$RAD($C)")" "$HUNG"
expect "centre open: shoulders and light" "$(ev "$PARTS($C)")" true,true,true,true
ev "$C._hold(false); $C._setMode('compact'); true" >/dev/null; sleep 1.2
expect "closed again: modes" "$(ev "[$Q.mode, $ST.mode, $C.mode].join(',')")" 'compact,compact,compact'
expect "closed again: as high as the panel" "$(ev "[$Q, $ST, $C].every(i => i._bg.height === Main.layoutManager.panelBox.height)")" true
# a small pill (one that hides): everything shrinks with it, and nothing is left at the edge
ev "$C._bg.set_size(30, 20); true" >/dev/null; sleep 0.2
expect "small pill: shoulders 8 px, radius 10" "$(ev "[$C._shoulder, $C._radius[2]].join()")" 8,10
ev "$C._bg.set_size(4, 1); true" >/dev/null; sleep 0.2
expect "no height: no shoulders, no light" "$(ev "[...$C._shoulders, $C._light].some(a => a.visible)")" false
ev "$C._settle(); true" >/dev/null; sleep 0.3
# a panel that is not at the top edge: nothing to hang from, the pill floats as before
ev "const a = $C._slot.anchor; $C._slot.anchor = function () { const r = a.call(this); return {...r, top: r.top + 40}; }; $C._place(); true" >/dev/null; sleep 0.4
expect "panel away from the edge: four round corners, an outline, no shoulders" "$(ev "[new Set($C._radius).size === 1 && $C._radius[0] > 0, /border-color/.test($C._bg.get_style()), $C._shoulders.some(a => a.visible), Math.round($C._bg.get_transformed_position()[1])].join()")" true,true,false,42
ev "delete $C._slot.anchor; $C._place(); true" >/dev/null; sleep 0.4
expect "... and back" "$(ev "$PARTS($C)")" true,true,true,true
echo

echo "== slider drag keeps the island open"
ev "$Q.actor.hover = true; true" >/dev/null; sleep 0.6
ev "$Q._hold(true); $Q.actor.hover = false; true" >/dev/null; sleep 0.6
echo "   dragging, pointer outside: mode=$(ev "$Q.mode")"
ev "$Q._hold(false); true" >/dev/null; sleep 0.8
echo "   drag released: mode=$(ev "$Q.mode")"

echo "== a click that resizes the open panel does not replay the opening blur"
dset morph-blur true; sleep 1.5
ev "$Q.actor.hover = true; true" >/dev/null; sleep 2
ev "globalThis.__maxBlur = 0; globalThis.__fid = global.stage.connect('after-paint', () => { const fx = $Q._expandedBox.get_effect('di-blur'); if (fx) __maxBlur = Math.max(__maxBlur, fx.radius); }); true" >/dev/null
H0="$(ev "$Q._bg.height")"
ev "const k = $Q._expandedInner.get_children(); k[k.length - 1].hide(); $Q._requestExpandedRelayout(); true" >/dev/null; sleep 1.2
ev "const k = $Q._expandedInner.get_children(); k[k.length - 1].show(); $Q._requestExpandedRelayout(); true" >/dev/null; sleep 1.2
echo "   re-measure: height $H0 -> $(ev "$Q._bg.height")"
expect "re-measure: content blur" "$(ev "__maxBlur")" 0
expect "re-measure: open" "$(ev "$Q.mode")" expanded
ev "$Q.actor.hover = false; true" >/dev/null; sleep 2
ev "__maxBlur = 0; $Q.actor.hover = true; true" >/dev/null; sleep 1.5
expect "real open still blurs" "$(ev "__maxBlur > 0")" true
ev "global.stage.disconnect(__fid); $Q.actor.hover = false; true" >/dev/null; sleep 1.5
gsettings --schemadir "$HERE/$UUID/schemas" reset "$SCHEMA" morph-blur; sleep 1.5

echo "== music (fake MPRIS player: red cover, then blue)"
MUSIC_CARD_H=160; MUSIC_ISLAND_W=610   # measured on main before the poster redesign
MU="$C._modules.find(m => m.constructor.id === 'music')"
PRE_W="$(ev "Math.round($C.actor.width)")"
echo "   before any player: compact visible=$(ev "$MU._compact.visible") pill w=$PRE_W"
expect "no player: the card is there, empty" "$(ev "[$MU._card.visible, $MU._title.text !== '', $MU._elapsed.text, $MU._playButton.reactive, $MU._next.reactive].join()")" true,true,,false,false
mkdir -p "$SANDBOX/art"
FAKE_EXTRA=1 FAKE_IDENTITY="Text Editor" FAKE_DESKTOP_ENTRY="org.gnome.TextEditor" python3 "$HERE/tests/fake-player.py" "$SANDBOX/art" &
FAKE_PID=$!
sleep 3
ev "$C.endActivity('music'); true" >/dev/null; sleep 1   # the preview of the first song: no pointer here to hold it, and its end would close the card
echo "   player found: title=$(ev "$MU._info?.title") status=$(ev "$MU._info?.status") compact visible=$(ev "$MU._compact.visible")"
echo "   art accent (red cover, white border): $(ev "$MU._art?.accent") tint=$(ev "JSON.stringify($MU._art?.tint)") eq animating=$(ev "$MU._compactEq._bars[0].get_transition('scale-y') !== null")"
echo "   pill grew: $PRE_W -> $(ev "Math.round($C._bg.width)")"
shot music-compact 560 0 800 60
ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1.3   # hold: no pointer in headless, auto-collapse would close it
echo "   card: title=$(ev "$MU._title.text") artist=$(ev "$MU._artist.text") album=$(ev "$MU._album.text") time=$(ev "$MU._elapsed.text")/$(ev "$MU._remaining.text") visible=$(ev "$MU._card.visible && $MU._progressBox.visible")"
echo "   palette: accent=$(ev "$MU._art?.accent") accent2=$(ev "$MU._art?.accent2")"
echo "   card equalizer bars: $(ev "$MU._cardEq._bars.length")"
echo "   the light along the bottom takes the album colour: $(ev "JSON.stringify($C._paint.glow)")"
echo "   body gradient while playing: $(ev "$C._bg.get_style().match(/background-gradient-start: ([^;]+)/)?.[1]") -> $(ev "$C._bg.get_style().match(/background-gradient-end: ([^;]+)/)?.[1]") (not the theme's black)"
echo "   banner is between header and main row: $(ev "$C._expandedInner.get_children().map(c => c === $C._headerRow ? 'header' : c === $C._bannerRow ? 'banner' : c === $C._mainRow ? 'main' : 'tiles').join('>')")"
shot music-card 300 0 1320 330
# poster look: blurred cover backdrop built for the card's exact size, cover on the left edge,
# card height and island width as before the redesign
echo "   card size: $(ev "Math.round($MU._card.width)")x$(ev "Math.round($MU._card.height)") island w=$(ev "Math.round($C._bg.width)")"
expect "music card height unchanged" "$(ev "Math.round($MU._card.height)")" "$MUSIC_CARD_H"
expect "island no wider with the music card" "$(ev "Math.round($C._bg.width)")" "$MUSIC_ISLAND_W"
expect "backdrop built for the card's size" "$(ev "$MU._backSize")" "$(ev "Math.round($MU._card.width) + 'x' + Math.round($MU._card.height)")"
expect "poster on the card's left edge" "$(ev "Math.round($MU._poster.get_transformed_position()[0])")" "$(ev "Math.round($MU._card.get_transformed_position()[0])")"
expect "poster as high as the card" "$(ev "Math.round($MU._poster.height)")" "$(ev "Math.round($MU._card.height)")"
expect "poster has no square behind its faded part" "$(ev "$MU._poster.get_theme_node().get_background_color().alpha")" 0
E1=$(ev "JSON.stringify($MU._cardEq._bars.map(b => b.scale_y.toFixed(2)))"); sleep 0.45
E2=$(ev "JSON.stringify($MU._cardEq._bars.map(b => b.scale_y.toFixed(2)))")
echo "   card equalizer moves (started while the card was hidden): $E1 -> $E2 changed=$([ "$E1" != "$E2" ] && echo true || echo false)"
echo "   music with animations off (reduced motion, VMs, remote desktop)"
REC0=$(grep -c "too much recursion" "$SANDBOX/shell.log")
ANIM="$(ev "imports.gi.St.Settings.get().enable_animations")"
ev "imports.gi.St.Settings.get().inhibit_animations(); $MU._call('PlayPause'); true" >/dev/null; sleep 1
expect "animations off, paused: button shows play" "$(ev "$MU._playIcon.icon_name")" media-playback-start-symbolic
ev "$MU._call('PlayPause'); true" >/dev/null; sleep 1
expect "animations off, resumed: button shows pause" "$(ev "$MU._playIcon.icon_name")" media-playback-pause-symbolic
expect "animations off: no endless equalizer loop" "$(($(grep -c "too much recursion" "$SANDBOX/shell.log") - REC0))" 0
ev "imports.gi.St.Settings.get().uninhibit_animations(); true" >/dev/null
expect "animations setting back" "$(ev "imports.gi.St.Settings.get().enable_animations")" "$ANIM"
CL="$C._modules.find(m => m.constructor.id === 'claude')"
sleep 4
echo "   claude tile (reads the real ~/.claude logs, local only): value=$(ev "$CL._value?.text") unit=$(ev "$CL._unit?.text") ring=$(ev "$CL._ringText?.text") sub=$(ev "$CL._sub?.text") entries=$(ev "$CL._entries.size") files=$(ev "$CL._files.size")"
dset claude-token-limit 20000; sleep 2; ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 4
echo "   with a 20M limit: value=$(ev "$CL._value?.text") unit=$(ev "$CL._unit?.text") ring=$(ev "$CL._ringText?.text") frac=$(ev "$CL._ringFrac.toFixed(2)")"
shot claude-card 600 0 720 640
echo "   open agents panel (fake sessions; opened directly here, the real pointer is tried below):"
echo "     closed at first: visible=$(ev "$CL._agentsBox.visible") badge=$(ev "$CL._agentBadge.visible")"
W0=$(ev "Math.round($C._bg.width)")
ev "$CL._agents.clear(); const n = Date.now(); \
$CL._agents.set('a', {session: 'a', cwd: '/h/demo-app', t: n - 3000, subT: n - 2000, tool: {id: 't1', name: 'Bash', target: 'cd /h/demo-app && NODE_ENV=test npm test -- --reporter verbose --grep a-very-long-pattern-that-used-to-widen-the-whole-island-by-eighty-pixels'}, text: '', prompt: 'add a login page', pending: 't1'}); \
$CL._agents.set('b', {session: 'b', cwd: '/h/notes', t: n - 7 * 60000, subT: 0, tool: {id: 't2', name: 'Edit', target: 'lib/x.js'}, text: 'Done: tests pass', prompt: 'fix the bug', pending: null}); \
$CL._renderAgents(); true" >/dev/null
echo "     badge: '$(ev "$CL._agentBadge.text")' visible=$(ev "$CL._agentBadge.visible")"
CAL="$C._modules.find(m => m.constructor.id === 'calendar')"
NL="$C._modules.find(m => m.constructor.id === 'notifications')"
expect "notifications within one second: newest first" "$(ev "const at = us => ({id: us, datetime: GLib.DateTime.new_from_unix_local(1000).add(us)}); $NL._notifications.call({_tray: {getSources: () => [{notifications: [at(100000)]}, {notifications: [at(400000), at(1200000)]}, {notifications: [at(700000)]}]}}).map(n => n.id / 100000).join()")" 12,7,4,1
H_CLOSED=$(ev "Math.round($C._bg.height)"); CARD_BOTTOM=$(ev "Math.round($CL._card.get_transformed_position()[1] + $CL._card.height)")
# frame samples while it opens: [island h, main row h, panel h] every 16 ms for ~0.5 s
SAMPLE="globalThis.__s = []; let n = 0; imports.gi.GLib.timeout_add(imports.gi.GLib.PRIORITY_HIGH, 16, () => { __s.push([Math.round($C._bg.height), Math.round($C._mainRow.height), Math.round($CL._agentsBox.visible ? $CL._agentsBox.height : 0)]); return ++n < 32 ? true : false; })"
SMOOTH="JSON.stringify({island: [...new Set(__s.map(x => x[0]))], steps: new Set(__s.map(x => x[1])).size, sum: [...new Set(__s.map(x => x[1] + x[2]))].length})"
ev "$SAMPLE; $CL._showAgents(); true" >/dev/null; sleep 0.8
echo "     opening frames: $(ev "$SMOOTH")"
expect "smooth open: island height same on every frame (±2)" "$(ev "Math.max(...__s.map(x => x[0])) - Math.min(...__s.map(x => x[0])) <= 2")" true
expect "smooth open: calendar row eases (5+ heights)" "$(ev "new Set(__s.map(x => x[1])).size >= 5")" true
echo "     open: visible=$(ev "$CL._agentsBox.visible") opacity=$(ev "$CL._agentsBox.opacity") freed=$(ev "$C._condensed?.freed")"
echo "     glance: $(ev "JSON.stringify([$CL._verdict.text, $CL._verdictSub.text, $CL._agentsLine.text, +$CL._gUsed.scale_x.toFixed(2), +$CL._gReach.scale_x.toFixed(2)])")"
expect "grows up: island height unchanged (±2)" "$(ev "Math.abs(Math.round($C._bg.height) - $H_CLOSED) <= 2")" true
expect "grows up: card bottom stays put (±2)" "$(ev "Math.abs(Math.round($CL._card.get_transformed_position()[1] + $CL._card.height) - $CARD_BOTTOM) <= 2")" true
expect "panel above the numbers" "$(ev "$CL._card.get_child_at_index(0) === $CL._agentsBox")" true
expect "open card is warmer" "$(ev "$CL._card.has_style_class_name('di-claude-open')")" true
expect "calendar: only today's date" "$(ev "$CAL._todayLabel.visible && $CAL._full.every(a => !a.visible)")" true
echo "     calendar: '$(ev "$CAL._todayLabel.text")'  notifications: '$(ev "$NL._count.text")'"
expect "notifications: only the count" "$(ev "$NL._count.visible && !$NL._list.visible && !$NL._header.visible")" true
echo "     card width stays in the island: $(ev "$CL._card.width <= $C._expandedInner.width")"
sleep 1
CL_LINE=$(ev "$CL._agentsLine.text")
expect "glance: a verdict line" "$(ev "$CL._verdict.visible && $CL._verdict.text.length > 0")" true
expect "glance: agents as counts" "$CL_LINE" '●  1 çalışıyor      ○  1 bekliyor'
echo "     legend: $(ev "JSON.stringify([$CL._gKeyUsed.text.text, $CL._gKeyReach.text.text])")"
expect "glance: legend says used and estimate" "$(ev "/^kullanılan /.test($CL._gKeyUsed.text.text) && /^tahmin /.test($CL._gKeyReach.text.text)")" true
expect "glance: content fits the panel" "$(ev "$CL._glanceBox.height <= $CL._agentsBox.height")" true
L0=$(ev "$CL.ctx.config.claudeLimit"); ev "$CL.ctx.config.claudeLimit = 1; $CL._render(); true" >/dev/null; sleep 0.2
echo "     tiny limit: $(ev "JSON.stringify([$CL._verdict.text, $CL._verdictSub.text])")"
expect "glance: tiny limit is red (or no session)" "$(ev "!$CL._gBar.visible || ($CL._verdict.has_style_class_name('di-claude-warn') && $CL._gReach.has_style_class_name('di-claude-warn'))")" true
ev "$CL.ctx.config.claudeLimit = $L0; $CL._render(); true" >/dev/null; sleep 1
expect "island no wider (long command)" "$(ev "Math.round($C._bg.width)")" "$W0"
shot claude-agents 600 0 720 760
# many sessions on this 1080 px screen: capped by the free height, the rest is counted
ev "$CL._agents.clear(); const n = Date.now(); for (let i = 0; i < 9; i++) $CL._agents.set('m' + i, {session: 'm' + i, cwd: '/h/p' + i, t: n - i * 1000, subT: 0, tool: null, text: 'x', prompt: 'y', pending: null}); $CL._renderAgents(); true" >/dev/null; sleep 0.3
expect "9 sessions: still one line, counted" "$(ev "$CL._agentsLine.text")" '●  9 çalışıyor'
expect "9 sessions: island height still unchanged (±2)" "$(ev "Math.abs(Math.round($C._bg.height) - $H_CLOSED) <= 2")" true
ev "$CL._agents.clear(); $CL._renderAgents(); true" >/dev/null
echo "     no sessions: '$(ev "$CL._agentsLine.text")' badge hidden=$(ev "!$CL._agentBadge.visible")"
ev "$SAMPLE; $CL._hideAgents(); true" >/dev/null; sleep 0.8
echo "     closing frames: $(ev "$SMOOTH")"
expect "smooth close: island height same on every frame (±2)" "$(ev "Math.max(...__s.map(x => x[0])) - Math.min(...__s.map(x => x[0])) <= 2")" true
expect "smooth close: calendar row eases (5+ heights)" "$(ev "new Set(__s.map(x => x[1])).size >= 5")" true
expect "closed: calendar and notification list back" "$(ev "!$CAL._todayLabel.visible && $CAL._full.every(a => a.visible) && $NL._list.visible && !$NL._count.visible && !$CL._card.has_style_class_name('di-claude-open')")" true
expect "closed: island height as before (±2)" "$(ev "Math.abs(Math.round($C._bg.height) - $H_CLOSED) <= 2")" true
# the real pointer, twice: the panel opened only on the first hover before (the timer id
# was reset to 0 and `??=` never armed it again)
# the welcome dialog holds a grab that keeps hover from every other actor
ev "Main.layoutManager.modalDialogGroup.get_children().forEach(d => d.close?.()); true" >/dev/null; sleep 0.5
ev "globalThis.__ptr ??= imports.gi.Clutter.get_default_backend().get_default_seat().create_virtual_device(imports.gi.Clutter.InputDeviceType.POINTER_DEVICE); globalThis.__mv = (x, y) => __ptr.notify_absolute_motion(global.get_current_time() * 1000, x, y); true" >/dev/null
# the pointer starts in the top-left hot corner: park it, leave the overview it opened
ev "__mv(960, 1000); Main.overview.hide(); true" >/dev/null; sleep 1.5
ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1
ON_CARD="const [x, y] = $CL._card.get_transformed_position(); __mv(x + $CL._card.width / 2, y + 30); true"
OFF_CARD="const [x, y] = $C._bg.get_transformed_position(); __mv(x + 40, y + 20); true"   # the clock line: the open card covers the calendar area
ev "$OFF_CARD" >/dev/null; sleep 0.6
ev "$ON_CARD" >/dev/null; sleep 0.8; H1=$(ev "$CL._agentsBox.visible")
ev "$OFF_CARD" >/dev/null; sleep 0.8; H0=$(ev "$CL._agentsBox.visible")
ev "$ON_CARD" >/dev/null; sleep 0.8; H2=$(ev "$CL._agentsBox.visible")
expect "real pointer: 1st hover / off / 2nd hover" "$H1/$H0/$H2" "true/false/true"
echo "     glance: $(ev "JSON.stringify([$CL._verdict.text, $CL._verdictSub.text, $CL._agentsLine.text])")"
shot claude-open-real 600 0 720 640
ev "__mv(960, 1000); true" >/dev/null; sleep 0.6   # pointer off the island again
echo "     closed again: visible=$(ev "$CL._agentsBox.visible")"
dset claude-agents-panel false; sleep 2; ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1
echo "     setting off: no panel=$(ev "!$CL._agentsBox") no badge=$(ev "!$CL._agentBadge") card still there=$(ev "!!$CL._value")"
dreset claude-agents-panel; sleep 2; ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1
dreset claude-token-limit; sleep 2; ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1
dset claude-real-usage true; sleep 2; ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 6
CL="$C._modules.find(m => m.constructor.id === 'claude')"
echo "   real quota: rows=$(ev "JSON.stringify(($CL._cells ?? []).map(c => [c.name.text, c.pct.text, c.reset.text]))") ring=$(ev "$CL._ringText?.text") note=$(ev "$CL._today?.text") err=$(ev "String($CL._quotaErr)")"
shot claude-quota 600 0 720 660
dreset claude-real-usage; sleep 2; ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1
echo "   play button colour: $(ev "$MU._playButton.get_style()")  progress fill: $(ev "$MU._fill.get_style()")"
# the skip icons swing their way (9 px out, back past the middle, at rest); no real track change in this part
swing_path() {   # BUTTON CLICKS DIR: furthest out > 6 px and back past the middle, in direction DIR; then at rest at 0
    ev "$MU._call = () => {}; $MU._sw = []; $MU._swIcon = $MU.$1.child; $MU._swId = $MU._swIcon.connect('notify::translation-x', a => $MU._sw.push(a.translation_x * $3)); for (let i = 0; i < $2; i++) $MU.$1.emit('clicked', 1); true" >/dev/null
    sleep 1.2
    ev "$MU._swIcon.disconnect($MU._swId); delete $MU._call; $MU._skipDir = 1; [Math.max(...$MU._sw) > 6 && Math.max(...$MU._sw) < 9.5, Math.min(...$MU._sw) < -2, $MU._swIcon.translation_x].join(' ')"
}
expect "next: the icon swings to the right and settles" "$(swing_path _next 1 1)" "true true 0"
expect "previous: the icon swings to the left and settles" "$(swing_path _prev 1 -1)" "true true 0"
expect "next clicked 5 times at once: still settles" "$(swing_path _next 5 1)" "true true 0"
ev "$MU._next.emit('clicked', 1); true" >/dev/null; sleep 1.5
echo "   Next clicked -> title=$(ev "$MU._info?.title") accent=$(ev "$MU._art?.accent") (blue cover => blue accent) progress reset: $(ev "$MU._elapsed.text")"
shot music-card-blue 300 0 1320 330
ev "$MU._playButton.emit('clicked', 1); true" >/dev/null; sleep 1
echo "   PlayPause clicked -> status=$(ev "$MU._info?.status") icon=$(ev "$MU._playIcon.icon_name") eq stopped=$(ev "$MU._compactEq._bars[0].get_transition('scale-y') === null") body back to the theme (gradient runs down)=$(ev "$C._bg.get_style().includes('background-gradient-direction: vertical')")"
ev "$MU._playButton.emit('clicked', 1); true" >/dev/null; sleep 1
ev "$MU._call('SetPosition', new (imports.gi.GLib.Variant)('(ox)', ['/fake/track/1', 90000000])); true" >/dev/null; sleep 2.3
expect_re "SetPosition(90 s) -> elapsed" "$(ev "$MU._elapsed.text")" '1:3[0-9]' 
# a white cover: the backdrop is darkened until white text reads on it (judge the shot by eye)
ev "$MU._call('Next'); true" >/dev/null; sleep 2.5
expect "white cover track" "$(ev "$MU._info?.title")" Kar
shot music-card-white 300 0 1320 330
# no cover at all: the card still builds, music icon over the flat backdrop
ev "$MU._call('Next'); true" >/dev/null; sleep 2.5
expect "no-cover track" "$(ev "$MU._info?.title")" "Kapaksız"
expect "no cover: card shown" "$(ev "$MU._card.visible")" true
expect "no cover: music icon instead of a poster" "$(ev "$MU._posterPlaceholder.visible")" true
expect "no cover: a light square behind the icon" "$(ev "$MU._poster.get_theme_node().get_background_color().alpha > 0")" true
expect "no cover: backdrop built for the card's size" "$(ev "$MU._backSize")" "$(ev "Math.round($MU._card.width) + 'x' + Math.round($MU._card.height)")"
shot music-card-noart 300 0 1320 330
echo "   hover-activity: collapse, then change track -> popup"
ev "$C._hold(false); $C._setMode('compact'); true" >/dev/null; sleep 0.8
ev "$MU._call('Next'); true" >/dev/null; sleep 1.8
echo "   popup: activity=$(ev "$C.activityKey") title=$(ev "$MU._popupTitle?.text") artist=$(ev "$MU._popupArtist?.text")"
shot music-popup 460 0 1000 90
sleep 4.5
echo "   popup ended after ~4 s: mode=$(ev "$C.mode")"
kill $FAKE_PID; wait $FAKE_PID 2>/dev/null; sleep 3.5   # the card is held for 2 s (gap between songs)
echo "   player quit: compact visible=$(ev "$MU._compact.visible") pill w=$(ev "Math.round($C._bg.width)") (back to $PRE_W)"
expect "player quit: the empty card stays, the pill's part goes" "$(ev "[$MU._card.visible, $MU._compact.visible, $MU._player].join()")" true,false,

echo "== resource alerts (thermal / memory / disk)"
EH="$EXT._features.find(f => f.constructor.name === 'EventHub')"
viewtxt() {   # all visible label texts of an island's activity view
    ev "const St = imports.gi.St; const out = []; const w = a => { if (a instanceof St.Label) { if (a.visible && a.text) out.push(a.text); return; } a.get_children?.().forEach(w); }; const root = $1._activityInner.get_child(); if (root) w(root); out.join(' / ')"
}
txt() { viewtxt "$C"; }
alert() {   # label, evaluate-argument
    ev "$C.endActivity(); true" >/dev/null; sleep 0.3
    ev "$EH._evaluate($2); true" >/dev/null; sleep 0.8
    echo "   $1 -> activity=$(ev "$C.activityKey") text='$(txt)'"
}
echo "   real readings are below every limit: activity=$(ev "$C.activityKey")"
alert "CPU 93°C" "{temp: 93}"
alert "CPU 94°C again (already announced)" "{temp: 94}"
ev "$EH._evaluate({temp: 80}); true" >/dev/null
alert "back to 80°C then 95°C (re-armed)" "{temp: 95}"
alert "RAM 93%" "{ram: 0.93}"
alert "disk 97%" "{disk: 0.97, diskFreeGb: 12.3}"
shot event-disk 460 0 1000 90
ev "$EH._firstCheck = true; $EH._armed.thermal = true; $C.endActivity(); true" >/dev/null; sleep 0.3
alert "first reading already hot (silent start)" "{temp: 99}"
ev "$EH._armed.thermal = true; true" >/dev/null
dset events "['wifi']"; sleep 1
echo "   events=[wifi] -> thermal ignored: $(ev "$EXT._features.find(f => f.constructor.name === 'EventHub').trigger('thermal', {c: 99})")"
dreset events; sleep 1

echo "== Super+S (GNOME's Quick Settings shortcut) opens the right island"
# an open overview holds a modal grab of its own, and opening the search closes it: hide it
# first, or the baseline is one too high for every check after that
ev "Main.overview.hide(); true" >/dev/null; sleep 1
MODAL0="$(ev "Main.modalCount")"
echo "   baseline modalCount=$MODAL0"
echo "   toggleQuickSettings replaced: $(ev "Object.prototype.hasOwnProperty.call(Main.panel, 'toggleQuickSettings')")"
ev "Main.panel.toggleQuickSettings(); true" >/dev/null; sleep 0.9
echo "   1st press: mode=$(ev "$Q.mode") pinned=$(ev "$Q.pinned") modal grab taken=$(ev "Main.modalCount === $MODAL0 + 1") GNOME menu open=$(ev "$QSB.menu.isOpen")"
echo "   stays open without the pointer for >5 s (auto-collapse is 5 s)"
sleep 6
echo "   after 6 s: mode=$(ev "$Q.mode")"
shot qs-shortcut 1300 0 620 340
ev "Main.panel.toggleQuickSettings(); true" >/dev/null; sleep 0.9
echo "   2nd press: mode=$(ev "$Q.mode") pinned=$(ev "$Q.pinned") modal grab released=$(ev "Main.modalCount === $MODAL0")"
ev "Main.panel.toggleQuickSettings(); true" >/dev/null; sleep 0.6
ev "$Q.unpin(); $Q._maybeCollapse(); true" >/dev/null; sleep 0.9
echo "   Esc / click outside path (unpin): mode=$(ev "$Q.mode") modal released=$(ev "Main.modalCount === $MODAL0")"
dset shortcut-qs false; sleep 0.3
ev "Main.panel.toggleQuickSettings(); true" >/dev/null; sleep 0.8
echo "   shortcut-qs=false -> GNOME's own menu: open=$(ev "$QSB.menu.isOpen") island mode=$(ev "$Q.mode")"
ev "$QSB.menu.close(false); true" >/dev/null; sleep 0.4
dreset shortcut-qs; sleep 0.5
dset qs-enabled false; sleep 1
ev "Main.panel.toggleQuickSettings(); true" >/dev/null; sleep 0.8
echo "   right island off -> GNOME's own menu: open=$(ev "$QSB.menu.isOpen")"
ev "$QSB.menu.close(false); true" >/dev/null; sleep 0.4
dreset qs-enabled; sleep 1.2

echo "== keyboard: Caps Lock / Num Lock / layout indicators"
EH="$EXT._features.find(f => f.constructor.name === 'EventHub')"
echo "   keymap watched (state-changed): $(ev "$EH._ids.some(([o]) => o === global.stage.context.get_backend().get_default_seat().get_keymap())")"
for spec in "lockkey|{key: 'caps', on: true}" "lockkey|{key: 'caps', on: false}" "lockkey|{key: 'num', on: true}" "layout|{short: 'TR', name: 'Türkçe (Q)'}"; do
    kind="${spec%%|*}"; data="${spec#*|}"
    ev "$C.endActivity(); true" >/dev/null; sleep 0.3
    ok="$(ev "$EH.trigger('$kind', $data)")"; sleep 0.7
    echo "   $kind $data -> shown=$ok text='$(viewtxt "$C")'"
    case "$data" in *"'caps', on: true"*) shot event-capslock 460 0 1000 90 ;; *TR*) shot event-layout 460 0 1000 90 ;; esac
done
ev "$C.endActivity(); true" >/dev/null; sleep 0.4

echo "== meeting mode (real DND setting in the sandbox dconf)"
QSI="Main.panel.statusArea.quickSettings"
NS="org.gnome.desktop.notifications"
dnd() { gsettings get $NS show-banners; }
echo "   start: show-banners=$(dnd) flag=$(gsettings --schemadir "$HERE/$UUID/schemas" get "$SCHEMA" meeting-dnd-active)"
ev "$QSI._volumeInput.visible = true; true" >/dev/null; sleep 1
echo "   1 s after the mic starts (debounce 2 s): show-banners=$(dnd)"
sleep 2
echo "   3 s: show-banners=$(dnd) flag=$(gsettings --schemadir "$HERE/$UUID/schemas" get "$SCHEMA" meeting-dnd-active) activity=$(ev "$C.activityKey") text='$(viewtxt "$C")'"
shot event-meeting 460 0 1000 90
ev "$C.endActivity(); $QSI._volumeInput.visible = false; true" >/dev/null; sleep 6
echo "   mic released 6 s ago (restore after 10 s): show-banners=$(dnd)"
sleep 6
echo "   12 s after release: show-banners=$(dnd) flag=$(gsettings --schemadir "$HERE/$UUID/schemas" get "$SCHEMA" meeting-dnd-active) activity=$(ev "$C.activityKey") text='$(viewtxt "$C")'"
ev "$C.endActivity(); true" >/dev/null
echo "   a short mic blip (< 2 s) never triggers it:"
ev "$QSI._camera.visible = true; true" >/dev/null; sleep 1; ev "$QSI._camera.visible = false; true" >/dev/null; sleep 3
echo "      show-banners=$(dnd)"
echo "   DND already on (user's own choice) -> untouched, and never switched off by us:"
gsettings set $NS show-banners false
ev "$QSI._volumeInput.visible = true; true" >/dev/null; sleep 3
echo "      during: show-banners=$(dnd) flag=$(gsettings --schemadir "$HERE/$UUID/schemas" get "$SCHEMA" meeting-dnd-active)"
ev "$QSI._volumeInput.visible = false; true" >/dev/null; sleep 12
echo "      after:  show-banners=$(dnd) (must stay false = the user's own DND)"
gsettings set $NS show-banners true
echo "   crash recovery: flag left on by a dead session, mic idle -> restored on start"
gsettings set $NS show-banners false
dset meeting-dnd-active true
dset meeting-mode false; sleep 0.8; dset meeting-mode true; sleep 1.5
echo "      show-banners=$(dnd) flag=$(gsettings --schemadir "$HERE/$UUID/schemas" get "$SCHEMA" meeting-dnd-active)"
echo "   disabling mid-call restores DND immediately:"
ev "$QSI._volumeInput.visible = true; true" >/dev/null; sleep 3
echo "      in call: show-banners=$(dnd)"
dset meeting-mode false; sleep 1
echo "      meeting-mode=false: show-banners=$(dnd)"
ev "$QSI._volumeInput.visible = false; true" >/dev/null
dreset meeting-mode; sleep 1

echo "== auto power saver (decisions only: a fake power-profiles service, the real one is never touched)"
APS="$EXT._features.find(f => f.constructor.name === 'AutoPowerSaver')"
ev "global._ppdCalls = []; $APS._ppd = {get_cached_property: () => null, call: (m, p) => { global._ppdCalls.push(m + JSON.stringify(p.deepUnpack())); return Promise.resolve(new (imports.gi.GLib.Variant)('(u)', [42])); }}; true" >/dev/null
ev "$C.endActivity(); true" >/dev/null
ev "$APS._evaluate({state: 2, pct: 45, present: true}); true" >/dev/null; sleep 0.3
echo "   discharging at 45% (limit 20) -> nothing: calls=$(ev "JSON.stringify(global._ppdCalls)") holding=$(ev "$APS.holding")"
ev "$APS._evaluate({state: 2, pct: 19, present: true}); true" >/dev/null; sleep 0.8
echo "   discharging at 19% -> hold: calls=$(ev "JSON.stringify(global._ppdCalls)") holding=$(ev "$APS.holding") text='$(viewtxt "$C")'"
shot event-powersaver 460 0 1000 90
ev "$APS._evaluate({state: 2, pct: 18, present: true}); true" >/dev/null; sleep 0.3
echo "   still discharging at 18% -> no second hold: calls=$(ev "global._ppdCalls.length")"
ev "$C.endActivity(); $APS._evaluate({state: 1, pct: 18, present: true}); true" >/dev/null; sleep 0.8
echo "   charger plugged in -> release: calls=$(ev "JSON.stringify(global._ppdCalls)") holding=$(ev "$APS.holding") text='$(viewtxt "$C")'"
ev "global._ppdCalls = []; $C.endActivity(); $APS._suppressed = true; $APS._evaluate({state: 2, pct: 10, present: true}); true" >/dev/null; sleep 0.3
echo "   user overrode the hold (suppressed) -> no new hold: calls=$(ev "global._ppdCalls.length")"
ev "$APS._evaluate({state: 1, pct: 10, present: true}); $APS._evaluate({state: 2, pct: 10, present: true}); true" >/dev/null; sleep 0.5
echo "   after charging, suppression is cleared -> holds again: calls=$(ev "JSON.stringify(global._ppdCalls)")"
ev "$APS._evaluate({state: 1, pct: 12, present: true}); true" >/dev/null; sleep 0.3
ev "$C.endActivity(); true" >/dev/null
dset auto-power-saver false; sleep 1; dreset auto-power-saver; sleep 1

echo "== disk activity indicator (statistics island)"
DK="$ST._modules.find(m => m.constructor.id === 'disk')"
echo "   disk is in the pill list: $(ev "JSON.stringify($ST._compactModules.map(m => m.constructor.id))") sampler ran: $(ev "$DK._io._prev !== null") hidden while idle: $(ev "!$DK._compact.visible")"
PILL0="$(ev "$ST._compactW")"   # the pill itself (the toast has its own, larger size)
ev "$DK._setActive(true, {readBps: 104857600, writeBps: 94371840, moved: 0}); true" >/dev/null; sleep 1
echo "   big transfer starts: compact visible=$(ev "$DK._compact.visible") label='$(ev "$DK._rate.text")' toast=$(ev "$ST.activityKey") '$(viewtxt "$ST")' pill width $PILL0 -> $(ev "$ST._compactW")"
shot diskio-start 0 0 760 90
echo "   tile shows live speeds while active: '$(ev "$DK._tile._sub.text")'"
sleep 3.6
ev "$DK._setActive(false, {readBps: 0, writeBps: 0, moved: 13314398617}); true" >/dev/null; sleep 1
echo "   transfer ends: compact visible=$(ev "$DK._compact.visible") toast '$(viewtxt "$ST")' pill width back to $(ev "$ST._compactW") (was $PILL0)"
shot diskio-end 0 0 760 90
sleep 3.6
echo "   tile back to capacity: '$(ev "$DK._tile._sub.text")'"

echo "== themes"
# background-color is the plain colour, the gradient's end the one lit at the bottom.
RGB='(s => { const m = /background-color: (?:rgba?[(]([0-9]+), ([0-9]+), ([0-9]+)|#([0-9a-f]{6}))/i.exec(s ?? ""); if (!m) return "none"; return (m[4] ? [0, 2, 4].map(i => parseInt(m[4].substr(i, 2), 16)) : [m[1], m[2], m[3]].map(Number)).join(","); })'
BODY_RGB="$RGB($C._bg.get_style())"
THEME_RGB="$RGB('background-color: ' + $C._cfg.theme.bg)"
for th in midnight sunset forest rose ink; do
    dset theme $th; sleep 1.2
    echo "   $th: accent=$(ev "$C._cfg.accent")"
    expect "$th: body has the theme's colour (r,g,b)" "$(ev "$BODY_RGB")" "$(ev "$THEME_RGB")"
    case "$th" in
        midnight|sunset|rose)
            ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1.2
            shot theme-$th 460 0 1000 330
            ev "$C._hold(false); $C._setMode('compact'); true" >/dev/null; sleep 0.6 ;;
    esac
done
dset theme midnight; sleep 1
ALPHAS="(i => [...i._bg.get_style().matchAll(/gradient-(?:start|end): rgba[(](.*?)[)]/g)].map(m => m[1].split(', ')[3]).join())"
expect "closed body: as see-through as chosen in the simulation" "$(ev "$ALPHAS($C)")" 0.880,0.660
ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1.2
expect "open body: more opaque at the bottom (text over windows)" "$(ev "$ALPHAS($C)")" 0.880,0.750
ev "$C._hold(false); $C._setMode('compact'); true" >/dev/null; sleep 0.8
dset glass-strength 0; sleep 1.2
expect "glass-strength 0: one solid colour" "$(ev "const m = [...$C._bg.get_style().matchAll(/rgba[(].*?[)]/g)].map(x => x[0]); new Set(m).size + ' ' + m[0].endsWith(', 1.000)')")" '1 true'
dset liquid-glass true; sleep 1.5
expect "... but the closed pill of liquid glass keeps its look" "$(ev "$ALPHAS($C)")" 0.880,0.660
dreset liquid-glass; dreset glass-strength; sleep 1.5
dset accent-color "'#ff8800'"; sleep 1.2
expect "own accent overrides the theme's" "$(ev "$C._cfg.accent")" "#ff8800"
dreset accent-color; dreset theme; sleep 1.2
echo "   reset: accent=$(ev "$C._cfg.accent")"
expect "reset: body has the default theme's colour (r,g,b)" "$(ev "$BODY_RGB")" "$(ev "$THEME_RGB")"

echo "== clipboard history (real St.Clipboard, memory only)"
echo "   off by default: store=$(ev "$EXT._clip === null") (nothing reads the clipboard until switched on)"
dset clipboard-history true; sleep 1.5
CL="$EXT._clip"
cliptext() { ev "imports.gi.St.Clipboard.get_default().set_text(imports.gi.St.ClipboardType.CLIPBOARD, '$1'); true" >/dev/null; sleep 0.45; }
echo "   store exists=$(ev "!!$CL") starts empty or with real content: $(ev "$CL.items.length") entries"
ev "$CL.clear(); true" >/dev/null
cliptext "birinci kopya"; cliptext "ikinci kopya"; cliptext "ucuncu kopya"
echo "   3 copies -> newest first: $(ev "JSON.stringify($CL.items.map(i => i.preview))")"
cliptext "birinci kopya"
echo "   copying the first one again moves it up, no duplicate: $(ev "JSON.stringify($CL.items.map(i => i.preview))")"
for i in $(seq 1 12); do cliptext "kayit $i"; done
echo "   after 12 more distinct copies the list keeps 10: $(ev "$CL.items.length") (newest '$(ev "$CL.items[0].preview")', oldest '$(ev "$CL.items[9].preview")')"
ev "const GLib = imports.gi.GLib, St = imports.gi.St; const [ok, data] = GLib.file_get_contents('$SANDBOX/shot.png'); St.Clipboard.get_default().set_content(St.ClipboardType.CLIPBOARD, 'image/png', new GLib.Bytes(data)); true" >/dev/null; sleep 1.2
echo "   (clipboard formats after the PNG copy: $(ev "JSON.stringify(imports.gi.St.Clipboard.get_default().get_mimetypes(imports.gi.St.ClipboardType.CLIPBOARD))"))"
echo "   a PNG image: kind=$(ev "$CL.items[0].kind") thumbnail=$(ev "!!$CL.items[0].thumb && ($CL.items[0].thumb.get_width() + 'x' + $CL.items[0].thumb.get_height())") still 10 entries: $(ev "$CL.items.length")"
# (a literal \n would be turned into a real newline by gdbus before it reaches JS)
ev "const nl = String.fromCharCode(10); imports.gi.St.Clipboard.get_default().set_text(imports.gi.St.ClipboardType.CLIPBOARD, 'uzun satir' + nl + nl + '   cok bosluk    ve satir sonlari'); true" >/dev/null; sleep 0.6
echo "   whitespace collapsed in the list text: '$(ev "$CL.items[0].preview")'"
CLM="$Q._modules.find(m => m.constructor.id === 'clipboard')"
TB="$Q._modules.find(m => m.constructor.id === 'qs-tabs')"
ev "$Q._hold(true); $Q._setMode('expanded'); true" >/dev/null; sleep 1.2
SY="$Q._modules.find(m => m.constructor.id === 'system')"
expect "clipboard page present" "$(ev "$TB.ctx.pages.ids().includes('clipboard')")" 'true'
expect "clipboard not on general" "$(ev "$CLM._list === null || $CLM._list === undefined")" 'true'
expect "clipboard button shown in the footer" "$(ev "$SY._clipButton.visible")" 'true'
ev "$SY._clipButton.emit('clicked', 1); true" >/dev/null; sleep 1
expect "clipboard page open" "$(ev "$TB.ctx.pages.current + ':' + $CLM._list?.mapped")" 'clipboard:true'
echo "   right island shows $(ev "$CLM._list.get_n_children()") rows for $(ev "$CL.items.length") entries; Temizle visible=$(ev "$CLM._clear.visible")"
shot qs-clipboard 1260 0 660 560
WANT="$(ev "$CL.items[2].text")"   # a text entry (entry 1 is the image)
ev "$CLM._list.get_child_at_index(2).emit('clicked', 1); true" >/dev/null; sleep 0.8
ev "global._clipRead = null; imports.gi.St.Clipboard.get_default().get_text(imports.gi.St.ClipboardType.CLIPBOARD, (c, t) => { global._clipRead = t; }); true" >/dev/null; sleep 0.6
expect "clicking row 3 puts it back on the clipboard" "$(ev "global._clipRead")" "$WANT"
expect "and it moves to the top" "$(ev "$CL.items[0].preview")" "$WANT"
echo "   ... and closes the island: mode=$(ev "$Q.mode")"
ev "$Q._hold(false); true" >/dev/null
BEFORE_N="$(ev "$CL.items.length")"
dset hover-expand-delay 250; sleep 1.4
echo "   a settings change rebuilds the islands but keeps the history: $BEFORE_N -> $(ev "$EXT._clip.items.length") entries"
dreset hover-expand-delay; sleep 1.2
dset clipboard-history false; sleep 1.2
echo "   clipboard-history=false -> store gone: $(ev "$EXT._clip === null") section hidden: $(ev "!$Q._modules.some(m => m.constructor.id === 'clipboard')")"
expect "clipboard page gone" "$(ev "$Q._modules.find(m => m.constructor.id === 'qs-tabs').ctx.pages.ids().includes('clipboard')")" 'false'
expect "clipboard button hidden" "$(ev "!!$Q._modules.find(m => m.constructor.id === 'system')?._clipButton?.visible")" 'false'
dset clipboard-history true; sleep 1.2
echo "   back on, fresh and empty (history is never kept when switched off): $(ev "!!$EXT._clip") entries=$(ev "$EXT._clip.items.length")"

echo "== features off -> plain GNOME"
dset osd-enabled false; dset notification-preview false; sleep 0.8
echo "   osd patched=$(ev "Object.prototype.hasOwnProperty.call(Main.osdWindowManager, 'showAll')") trayTranslation=$(ev "Main.messageTray.translation_y")"
dreset osd-enabled; dreset notification-preview; sleep 0.8
echo "   back on: features=$(ev "$EXT._features.length")"

echo "== live settings"
dset hover-expand-delay 300; sleep 0.8
echo "   hover-expand-delay=300 -> $(ev "$C._cfg.hoverDelay")"
dset stats-compact-modules "['cpu', 'temp', 'net', 'battery']"; sleep 3
echo "   stats pill metrics: $(ev "JSON.stringify($ST._compactRow.get_children().map(c => c.get_children().map(x => x.text ?? '').join(' ').trim()))")"
shot stats-metrics 0 0 600 60
BATT="$ST._modules.find(m => m.constructor.id === 'battery')"
if [ "$(ev "!!$BATT?._compact")" = true ]; then
    expect "battery glyph knows whether it is on power" "$(ev "$BATT._compact._icon._state.charging")" \
        "$(grep -qx Discharging /sys/class/power_supply/BAT*/status && echo false || echo true)"
fi
dreset hover-expand-delay; dreset stats-compact-modules; sleep 0.8
dset stats-enabled false; sleep 1
echo "   stats-enabled=false -> islands=$(ev "$ISL.length") Activities button back: opacity=$(ev "$ACT.container.opacity") w==natural: $(ev "$ACT.container.width === $ACT.container.get_preferred_width(-1)[1]")"
dreset stats-enabled; sleep 1

echo "== language (independent of the device locale)"
CLK="$C._modules.find(m => m.constructor.id === 'clock')._date.text"
echo "   default tr -> date: $(ev "$CLK")"
dset language en; sleep 1.5
echo "   en -> date: $(ev "$CLK")  qs modules: $(ev "JSON.stringify($Q._modules.map(m=>m.constructor.id))")"
echo "   en toggles labels: $(ev "JSON.stringify(Object.values($Q._modules.find(m=>m.constructor.id==='toggles')._toggles).map(t=>t.title ?? t._title?.text ?? ''))")"
dreset language; sleep 1.5
echo "   tr again -> date: $(ev "$CLK")"
echo

echo "== search (Super+R)"
SR="$C.moduleById('search')"
echo "   keybinding registered: $(ev "$EXT._searchKey === true")"
ev "$EXT._toggleSearch(); true" >/dev/null; sleep 1
echo "   open: $(ev "$SR.isOpen") pinned=$(ev "$C.pinned") mode=$(ev "$C.mode") entry focused=$(ev "global.stage.get_key_focus() === $SR._entry.clutter_text") others hidden=$(ev "[...$C._expandedActors].filter(([m, a]) => m !== $SR && a.visible).length")"
ev "$SR._entry.text = 'term'; true" >/dev/null; sleep 2
echo "   'term' -> rows=$(ev "$SR._results.length") first=$(ev "$SR._results[0]?.meta.name") sections=$(ev "$SR._list.get_children().filter(c => c.style_class === 'di-search-section').map(c => c.text).join(', ')")"
shot search 360 0 1200 520
ev "$SR._entry.text = 'settings'; true" >/dev/null; sleep 2
echo "   'settings' -> rows=$(ev "$SR._results.length") names=$(ev "$SR._results.slice(0, 4).map(r => r.meta.name).join(', ')")"
ev "$SR._select(1); true" >/dev/null
echo "   arrow selection moves: selected=$(ev "$SR._selected")"
ev "$EXT._toggleSearch(); true" >/dev/null; sleep 1
echo "   Super+R again -> closed=$(ev "!$SR.isOpen") pinned=$(ev "$C.pinned") modal released=$(ev "Main.modalCount === $MODAL0") mode=$(ev "$C.mode") sections back=$(ev "[...$C._expandedActors].filter(([m, a]) => m !== $SR && a.visible).length")"
ev "$EXT._toggleSearch(); true" >/dev/null; sleep 1
ev "Main.notify('Arama', 'acikken geldi'); true" >/dev/null; sleep 0.6
expect "notification during a search: the search stays" "$(ev "$SR.isOpen + ' ' + $C.mode + ' ' + $C.pinned")" "true expanded true"
ev "$EXT._toggleSearch(); true" >/dev/null; sleep 0.6
expect "notification during a search: shown after it, no modal grab left" "$(ev "$C.activityKey + ' ' + (Main.modalCount === $MODAL0)")" "notification true"
ev "$C.endActivity(); true" >/dev/null; sleep 0.6
echo

echo "== Claude Code notifications (hook -> D-Bus -> island)"
CT="$C._activityInner.get_child()"
echo '{"hook_event_name":"UserPromptSubmit","cwd":"/home/x/projects/damla","session_id":"s1"}' | python3 "$HERE/tools/damla-claude-hook"; sleep 1.2
NF="$EXT._features.find(f => f._sessions)"
# details of the drops: tests/drops-body.sh
expect "working: one drop, the project's name in the pill" "$(ev "$C._drops?.count + ':' + $NF._name?.text + ':' + ($C._accessory?.get_parent() === $C._compactRow)")" '1:damla:true'
shot claude-working 560 0 800 60
echo '{"hook_event_name":"UserPromptSubmit","cwd":"/home/x/projects/other","session_id":"s2"}' | python3 "$HERE/tools/damla-claude-hook"; sleep 0.5
expect "two sessions: two drops" "$(ev "$C._drops?.count")" '2'
echo '{"hook_event_name":"Stop","cwd":"/home/x/projects/other","session_id":"s2"}' | python3 "$HERE/tools/damla-claude-hook"; sleep 0.8
ev "$C.endActivity('claude'); true" >/dev/null; sleep 1
expect "one finished: one drop" "$(ev "$C._drops?.count")" '1'
echo '{"hook_event_name":"Stop","cwd":"/home/x/projects/damla","session_id":"s1"}' | python3 "$HERE/tools/damla-claude-hook"; sleep 0.6   # the drop flows back first
expect "Stop: the notification" "$(ev "$C.activityKey + ':' + $C.mode")" 'claude:activity'
echo "   title=$(ev "$CT?.get_child_at_index(1).get_child_at_index(0).text") sub=$(ev "$CT?.get_child_at_index(1).get_child_at_index(1).text")"
shot claude-grow 460 0 1000 120
sleep 0.6
P1=$(ev "$C._outlineFx?.phase.toFixed(2)"); sleep 0.3; P2=$(ev "$C._outlineFx?.phase.toFixed(2)")
echo "   wavy outline: actor=$(ev "!!$C._outline") alpha=$(ev "$C._outlineFx?.alpha.toFixed(2)") phase $P1 -> $P2 moving=$([ "$P1" != "$P2" ] && echo true || echo false)"
shot claude-done 460 0 1000 120
sleep 6.5
echo "   after 6 s: activity=$(ev "$C.activityKey") outline removed=$(ev "!$C._outline") drops gone=$(ev "!$C._drops") name gone=$(ev "!$C._accessory")"
echo '{"hook_event_name":"Notification","cwd":"/p/app","message":"Claude needs your permission to use Bash"}' | python3 "$HERE/tools/damla-claude-hook"; sleep 0.8
echo "   permission: title=$(ev "$CT?.get_child_at_index(1).get_child_at_index(0).text") sub=$(ev "$CT?.get_child_at_index(1).get_child_at_index(1).text") duration=$(ev "$C._activity?.duration")"
shot claude-waiting 460 0 1000 120
ev "$C.endActivity('claude'); true" >/dev/null; sleep 1
# Claude's window focused -> nothing; not focused -> shown, click focuses it
WAYLAND_DISPLAY=di-wl-test gnome-text-editor >/dev/null 2>&1 &
ED=$!
sleep 7
EDW="global.display.list_all_windows().find(w => w.get_wm_class()?.toLowerCase().includes('texteditor'))"
ev "Main.activateWindow($EDW); true" >/dev/null; sleep 1
WPID=$(ev "$EDW?.get_pid()")
echo "   editor window: pid=$WPID focused=$(ev "global.display.focus_window === $EDW")"
CALL="gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell/Extensions/Damla --method org.gnome.Shell.Extensions.Damla.ClaudeEvent"
$CALL done proj "" "$WPID,1" "" >/dev/null; sleep 0.8
echo "   window focused (pid $WPID): shown=$(ev "$C.activityKey === 'claude'")"
ev "$EDW.minimize(); true" >/dev/null; sleep 0.5
$CALL done proj "" "$WPID" "" >/dev/null; sleep 0.8
echo "   window not focused: shown=$(ev "$C.activityKey === 'claude'")"
ev "$C._onActivityClicked(1); true" >/dev/null; sleep 0.8
echo "   click -> Claude's window focused: $(ev "global.display.focus_window?.get_pid() === $WPID") island=$(ev "$C.mode")"
kill $ED 2>/dev/null; sleep 1
dset claude-notify false; sleep 1.2
echo '{"hook_event_name":"Stop","cwd":"/x"}' | python3 "$HERE/tools/damla-claude-hook"; sleep 0.6
echo "   claude-notify=false: shown=$(ev "$C.activityKey === 'claude'") D-Bus object gone=$(gdbus introspect --session --dest org.gnome.Shell --object-path /org/gnome/Shell/Extensions/Damla 2>/dev/null | grep -c ClaudeEvent)"
dreset claude-notify; sleep 1.2

echo "== Claude permission buttons + quota warnings"
PERM="gdbus call --session --timeout 20 --dest org.gnome.Shell --object-path /org/gnome/Shell/Extensions/Damla --method org.gnome.Shell.Extensions.Damla.ClaudePermission"
NF="$EXT._features.find(f => f._perm)"
$PERM app Bash "rm -rf build" "" s1 > "$SANDBOX/perm0.txt" 2>&1 &
PP0=$!; sleep 1
echo "   setting off (default): immediate answer=$(cat "$SANDBOX/perm0.txt") shown=$(ev "$C.activityKey === 'claude-permission'")"
dset claude-permission-buttons true; sleep 1.5
NF="$EXT._features.find(f => f._perm)"
$PERM damla Bash "git push origin main" "" s1 > "$SANDBOX/perm1.txt" 2>&1 &
PP1=$!; sleep 1
echo "   on: activity=$(ev "$C.activityKey") mode=$(ev "$C.mode") waiting=$([ -s "$SANDBOX/perm1.txt" ] && echo answered-too-early || echo waiting)"
echo "   texts: $(ev "JSON.stringify($C._activityInner.get_child().get_children().map(c => c.text ?? c.get_children?.().map(x => x.text ?? x.get_children?.().map(y => y.text).join('/')).join('|')))")"
shot claude-permission 360 0 1200 260
BTNS="$C._activityInner.get_child().get_child_at_index(2).get_children()"
ev "$BTNS[1].emit('clicked', 1); true" >/dev/null; sleep 0.8
wait $PP1; echo "   Allow clicked -> hook got: $(cat "$SANDBOX/perm1.txt") activity after=$(ev "String($C.activityKey)")"
$PERM damla Edit "/x/y.py" "" s1 > "$SANDBOX/perm2.txt" 2>&1 &
PP2=$!; sleep 1.2
ev "$BTNS[0].emit('clicked', 1); true" >/dev/null 2>&1
BTNS="$C._activityInner.get_child().get_child_at_index(2).get_children()"
ev "$C._activityInner.get_child().get_child_at_index(2).get_children()[0].emit('clicked', 1); true" >/dev/null; sleep 0.8
wait $PP2; echo "   Deny clicked -> hook got: $(cat "$SANDBOX/perm2.txt")"
# queue: two at once, answered one after the other
$PERM p Bash "one" "" a > "$SANDBOX/q1.txt" 2>&1 &
Q1=$!; sleep 0.5
$PERM p Bash "two" "" b > "$SANDBOX/q2.txt" 2>&1 &
Q2=$!; sleep 0.8
echo "   two waiting: queued=$(ev "$NF._perm.length") showing=$(ev "$NF._permShown?.req.summary")"
ev "$C._activityInner.get_child().get_child_at_index(2).get_children()[1].emit('clicked', 1); true" >/dev/null; sleep 1.5
echo "   first answered=$(cat "$SANDBOX/q1.txt") next showing=$(ev "$NF._permShown?.req.summary")"
ev "$C._activityInner.get_child().get_child_at_index(2).get_children()[0].emit('clicked', 1); true" >/dev/null; sleep 1
wait $Q1 $Q2; echo "   second answered=$(cat "$SANDBOX/q2.txt")"
# closing the island without a click -> 'ask' (Claude Code's own dialog)
$PERM p Bash "three" "" c > "$SANDBOX/q3.txt" 2>&1 &
Q3=$!; sleep 1
ev "$C.endActivity('claude-permission'); true" >/dev/null; sleep 0.8
wait $Q3; echo "   closed without a click -> hook got: $(cat "$SANDBOX/q3.txt")"
# nothing to show -> nothing to approve: immediate 'ask'
echo "   empty summary: answer=$($PERM p mcp__x "" "" e0) shown=$(ev "$C.activityKey === 'claude-permission'")"
# disabling the extension while a request waits -> 'ask', never 'allow'
$PERM p Bash "four" "" d > "$SANDBOX/q4.txt" 2>&1 &
Q4=$!; sleep 1
# flood: 1 on screen + 8 queued, the 3 extra are sent back at once
FLOOD=""
for i in $(seq 1 11); do
    $PERM p Bash "flood $i" "" "f$i" > "$SANDBOX/fl$i.txt" 2>&1 &
    FLOOD="$FLOOD $!"
done
sleep 1.5
echo "   flood of 11 more: queued=$(ev "$NF._perm.length") answered at once=$(cat "$SANDBOX"/fl*.txt | grep -c ask) (want 8 and 3)"
dset claude-permission-buttons false; sleep 2
wait $Q4 $FLOOD; echo "   setting turned off while waiting -> hook got: $(cat "$SANDBOX/q4.txt") flood answers: $(cat "$SANDBOX"/fl*.txt | sort | uniq -c | tr -s ' ' | tr '\n' ' ')"
# Claude's window focused -> ask immediately
dset claude-permission-buttons true; sleep 1.5
WAYLAND_DISPLAY=di-wl-test gnome-text-editor >/dev/null 2>&1 &
ED2=$!
sleep 7
EDW="global.display.list_all_windows().find(w => w.get_wm_class()?.toLowerCase().includes('texteditor'))"
ev "Main.activateWindow($EDW); true" >/dev/null; sleep 1
WPID=$(ev "$EDW?.get_pid()")
echo "   window focused: answer=$($PERM p Bash "five" "$WPID" e) shown=$(ev "$C.activityKey === 'claude-permission'")"
kill $ED2 2>/dev/null; sleep 1
dreset claude-permission-buttons; sleep 1.5
echo

echo "   quota warnings (fake readings):"
QW="$EXT._features.find(f => f.show && f._state)"
echo "   watcher present only with claude-real-usage: $(ev "!!$QW")"
dset claude-real-usage true; sleep 1.5
QW="$EXT._features.find(f => f.show && f._state)"
echo "   with claude-real-usage: watcher=$(ev "!!$QW")"
ev "$QW.show({kind: 'session', percent: 83, resetsAt: Date.now() + 4.7 * 3600e3}, 80, [{kind: 'weekly', percent: 44}]); true" >/dev/null; sleep 0.9
echo "   80%: activity=$(ev "$C.activityKey") title=$(ev "$C._activityInner.get_child().get_child_at_index(1).get_child_at_index(0).text") sub=$(ev "$C._activityInner.get_child().get_child_at_index(1).get_child_at_index(1).text")"
shot claude-quota-warn 460 0 1000 120
ev "$C.endActivity('claude-quota'); true" >/dev/null; sleep 0.8
ev "$QW.show({kind: 'weekly', percent: 96, resetsAt: Date.now() + 2 * 86400e3}, 95, [{kind: 'session', percent: 12}]); true" >/dev/null; sleep 0.9
echo "   95%: title=$(ev "$C._activityInner.get_child().get_child_at_index(1).get_child_at_index(0).text") sub=$(ev "$C._activityInner.get_child().get_child_at_index(1).get_child_at_index(1).text")"
shot claude-quota-crit 460 0 1000 120
ev "$C.endActivity('claude-quota'); true" >/dev/null; sleep 0.5
dreset claude-real-usage; sleep 1.5
echo

echo "== per-app volume (silent sound in the sandbox)"
python3 -c "import wave; w=wave.open('$SANDBOX/silence.wav','wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000); w.writeframes(bytes(8000*2*6)); w.close()"
SL="$Q.moduleById('sliders')"
MX="$SL._mixer"
paplay --client-name=di-test "$SANDBOX/silence.wav" >/dev/null 2>&1 &
PA=$!
sleep 2
TB="$Q._modules.find(m => m.constructor.id === 'qs-tabs')"
ev "$Q._hold(true); $Q._setMode('expanded'); true" >/dev/null; sleep 1
expect "sound: no chevron on general" "$(ev "$SL._chev === undefined || $SL._chev === null")" 'true'
expect "sound: no drawer on general" "$(ev "$SL._drawer === undefined || $SL._drawer === null")" 'true'
shot qs-volume-closed 1300 0 620 520
expect "sound: › button on the volume row" "$(ev "$SL._soundMore?.mapped")" 'true'
ev "$SL._soundMore.emit('clicked', 1); true" >/dev/null; sleep 1
expect "sound page: opened by ›" "$(ev "$TB.ctx.pages.current")" 'sound'
expect "sound page: test stream row" "$(ev "[...$MX._rows.values()].some(e => e.row.get_child_at_index(1).get_child_at_index(0).text === 'di-test')")" 'true'
expect "sound page: mixer visible" "$(ev "$MX._box?.mapped")" 'true'
expect "sound page: volume row" "$(ev "$SL._pageVol?.slider.mapped")" 'true'
echo "   playing: name=$(ev "[...$MX._rows.values()][0]?.row.get_child_at_index(1).get_child_at_index(0).text")"
# only ever move the test's own stream: the sound server is the real one
TEST_ROW="[...$MX._rows.values()].find(e => e.row.get_child_at_index(1).get_child_at_index(0).text === 'di-test')"
ev "$TEST_ROW?.slider && ($TEST_ROW.slider.value = 0.4); true" >/dev/null; sleep 0.5
echo "   slider 40% -> stream volume: $(ev "(() => { const e = $TEST_ROW; return e ? Math.round(e.stream.volume / imports.gi.Gvc.MixerControl.prototype.get_vol_max_norm.call($MX._control) * 100) : 'n/a'; })()")% pct=$(ev "$TEST_ROW?.pct.text")"
expect "sound page: main slider follows general" "$(ev "$SL._pageVol.slider.value === $SL._volSlider.value")" 'true'
shot qs-mixer 1300 0 620 620
ev "$TB.ctx.pages.close(); true" >/dev/null; sleep 0.8
expect "sound page closed: general slider back" "$(ev "$SL._volSlider?.mapped")" 'true'
expect "sound page closed: page refs dropped" "$(ev "$SL._pageVol === null && $MX._box === null")" 'true'
wait $PA 2>/dev/null; sleep 1.5
echo "   finished: rows=$(ev "$MX._rows.size")"
ev "$Q._hold(false); $Q._collapseAll(false); true" >/dev/null; sleep 0.5
echo

echo "== $CYCLES disable/enable cycles (liquid glass + backdrop blur on, center island open at each disable)"
dset liquid-glass true; dset liquid-glass-blur true; sleep 1.5
# live refracted-glass effects anywhere on the stage (shown or not)
GFX="(() => { const w = a => (a.get_effect?.('di-liquid-glass') ? 1 : 0) + a.get_children().reduce((n, c) => n + w(c), 0); return w(global.stage); })()"
GVIS="(() => { const w = a => (a.get_effect?.('di-liquid-glass') && a.visible ? 1 : 0) + a.get_children().reduce((n, c) => n + w(c), 0); return w(global.stage); })()"
ev "$C.actor.hover = true; true" >/dev/null; sleep 1.5
expect "glass on, island open: glass layers (one per island)" "$(ev "$GFX")" 3
expect "glass on, island open: shown" "$(ev "$GVIS")" 1
ev "$C.actor.hover = false; true" >/dev/null; sleep 1.5
echo "   before: $(ev "$COUNTS")"
for i in $(seq 1 "$CYCLES"); do
    ev "$C.actor.hover = true; true" >/dev/null; sleep 0.6   # open: a blur effect exists right now
    gnome-extensions disable "$UUID"; sleep 0.3
    gnome-extensions enable  "$UUID"; sleep 0.5
done
sleep 3
gnome-extensions info "$UUID" | grep -E "State"
echo "   after:  $(ev "$COUNTS")"
expect "after cycles (rebuilt, closed): glass layers" "$(ev "$GFX")" 3
expect "after cycles (rebuilt, closed): shown" "$(ev "$GVIS")" 0
gnome-extensions disable "$UUID"; sleep 1
echo "== disabled"
expect "liquid glass leftovers: glass layers" "$(ev "$GFX")" 0
echo "   chrome: $(ev "JSON.stringify({uiGroup: Main.layoutManager.uiGroup.get_n_children(), tracked: Main.layoutManager._trackedActors.length})")"
echo "   slots restored: $(ev "$SLOTS")"
echo "   osd restored=$(ev "!Object.prototype.hasOwnProperty.call(Main.osdWindowManager, 'showAll')") tray restored=$(ev "Main.messageTray.translation_y === 0 && Main.messageTray.opacity === 255") shortcut restored=$(ev "!Object.prototype.hasOwnProperty.call(Main.panel, 'toggleQuickSettings')") modal released=$(ev "Main.modalCount === $MODAL0")"
shot disabled 560 0 1360 60

echo "== the shell stops while a poll is running (the actors go first, disable() is not called)"
gnome-extensions enable "$UUID"; sleep 1.5
ev "globalThis.__isl = $C; globalThis.__poll = new Promise(r => { globalThis.__pollDone = r; }); __isl._modules.forEach(m => { m.tick = () => __poll; }); true" >/dev/null; sleep 3
expect "a poll is waiting" "$(ev "__isl._ticking")" 'true'
DISPOSED0=$(grep -c "already disposed" "$SANDBOX/shell.log")
ev "__isl.actor.destroy(); __pollDone(); true" >/dev/null; sleep 0.5
expect "poll ends after the actors: finished, not scheduled again" "$(ev "[__isl._ticking, __isl._pollTimer.active].join(':')")" 'false:false'
expect "poll ends after the actors: no disposed actor touched" "$(( $(grep -c "already disposed" "$SANDBOX/shell.log") - DISPOSED0 ))" 0

finish_shell "$SHELL_PID"
