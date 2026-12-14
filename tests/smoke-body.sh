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
# visible bento tiles of an island, row by row: id@col,row WxH
GRIDOF() { echo "(() => { const I = $1; const g = I._gridRow; const lm = g?.layout_manager; return g ? [...(I._gridTiles ?? [])].filter(([, a]) => a.visible).map(([id, c]) => [id, lm.get_child_meta(g, c)]).sort((x, y) => x[1].top_attach - y[1].top_attach || x[1].left_attach - y[1].left_attach).map(([id, ci]) => id + '@' + ci.left_attach + ',' + ci.top_attach + ' ' + ci.width + 'x' + ci.height).join(' ') : 'none'; })()"; }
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

echo "== smoothness: relayouts + radius during one expand/collapse (T1, T8)"
ev "global._di = {hb: 0, inner: 0, row: 0, frames: 0, bad: 0, radii: []};
    const c = $C;
    global._diIds = [
      [c.actor, c.actor.connect('notify::allocation', () => global._di.hb++)],
      [c._expandedInner, c._expandedInner.connect('notify::allocation', () => global._di.inner++)],
      [c._compactRow, c._compactRow.connect('notify::allocation', () => global._di.row++)],
      [c._bg, c._bg.connect('notify::allocation', () => {
          const d = global._di; d.frames++;
          if (c._radius > Math.floor(c._bg.height / 2)) d.bad++;
          if (d.radii[d.radii.length - 1] !== c._radius) d.radii.push(c._radius);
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
echo "   big clock (centre bento: the clock tile): $(ev "$C._modules.find(m => m.constructor.id === 'clock')._timeLabels.at(-1).text")"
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
shot osd 560 0 800 80
ev "Main.osdWindowManager.showAll($VOL, null, 0.6, 1); true" >/dev/null; sleep 0.1
echo "   volume 60% (in place): text=$(ev "$C._activityInner.get_child().get_child_at_index(2).text") morphRunning=$(ev "!!$C._springTl")"
ev "Main.osdWindowManager.showAll(imports.gi.Gio.ThemedIcon.new('input-keyboard-symbolic'), 'Caps Lock', null, null); true" >/dev/null; sleep 0.3
echo "   caps-lock style OSD -> GNOME: gnomeOsdVisible=$(ev "Main.osdWindowManager._osdWindows[0].visible")"
sleep 2
echo "   after 2 s: mode=$(ev "$C.mode")"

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
# bento (design C11): clock column, week, latest notification, Claude strip; no music player yet
expect "centre bento: tiles on the grid (no music: notifications grow down)" "$(ev "$(GRIDOF "$C")")" 'clock@0,0 1x3 calendar@1,0 1x1 notifications@1,1 1x2 claude@0,3 2x1'
expect "centre bento: no header row, old rows empty" "$(ev "$C._headerRow.get_n_children() + $C._mainRow.get_n_children() + $C._tilesRow.get_n_children()")" '0'
expect_re "centre bento: clock tile has time, weekday, date" "$(ev "(() => { const m = $C._modules.find(m => m.constructor.id === 'clock'); return [m._timeLabels.at(-1).text, m._weekday.text, m._longDate.text].join(' | '); })()")" '^[0-9 :∶APM]+ \| [^ ]+ \| [0-9]+ [^ ]+ 20[0-9][0-9]$'
expect "centre bento: the time fits its column (12 h too)" "$(ev "(() => { const l = $C._modules.find(m => m.constructor.id === 'clock')._timeLabels.at(-1); l.text = '12∶59 PM'; const fits = l.get_preferred_width(-1)[1] <= $C._gridTiles.get('clock').width - 16; return fits; })()")" 'true'
expect "centre bento: clock column keeps its width" "$(ev "Math.round($C._gridTiles.get('clock').width)")" '150'
expect "centre bento: week strip, today marked once" "$(ev "(() => { const m = $C._modules.find(m => m.constructor.id === 'calendar'); return m._weekDays.length + ':' + m._weekDays.filter(d => d.col.has_style_class_name('di-week-today')).length; })()")" '7:1'
expect "centre bento: latest notification on its tile" "$(ev "$C._modules.find(m => m.constructor.id === 'notifications')._tileText.text")" 'Paket teslim edildi'
expect "centre bento: Claude strip text not cut" "$(ev "!$C._modules.find(m => m.constructor.id === 'claude')._stripText.clutter_text.get_layout().is_ellipsized()")" 'true'
expect "centre bento: island width kept" "$(ev "Math.round($C._gridRow.width)")" '576'
H_TILES="$(ev "Math.round($C._bg.height)")"
ev "$C._gridTiles.get('calendar').emit('clicked', 1); true" >/dev/null; sleep 0.8
expect "centre page: week tile opens the month" "$(ev "$C._pages.current + ':' + $C._pageTile.visible + ':' + $C._modules.find(m => m.constructor.id === 'calendar')._cells[0].mapped")" 'calendar:true:true'
expect "centre page: covers the right column, clock stays" "$(ev "[$C._gridTiles.get('clock').opacity, $C._gridTiles.get('calendar').opacity, $C._gridTiles.get('notifications').opacity].join(',')")" '255,0,0'
expect "centre page: clock column reaches the bottom, back button shown" "$(ev "$(GRIDOF "$C")" | grep -o 'clock@[^ ]* [^ ]*'):$(ev "$C._pageBack.visible")" 'clock@0,0 1x4:true'
shot center-page-calendar 300 0 1320 460
ev "$C._pageBack.emit('clicked', 1); true" >/dev/null; sleep 0.6
expect "centre page: back closes it" "$(ev "$C._pages.current + ':' + $C._pageTile.visible + ':' + $C._gridTiles.get('calendar').opacity")" 'general:false:255'
expect "centre page: clock column back to its rows" "$(ev "$(GRIDOF "$C")" | grep -o 'clock@[^ ]* [^ ]*')" 'clock@0,0 1x3'
ev "$C._gridTiles.get('notifications').emit('clicked', 1); true" >/dev/null; sleep 0.8
expect "centre page: notification tile opens the list" "$(ev "$C._pages.current + ':' + $C._modules.find(m => m.constructor.id === 'notifications')._list.mapped")" 'notifications:true'
ev "$C._hold(true); $C.actor.hover = false; $C._hold(false); $C._collapseAll(false); true" >/dev/null; sleep 0.8
ev "$C.actor.hover = true; true" >/dev/null; sleep 0.8
expect "centre page: closed when the island closed" "$(ev "$C._pages.current + ':' + $C._pageTile.visible")" 'general:false'
# design D2: resting on the Claude strip opens its card over the right column, the island keeps its height
CL_M="$C._modules.find(m => m.constructor.id === 'claude')"
# the strip itself becomes the card: it narrows to the right column and grows up while its
# colour turns into the card's; the clock column grows down with the clock centred; all back on leave
MW="$C._gridTiles.get('calendar').width"
SW="$(ev "Math.round($CL_M._strip.width)")"
SH="$(ev "Math.round($CL_M._strip.height)")"
ev "$CL_M._strip.hover = true; $C._pages.open('claude'); true" >/dev/null; sleep 0.12
expect "claude morph: the strip narrows to the right column and grows up, colour on its way" "$(ev "(() => { const m = $C._morph; if (!m?.card.visible) return 'no morph'; const c = m.card; return (c.width < $SW - 2 && c.width > $MW + 2) + ':' + (c.y > 0 && c.height > $SH + 2) + ':' + (m.strip.opacity > 0 && m.strip.opacity < 255) + ':' + (m.clock.visible && m.clock.height > 1) + ':' + ($C._pageTile.opacity < 128); })()")" 'true:true:true:true:true'
sleep 1
expect "claude morph: settled into the card, the clock centred" "$(ev "(() => { const m = $C._morph, k = $C._gridTiles.get('clock'); const kids = k.get_children().filter(a => a.visible); const top = kids[0].y + kids[0].translation_y, bot = kids.at(-1).y + kids.at(-1).height + kids.at(-1).translation_y; return !m.card.visible + ':' + $C._pageTile.opacity + ':' + (Math.abs((top + bot) / 2 - k.height / 2) <= 4) + ':' + !k.has_style_class_name('di-clock-morph'); })()")" 'true:255:true:true'
ev "$CL_M._strip.hover = false; $C._pages.close(); true" >/dev/null; sleep 0.12
expect "claude morph: back on leave, the card shrinks into the strip" "$(ev "(c => c.visible && c.width > $MW + 2 && c.width < $SW - 2)($C._morph.card)")" 'true'
sleep 1
expect "claude morph: back to the tiles" "$(ev "(() => { const k = $C._gridTiles.get('clock'); return !$C._morph.card.visible + ':' + $CL_M._strip.opacity + ':' + k.get_children().every(a => a.translation_y === 0) + ':' + !k.has_style_class_name('di-clock-morph'); })()")::$(ev "$(GRIDOF "$C")" | grep -o 'clock@[^ ]* [^ ]*')" 'true:255:true:true::clock@0,0 1x3'
ev "$CL_M._strip.hover = true; true" >/dev/null; sleep 0.6
expect "claude page: hover on the strip opens it" "$(ev "$C._pages.current + ':' + $CL_M._card.mapped")" 'claude:true'
expect "claude page: clock column to the bottom, no back button, strip faded" "$(ev "$(GRIDOF "$C")" | grep -o 'clock@[^ ]* [^ ]*'):$(ev "$C._pageBack.visible + ':' + $CL_M._strip.opacity")" 'clock@0,0 1x4:false:0'
expect "claude page: the card fills the right column (top to bottom)" "$(ev "Math.abs($CL_M._card.height - $C._gridTiles.get('clock').height) <= 2")" 'true'
expect "claude page: island not shorter, clock and page end together" "$(ev "(() => { const c = $C._gridTiles.get('clock'), p = $C._pageTile; return Math.round($C._bg.height) >= $H_TILES - 2 && Math.abs((c.y + c.height) - (p.y + p.height)) <= 1; })()")" 'true'
shot center-page-claude 300 0 1320 460
ev "$CL_M._strip.hover = false; $CL_M._card.hover = true; true" >/dev/null; sleep 0.6
expect "claude page: stays while the pointer is on the card" "$(ev "$C._pages.current")" 'claude'
ev "$CL_M._card.hover = false; true" >/dev/null; sleep 0.6
expect "claude page: closes when the pointer leaves" "$(ev "$C._pages.current")" 'general'
# like the island opening: the page starts faded, lowered and blurred, then settles sharp
sleep 0.6
expect "page opening: starts faded, lowered, blurred" "$(ev "(() => { $C._pages.open('calendar'); const p = $C._pageTile; const fx = p.get_effect('di-page-blur'); return (p.opacity < 128) + ':' + (p.translation_y > 0) + ':' + (fx?.radius > 0); })()")" 'true:true:true'
sleep 1.2
expect "page opening: ends opaque, in place, sharp" "$(ev "(p => p.opacity + ':' + p.translation_y + ':' + !p.get_effect('di-page-blur'))($C._pageTile)")" '255:0:true'
ev "$C._pages.close(); true" >/dev/null; sleep 0.6
ev "$C.actor.hover = false; true" >/dev/null; sleep 0.8
dreset notification-duration; sleep 1   # a settings change rebuilds the islands

echo "== statistics island (top left)"
ev "$ST._hold(true); $ST._setMode('expanded'); true" >/dev/null; sleep 3.5
echo "   modules: $(ev "$ST._modules.map(m => m.constructor.id).join(', ')")"
# bento grid (design L2): every stats tile on the grid, the old rows empty, the graph inside the CPU tile
expect_re "bento: tiles on the grid" "$(ev "$(GRIDOF "$ST")")" 'cpu@0,0 2x2 ram@2,0 1x1 temp@3,0 1x1 net@2,1 1x1 .*procs@[0-9],[0-9] 2x1 .*disk@[0-9],[0-9] 1x1 workspaces@0,[0-9] 4x1'
expect "bento: old rows empty" "$(ev "$ST._mainRow.get_n_children() + $ST._tilesRow.get_n_children() + $ST._bannerRow.get_n_children()")" '0'
expect "bento: no separate graph tile" "$(ev "$ST._expandedActors.has($ST._modules.find(m => m.constructor.id === 'graph'))")" 'false'
expect "bento: cpu tile has the graph" "$(ev "!!$ST._modules.find(m => m.constructor.id === 'cpu')._tile._graph")" 'true'
expect "bento: tiles fill their cells (same height in a row)" "$(ev "(() => { const t = id => $ST._expandedActors.get($ST._modules.find(m => m.constructor.id === id)); return Math.abs(t('ram').height - t('temp').height) < 1 && t('cpu').height > t('ram').height * 1.8; })()")" 'true'
expect "bento: island width fixed" "$(ev "Math.round($ST._gridRow.width)")" '620'
expect "bento: process values not cut" "$(ev "$ST._modules.find(m => m.constructor.id === 'procs')._mem.rows.filter(r => r.row.opacity > 0).every(r => !r.value.clutter_text.get_layout().is_ellipsized())")" 'true'
echo "   main row: $(ev "JSON.stringify($ST._mainRow.get_children().map(c => c.style_class))") tiles: $(ev "$ST._tilesRow.get_n_children()")"
echo "   history samples: cpu=$(ev "$ST._history.series('cpu').length") ram=$(ev "$ST._history.series('ram').length") net=$(ev "$ST._history.series('net-down').length")"
echo "   tile values: $(ev "['cpu', 'ram', 'net'].map(id => id + '=' + $ST._modules.find(m => m.constructor.id === id)?._tile?._value.text).join(' ')")"
echo "   top CPU: $(ev "$ST._modules.find(m => m.constructor.id === 'procs')._cpu.rows.filter(r => r.row.opacity > 0).map(r => r.name.text + ' ' + r.value.text).join(' | ')")"
echo "   top memory: $(ev "$ST._modules.find(m => m.constructor.id === 'procs')._mem.rows.filter(r => r.row.opacity > 0).map(r => r.name.text + ' ' + r.value.text).join(' | ')")"
echo "   gpu tile: $(ev "$ST._modules.some(m => m.constructor.id === 'gpu')") disk tile: $(ev "$ST._modules.some(m => m.constructor.id === 'disk')")"
echo "   geometry: $(state "$ST")"
echo "   expands to the right from the left edge: x=$(ev "Math.round($ST._bg.x + $ST.actor.x)") w=$(ev "Math.round($ST._bg.width)")"
shot stats-expanded 0 0 760 420
ev "$ST._hold(false); $ST._setMode('compact'); true" >/dev/null; sleep 0.8
# a desktop without GPU and battery: the remaining tiles close up, no hole in the first rows
dset stats-modules "['workspaces', 'cpu', 'ram', 'temp', 'net', 'disk', 'graph', 'procs']"; sleep 3
ev "$ST._hold(true); $ST._setMode('expanded'); true" >/dev/null; sleep 2
expect "bento without gpu/battery: tiles close up" "$(ev "$(GRIDOF "$ST")")" 'cpu@0,0 2x2 ram@2,0 1x1 temp@3,0 1x1 net@2,1 1x1 disk@3,1 1x1 procs@0,2 4x1 workspaces@0,3 4x1'
shot stats-no-gpu 0 0 760 420
ev "$ST._hold(false); $ST._setMode('compact'); true" >/dev/null; sleep 0.5
dreset stats-modules; sleep 3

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
echo "   qs grid: $(ev "$(GRIDOF "$Q")")"
# bento (design R5): the tiles of toggles, sliders and system on one grid, no tab bar
expect_re "qs bento: tiles on the grid" "$(ev "$(GRIDOF "$Q")")" 'wifi@0,0 2x1 volume@2,0 [12]x2 .*bt@0,1 2x1 .*battery@[0-9],[0-9] 2x1 .*actions@[0-9],[0-9] [234]x1.*'
expect "qs bento: old rows empty" "$(ev "$Q._mainRow.get_n_children() + $Q._tilesRow.get_n_children()")" '0'
expect "qs bento: no tab bar" "$(ev "!!$Q._modules.find(m => m.constructor.id === 'qs-tabs')._bar")" 'false'
expect "qs bento: battery tile title not cut" "$(ev "(() => { const t = $Q._gridTiles.get('battery'); if (!t?.visible) return true; const w = a => a instanceof imports.gi.St.Label ? [a] : a.get_children().flatMap(w); return w(t).slice(0, 2).every(l => !l.clutter_text.get_layout().is_ellipsized()); })()")" 'true'
SL="$Q._modules.find(m => m.constructor.id === 'sliders')"
expect "qs bento: volume tile shows the volume (fill = value)" "$(ev "(() => { const v = $SL._vol; return Math.abs(v.fill.height / v.track.height - v.value) < 0.05; })()")" 'true'
expect "qs bento: volume label dark only over a high fill" "$(ev "$SL._vol.actor.has_style_class_name('di-fill-full') === ($SL._vol.value > 0.8)")" 'true'
expect_re "qs bento: volume tile percentage" "$(ev "$SL._vol.label.text")" '^([0-9]+%|–|sessiz|muted)$'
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
expect "genel: chip tiles (power profiles present headless, no airplane)" "$(ev "['dark', 'night', 'dnd', 'power', 'awake', 'airplane'].filter(k => $TG._toggles[k].actor.visible).length")" '5'
expect "qs: no wider with cards" "$(ev "$Q._bg.width")" '386'
# strip chips have no visible name: hovering shows a tooltip (with the keep-awake time)
ev "$TG._toggles.awake.actor.hover = true; true" >/dev/null; sleep 0.9
expect_re "strip: tooltip on hover" "$(ev "($TG._tip?.visible ?? false) + ':' + ($TG._tip?.text ?? '')")" 'true:(Uyanık tut|Keep awake).*'
ev "$TG._toggles.awake.actor.hover = false; true" >/dev/null; sleep 0.4
expect "strip: tooltip gone after hover" "$(ev "$TG._tip?.visible ?? false")" 'false'
# a machine with no Wi-Fi device and no Bluetooth adapter: no Network tab (faked, nothing written)
ev "global._realNm = $TG._nm; global._realBt = $TG._bt; const wrap = (o, over) => new Proxy(o, {get: (t, k) => k in over ? over[k] : (typeof t[k] === 'function' ? t[k].bind(t) : t[k])}); $TG._nm = wrap(global._realNm, {get_devices: () => []}); $TG._bt = wrap(global._realBt, {default_adapter: null}); $TG._sync(); true" >/dev/null; sleep 0.4
expect "no network devices: no Network page" "$(ev "$TB.ctx.pages.ids().includes('network')")" 'false'
expect_re "no network devices: the grid closes up" "$(ev "$(GRIDOF "$Q")")" 'volume@0,0 .*'
ev "$TG._nm = global._realNm; $TG._bt = global._realBt; delete global._realNm; delete global._realBt; $TG._sync(); true" >/dev/null; sleep 0.4
expect "devices back: Network page back" "$(ev "$TB.ctx.pages.ids().includes('network')")" 'true'
expect_re "devices back: Wi-Fi tile back on top" "$(ev "$(GRIDOF "$Q")")" 'wifi@0,0 2x1 .*'
# a page shorter than General must not shrink the island under the pointer
H_GENERAL="$(ev "$Q._bg.height")"
ev "$TB.ctx.pages.register({id: 'clipboard', build: h => h.add_child(new imports.gi.St.Label({text: 'tiny'}))}); $TB.ctx.pages.open('clipboard'); true" >/dev/null; sleep 1.2
expect "short page: island not shorter than general" "$(ev "$Q._bg.height >= $H_GENERAL - 1")" 'true'
ev "$TB.ctx.pages.close(); $TB.ctx.pages.unregister('clipboard'); true" >/dev/null; sleep 0.8
ev "$TG._heroMore.wifi.emit('clicked', 1); true" >/dev/null; sleep 1.5
expect "network page: open" "$(ev "$TB.ctx.pages.current")" 'network'
expect_re "network page: wifi + bt sections" "$(ev "$TG._netSections().map(b => b.get_child_at_index(0).get_child_at_index(0).text).join(',')")" 'Wi-Fi,Bluetooth'
echo "   wifi rows=$(ev "$TG._wifiBox.get_child_at_index(1)?.get_n_children() ?? 0") panelH=$(ev "$Q._bg.height")"
echo "   focus: other sections hidden on the page: $(ev "JSON.stringify($Q._modules.filter(m => $Q._expandedActors.has(m)).map(m => m.constructor.id + ':' + $Q._expandedActors.get(m).visible))")"
shot qs-wifi 1300 0 620 620
# Wi-Fi turned off while the page is open: the Bluetooth section must stay
# NM here is the REAL system service: never write to it. Pretend Wi-Fi is off
# through a proxy on this module only, then put the real client back.
ev "global._realNm = $TG._nm; $TG._nm = new Proxy(global._realNm, {get: (t, k) => k === 'wireless_enabled' ? false : (typeof t[k] === 'function' ? t[k].bind(t) : t[k])}); $TG._wifiSig = null; $TG._renderWifi(); true" >/dev/null; sleep 0.5
expect "network page: bt section survives wifi off" "$(ev "$TG._btBox?.mapped === true && $TG._wifiBox?.mapped === true")" 'true'
expect_re "network page: wifi section says off" "$(ev "$TG._wifiBox.get_child_at_index(1).get_child_at_index(0).get_child_at_index(0).text")" 'Wi-Fi off|Wi-Fi kapalı'
ev "$TG._nm = global._realNm; delete global._realNm; true" >/dev/null
ev "$TB.ctx.pages.close(); true" >/dev/null; sleep 0.8
echo "   back: sections restored: $(ev "JSON.stringify($Q._modules.filter(m => $Q._expandedActors.has(m)).map(m => m.constructor.id + ':' + $Q._expandedActors.get(m).visible))")"
expect "network page closed: boxes dropped" "$(ev "$TG._wifiBox === null && $TG._btBox === null")" 'true'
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

echo "== QS pages (no tabs: tiles open the pages, a back button closes them)"
TB="$Q._modules.find(m => m.constructor.id === 'qs-tabs')"
SL="$Q._modules.find(m => m.constructor.id === 'sliders')"
SY="$Q._modules.find(m => m.constructor.id === 'system')"
ev "$Q._hold(true); $Q._setMode('expanded'); true" >/dev/null; sleep 0.8
expect "pages: starts on the tiles" "$(ev "$TB.ctx.pages.current + ':' + $Q._gridRow.visible")" 'general:true'
expect "pages: no back button on the tiles" "$(ev "$TB._back.visible")" 'false'
GRID_BEFORE="$(ev "$(GRIDOF "$Q")")"
ev "$SL._vol.more.emit('clicked', 1); true" >/dev/null; sleep 0.8
expect "pages: volume tile's › opens Sound" "$(ev "$TB.ctx.pages.current + ':' + $TB._host.visible")" 'sound:true'
expect "pages: the page takes the whole grid" "$(ev "$Q._gridRow.visible")" 'false'
expect "pages: back button shown" "$(ev "$TB._back.visible")" 'true'
ev "$TB._back.emit('clicked', 1); true" >/dev/null; sleep 0.8
expect "pages: back button closes the page" "$(ev "$TB.ctx.pages.current + ':' + $Q._gridRow.visible + ':' + $TB._back.visible")" 'general:true:false'
expect "pages: same tiles after the page" "$(ev "$(GRIDOF "$Q")")" "$GRID_BEFORE"
ev "$SY._batTile?.visible ? $SY._batTile.emit('clicked', 1) : $SY._powerButton.emit('clicked', 1); true" >/dev/null; sleep 0.8
expect "pages: battery tile (or ⏻) opens System" "$(ev "$TB.ctx.pages.current")" 'system'
shot qs-tab-system 1300 0 620 520
ev "$Q._hold(false); $Q._collapseAll(false); true" >/dev/null; sleep 0.8
ev "$Q._hold(true); $Q._setMode('expanded'); true" >/dev/null; sleep 0.8
expect "pages: reopens on the tiles" "$(ev "$TB.ctx.pages.current + ':' + $TB._host.visible + ':' + $Q._gridRow.visible")" 'general:false:true'
# the volume tile's drag with a fake target (the real sound volume is never written)
ev "(() => { const W = $SL._vol.constructor; global._fsGot = []; global._fs = new W({iconName: 'audio-volume-high-symbolic', onChange: v => global._fsGot.push(v)}); Main.uiGroup.add_child(global._fs.actor); global._fs.actor.set({x: 0, y: 0, width: 80, height: 160}); return true; })()" >/dev/null; sleep 0.3
expect "fill slider: drag to 3/4 height -> 0.75, one change" "$(ev "(() => { const f = global._fs; const [, ty] = f.track.get_transformed_position(); f._dragTo(ty + f.track.height / 4); return Math.round(f.value * 100) + ':' + global._fsGot.length; })()")" '75:1'
sleep 0.2
expect "fill slider: the fill follows (3/4 of the tile)" "$(ev "Math.round(global._fs.fill.height / global._fs.track.height * 100)")" '75'
ev "global._fs.value = 0.2; true" >/dev/null
expect "fill slider: light label while the fill is low" "$(ev "global._fs.actor.has_style_class_name('di-fill-full')")" 'false'
expect "fill slider: set from outside -> no change event" "$(ev "global._fsGot.length")" '1'
ev "global._fs.actor.destroy(); delete global._fs; delete global._fsGot; true" >/dev/null
dset qs-modules "['toggles']"; sleep 1.8
Q="$ISL.find(i => i._id === 'qs')"
ev "$Q._hold(true); $Q._setMode('expanded'); true" >/dev/null; sleep 0.8
expect_re "qs-modules toggles only: toggle tiles, no volume" "$(ev "$(GRIDOF "$Q")")" 'wifi@0,0 2x1 bt@2,0 2x1 .*'
expect "qs-modules toggles only: only the Network page" "$(ev "JSON.stringify($Q._pages.ids())")" '["network"]'
dset qs-modules "[]"; sleep 1.8
Q="$ISL.find(i => i._id === 'qs')"
expect "qs-modules empty: no tiles" "$(ev "$(GRIDOF "$Q")")" ''
dreset qs-modules; sleep 1.8
Q="$ISL.find(i => i._id === 'qs')"
ev "$Q._hold(false); $Q._collapseAll(false); true" >/dev/null; sleep 0.5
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
# centre bento: the big card, Claude's card and the month are pages over the right column
OPEN_PAGE() { ev "$C._pages.open('$1'); true" >/dev/null; sleep 0.8; }
MU="$C._modules.find(m => m.constructor.id === 'music')"
PRE_W="$(ev "Math.round($C.actor.width)")"
echo "   before any player: compact visible=$(ev "$MU._compact.visible") card visible=$(ev "$MU._card.visible") pill w=$PRE_W"
mkdir -p "$SANDBOX/art"
FAKE_EXTRA=1 FAKE_IDENTITY="Text Editor" FAKE_DESKTOP_ENTRY="org.gnome.TextEditor" python3 "$HERE/tests/fake-player.py" "$SANDBOX/art" &
FAKE_PID=$!
sleep 3
echo "   player found: title=$(ev "$MU._info?.title") status=$(ev "$MU._info?.status") compact visible=$(ev "$MU._compact.visible")"
echo "   art accent (red cover, white border): $(ev "$MU._art?.accent") tint=$(ev "JSON.stringify($MU._art?.tint)") eq animating=$(ev "$MU._compactEq._bars[0].get_transition('scale-y') !== null")"
echo "   pill grew: $PRE_W -> $(ev "Math.round($C._bg.width)")"
shot music-compact 560 0 800 60
ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1.3   # hold: no pointer in headless, auto-collapse would close it
expect "centre bento: music row tile shown with a player" "$(ev "$C._gridTiles.get('music').visible + ':' + $MU._tileTitle.text")" "true:$(ev "$MU._info?.title")"
expect "centre bento: music tile on top of the right column" "$(ev "$(GRIDOF "$C")")" 'clock@0,0 1x3 music@1,0 1x1 calendar@1,1 1x1 notifications@1,2 1x1 claude@0,3 2x1'
ev "$C._gridTiles.get('music').emit('clicked', 1); true" >/dev/null; sleep 0.8
expect "centre page: music tile opens the big card" "$(ev "$C._pages.current + ':' + $MU._card.mapped")" 'music:true'
echo "   card: title=$(ev "$MU._title.text") artist=$(ev "$MU._artist.text") album=$(ev "$MU._album.text") time=$(ev "$MU._elapsed.text")/$(ev "$MU._remaining.text") visible=$(ev "$MU._card.visible && $MU._progressBox.visible")"
echo "   palette: accent=$(ev "$MU._art?.accent") accent2=$(ev "$MU._art?.accent2")"
echo "   card equalizer bars: $(ev "$MU._cardEq._bars.length")"
echo "   pill outline takes the album colour: $(ev "$C._bg.get_style()")"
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
CL="$C._modules.find(m => m.constructor.id === 'claude')"
sleep 4
echo "   claude tile (reads the real ~/.claude logs, local only): value=$(ev "$CL._value?.text") unit=$(ev "$CL._unit?.text") ring=$(ev "$CL._ringText?.text") sub=$(ev "$CL._sub?.text") entries=$(ev "$CL._entries.size") files=$(ev "$CL._files.size")"
dset claude-token-limit 20000; sleep 2; ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 4
OPEN_PAGE claude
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
ev "$CL._showAgents(); true" >/dev/null; sleep 0.6
echo "     open: visible=$(ev "$CL._agentsBox.visible") opacity=$(ev "$CL._agentsBox.opacity") rows=$(ev "$CL._agentsList.get_n_children()")"
echo "     rows: $(ev "JSON.stringify($CL._agentsList.get_children().map(r => r.get_children().map(c => c.text ?? c.get_children().map(x => x.text).filter(Boolean).join('/'))))")"
echo "     card width stays in the island: $(ev "$CL._card.width <= $C._expandedInner.width")"
sleep 1
echo "     rows high=$(ev "JSON.stringify($CL._agentsList.get_children().map(r => Math.round(r.height)))")"
expect "one line per agent (rows < 30 px)" "$(ev "$CL._agentsList.get_children().every(r => r.height < 30)")" true
expect "island no wider (long command)" "$(ev "Math.round($C._bg.width)")" "$W0"
shot claude-agents 600 0 720 760
# many sessions on this 1080 px screen: capped by the free height, the rest is counted
ev "$CL._agents.clear(); const n = Date.now(); for (let i = 0; i < 9; i++) $CL._agents.set('m' + i, {session: 'm' + i, cwd: '/h/p' + i, t: n - i * 1000, subT: 0, tool: null, text: 'x', prompt: 'y', pending: null}); $CL._renderAgents(true); true" >/dev/null; sleep 0.3
echo "     9 sessions: rows allowed=$(ev "$CL._agentRows()") listed=$(ev "$CL._agentsList.get_children().filter(c => c.has_style_class_name('di-agent')).length") last line='$(ev "$CL._agentsList.get_child_at_index($CL._agentsList.get_n_children() - 1).text")' island fits the screen=$(ev "$C.actor.y + $C.actor.height <= global.display.get_monitor_geometry(0).height")"
ev "$CL._agents.clear(); $CL._renderAgents(true); true" >/dev/null
echo "     no sessions: '$(ev "$CL._agentsList.get_child_at_index(0).text")' badge hidden=$(ev "!$CL._agentBadge.visible")"
ev "$CL._hideAgents(); true" >/dev/null; sleep 0.5
# the real pointer, twice: the panel opened only on the first hover before (the timer id
# was reset to 0 and `??=` never armed it again)
# the welcome dialog holds a grab that keeps hover from every other actor
ev "Main.layoutManager.modalDialogGroup.get_children().forEach(d => d.close?.()); true" >/dev/null; sleep 0.5
ev "globalThis.__ptr ??= imports.gi.Clutter.get_default_backend().get_default_seat().create_virtual_device(imports.gi.Clutter.InputDeviceType.POINTER_DEVICE); globalThis.__mv = (x, y) => __ptr.notify_absolute_motion(global.get_current_time() * 1000, x, y); true" >/dev/null
# the pointer starts in the top-left hot corner: park it, leave the overview it opened
ev "__mv(960, 1000); Main.overview.hide(); true" >/dev/null; sleep 1.5
ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1
# centre bento: the card is a page that the Claude strip opens (design D2), so rest on the
# strip first, then move onto the card
ON_STRIP="const [x, y] = $CL._strip.get_transformed_position(); __mv(x + 30, y + $CL._strip.height / 2); true"
ON_CARD="const [x, y] = $CL._card.get_transformed_position(); __mv(x + $CL._card.width / 2, y + 30); true"
OFF_CARD="const [x, y] = $C._bg.get_transformed_position(); __mv(x + 40, y + 150); true"
ev "$OFF_CARD" >/dev/null; sleep 0.6
ev "$ON_STRIP" >/dev/null; sleep 0.8; P1=$(ev "$C._pages.current")
ev "$ON_CARD" >/dev/null; sleep 0.8; H1=$(ev "$CL._agentsBox.visible")
ev "$OFF_CARD" >/dev/null; sleep 0.8; H0=$(ev "$CL._agentsBox.visible"); P0=$(ev "$C._pages.current")
ev "$ON_STRIP" >/dev/null; sleep 0.8
ev "$ON_CARD" >/dev/null; sleep 0.8; H2=$(ev "$CL._agentsBox.visible")
expect "real pointer: strip opens the card / closes off it" "$P1/$P0" "claude/general"
# resting on the strip's right half, which the open card then covers: it must stay open,
# not open and close over and over (the pointer is on the page, not on the card itself)
ev "__mv(960, 1000); true" >/dev/null; sleep 1
ev "global.__opens = 0; global.__pgSub = $C._pages.subscribe(({current}) => { if (current === 'claude') global.__opens++; }); true" >/dev/null
ev "const [x, y] = $CL._strip.get_transformed_position(); __mv(x + $CL._strip.width * 0.8, y + $CL._strip.height / 2); true" >/dev/null; sleep 2.5
expect "real pointer: card under the pointer stays open (no flicker)" "$(ev "$C._pages.current + ':' + global.__opens")" 'claude:1'
ev "global.__pgSub(); delete global.__pgSub; delete global.__opens; __mv(960, 1000); true" >/dev/null; sleep 1
expect "real pointer: 1st hover / off / 2nd hover" "$H1/$H0/$H2" "true/false/true"
echo "     outlook lines: $(ev "JSON.stringify([$CL._outSession.text, $CL._outPace.text, $CL._outEnd.text])")"
ev "__mv(960, 1000); true" >/dev/null; sleep 0.6   # pointer off the island again
echo "     closed again: visible=$(ev "$CL._agentsBox.visible")"
dset claude-agents-panel false; sleep 2; ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1
echo "     setting off: no panel=$(ev "!$CL._agentsBox") no badge=$(ev "!$CL._agentBadge") card still there=$(ev "!!$CL._value")"
dreset claude-agents-panel; sleep 2; ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1
dreset claude-token-limit; sleep 2; ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1
dset claude-real-usage true; sleep 2; ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 6
CL="$C._modules.find(m => m.constructor.id === 'claude')"
OPEN_PAGE claude
echo "   real quota: rows=$(ev "JSON.stringify(($CL._cells ?? []).map(c => [c.name.text, c.pct.text, c.reset.text]))") ring=$(ev "$CL._ringText?.text") note=$(ev "$CL._today?.text") err=$(ev "String($CL._quotaErr)")"
shot claude-quota 600 0 720 660
dreset claude-real-usage; sleep 2; ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1
OPEN_PAGE music
echo "   play button colour: $(ev "$MU._playButton.get_style()")  progress fill: $(ev "$MU._fill.get_style()")"
ev "$MU._next.emit('clicked', 1); true" >/dev/null; sleep 1.5
echo "   Next clicked -> title=$(ev "$MU._info?.title") accent=$(ev "$MU._art?.accent") (blue cover => blue accent) progress reset: $(ev "$MU._elapsed.text")"
shot music-card-blue 300 0 1320 330
ev "$MU._playButton.emit('clicked', 1); true" >/dev/null; sleep 1
echo "   PlayPause clicked -> status=$(ev "$MU._info?.status") icon=$(ev "$MU._playIcon.icon_name") eq stopped=$(ev "$MU._compactEq._bars[0].get_transition('scale-y') === null") body back to the theme (no gradient, theme outline)=$(ev "!$C._bg.get_style().includes('background-gradient') && $C._bg.get_style().includes('rgba(255, 255, 255, 0.08)')")"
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
kill $FAKE_PID; wait $FAKE_PID 2>/dev/null; sleep 1.5
echo "   player quit: compact visible=$(ev "$MU._compact.visible") card visible=$(ev "$MU._card.visible") pill w=$(ev "Math.round($C._bg.width)") (back to $PRE_W)"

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

echo "== Super+A (GNOME's Quick Settings shortcut) opens the right island"
MODAL0="$(ev "Main.modalCount")"   # the headless shell may start with its own modal grab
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
# The body colour is "#rrggbb" only with glass-strength 0; the default (60) and liquid
# glass write "rgba(r, g, b, a)". Compare the r,g,b of either form with the theme's bg.
RGB='(s => { const m = /background-color: (?:rgba?[(]([0-9]+), ([0-9]+), ([0-9]+)|#([0-9a-f]{6}))/i.exec(s ?? ""); if (!m) return "none"; return (m[4] ? [0, 2, 4].map(i => parseInt(m[4].substr(i, 2), 16)) : [m[1], m[2], m[3]].map(Number)).join(","); })'
BODY_RGB="$RGB($C._bg.get_style())"
THEME_RGB="$RGB('background-color: ' + $C._cfg.theme.bg)"
for th in midnight sunset forest rose ink; do
    dset theme $th; sleep 1.2
    echo "   $th: accent=$(ev "$C._cfg.accent") outline=$(ev "($C._bg.get_style() ?? '').match(/border-color: ([^;]+)/)?.[1] ?? 'none'")"
    expect "$th: body has the theme's colour (r,g,b)" "$(ev "$BODY_RGB")" "$(ev "$THEME_RGB")"
    case "$th" in
        midnight|sunset|rose)
            ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1.2
            shot theme-$th 460 0 1000 330
            ev "$C._hold(false); $C._setMode('compact'); true" >/dev/null; sleep 0.6 ;;
    esac
done
dset theme midnight; sleep 1
ev "$C.actor.hover = true; true" >/dev/null; sleep 0.5
echo "   hover brightens the outline: $(ev "($C._bg.get_style() ?? '').match(/border-color: ([^;]+)/)?.[1] ?? 'none'")"
ev "$C.actor.hover = false; true" >/dev/null; sleep 0.8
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
expect "clipboard tile present" "$(ev "$Q._gridTiles.get('clipboard')?.visible")" 'true'
expect "clipboard not on general" "$(ev "$CLM._list === null || $CLM._list === undefined")" 'true'
ev "$Q._gridTiles.get('clipboard').emit('clicked', 1); true" >/dev/null; sleep 1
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
expect "clipboard tile and page gone" "$(ev "!$Q._gridTiles?.has('clipboard') && !$Q._pages.ids().includes('clipboard')")" 'true'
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
dreset hover-expand-delay; dreset stats-compact-modules; sleep 0.8
dset stats-enabled false; sleep 1
echo "   stats-enabled=false -> islands=$(ev "$ISL.length") Activities button back: opacity=$(ev "$ACT.container.opacity") w==natural: $(ev "$ACT.container.width === $ACT.container.get_preferred_width(-1)[1]")"
dreset stats-enabled; sleep 1

echo "== language (independent of the device locale)"
CLK="(m => m._weekday.text + ', ' + m._longDate.text)($C._modules.find(m => m.constructor.id === 'clock'))"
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
expect "search: the bento grid hides while it is open" "$(ev "$SR.isOpen && !$C._gridRow.visible")" 'true'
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
echo

echo "== Claude Code notifications (hook -> D-Bus -> island)"
CT="$C._activityInner.get_child()"
W0=$(ev "Math.round($C._bg.width)")
echo '{"hook_event_name":"UserPromptSubmit","cwd":"/home/x/projects/damla","session_id":"s1"}' | python3 "$HERE/tools/damla-claude-hook"; sleep 1.2
NF="$EXT._features.find(f => f._working)"
WP1=$(ev "$NF._wavePhase.toFixed(2)"); sleep 0.3; WP2=$(ev "$NF._wavePhase.toFixed(2)")
echo "   working: accessory in pill=$(ev "!!$C._accessory && $C._accessory.get_parent() === $C._compactRow") label=$(ev "$NF._pillLabel?.text") pill $W0 -> $(ev "Math.round($C._bg.width)") wave $WP1 -> $WP2"
shot claude-working 560 0 800 60
echo '{"hook_event_name":"UserPromptSubmit","cwd":"/home/x/projects/other","session_id":"s2"}' | python3 "$HERE/tools/damla-claude-hook"; sleep 0.5
echo "   two sessions: label=$(ev "$NF._pillLabel?.text")"
echo '{"hook_event_name":"Stop","cwd":"/home/x/projects/other","session_id":"s2"}' | python3 "$HERE/tools/damla-claude-hook"; sleep 0.4
ev "$C.endActivity('claude'); true" >/dev/null; sleep 1
echo "   one finished: label=$(ev "$NF._pillLabel?.text")"
echo '{"hook_event_name":"Stop","cwd":"/home/x/projects/damla","session_id":"s1"}' | python3 "$HERE/tools/damla-claude-hook"; sleep 0.25
echo "   Stop: activity=$(ev "$C.activityKey") mode=$(ev "$C.mode") title=$(ev "$CT?.get_child_at_index(1).get_child_at_index(0).text") sub=$(ev "$CT?.get_child_at_index(1).get_child_at_index(1).text")"
shot claude-grow 460 0 1000 120
sleep 0.6
P1=$(ev "$C._outlineFx?.phase.toFixed(2)"); sleep 0.3; P2=$(ev "$C._outlineFx?.phase.toFixed(2)")
echo "   wavy outline: actor=$(ev "!!$C._outline") alpha=$(ev "$C._outlineFx?.alpha.toFixed(2)") phase $P1 -> $P2 moving=$([ "$P1" != "$P2" ] && echo true || echo false)"
shot claude-done 460 0 1000 120
sleep 6.5
echo "   after 6 s: activity=$(ev "$C.activityKey") outline removed=$(ev "!$C._outline") working indicator gone=$(ev "!$C._accessory")"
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
ev "$TB.ctx.pages.open('sound'); true" >/dev/null; sleep 1
expect "sound page: open" "$(ev "$TB.ctx.pages.current")" 'sound'
expect "sound page: test stream row" "$(ev "[...$MX._rows.values()].some(e => e.row.get_child_at_index(1).get_child_at_index(0).text === 'di-test')")" 'true'
expect "sound page: mixer visible" "$(ev "$MX._box?.mapped")" 'true'
expect "sound page: volume row" "$(ev "$SL._pageVol?.slider.mapped")" 'true'
echo "   playing: name=$(ev "[...$MX._rows.values()][0]?.row.get_child_at_index(1).get_child_at_index(0).text")"
# only ever move the test's own stream: the sound server is the real one
TEST_ROW="[...$MX._rows.values()].find(e => e.row.get_child_at_index(1).get_child_at_index(0).text === 'di-test')"
ev "$TEST_ROW?.slider && ($TEST_ROW.slider.value = 0.4); true" >/dev/null; sleep 0.5
echo "   slider 40% -> stream volume: $(ev "(() => { const e = $TEST_ROW; return e ? Math.round(e.stream.volume / imports.gi.Gvc.MixerControl.prototype.get_vol_max_norm.call($MX._control) * 100) : 'n/a'; })()")% pct=$(ev "$TEST_ROW?.pct.text")"
expect "sound page: page slider follows the volume tile" "$(ev "Math.abs($SL._pageVol.slider.value - $SL._vol.value) < 0.01")" 'true'
shot qs-mixer 1300 0 620 620
ev "$TB.ctx.pages.close(); true" >/dev/null; sleep 0.8
expect "sound page closed: volume tile back" "$(ev "$SL._vol?.actor.mapped")" 'true'
expect "sound page closed: page refs dropped" "$(ev "$SL._pageVol === null && $MX._box === null")" 'true'
wait $PA 2>/dev/null; sleep 1.5
echo "   finished: rows=$(ev "$MX._rows.size")"
ev "$Q._hold(false); $Q._collapseAll(false); true" >/dev/null; sleep 0.5
echo

echo "== $CYCLES disable/enable cycles (liquid glass + backdrop blur on, center island open at each disable)"
dset liquid-glass true; dset liquid-glass-blur true; sleep 1.5
# live refracted-glass effects anywhere on the stage (shown or not), and the glass-only helper actors
GFX="(() => { const w = a => (a.get_effect?.('di-liquid-glass') ? 1 : 0) + a.get_children().reduce((n, c) => n + w(c), 0); return w(global.stage); })()"
GVIS="(() => { const w = a => (a.get_effect?.('di-liquid-glass') && a.visible ? 1 : 0) + a.get_children().reduce((n, c) => n + w(c), 0); return w(global.stage); })()"
GACT="(() => { const w = a => (a.has_style_class_name?.('di-glass-rim') ? 1 : 0) + a.get_children().reduce((n, c) => n + w(c), 0); return w(global.stage); })()"
ev "$C.actor.hover = true; true" >/dev/null; sleep 1.5
expect "glass on, island open: glass layers (one per island)" "$(ev "$GFX")" 3
expect "glass on, island open: shown" "$(ev "$GVIS")" 1
expect "glass on, island open: rim actors" "$(ev "$GACT")" 3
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
expect "after cycles (rebuilt, closed): rim actors" "$(ev "$GACT")" 3
gnome-extensions disable "$UUID"; sleep 1
echo "== disabled"
expect "liquid glass leftovers: glass layers" "$(ev "$GFX")" 0
expect "liquid glass leftovers: rim actors" "$(ev "$GACT")" 0
echo "   chrome: $(ev "JSON.stringify({uiGroup: Main.layoutManager.uiGroup.get_n_children(), tracked: Main.layoutManager._trackedActors.length})")"
echo "   slots restored: $(ev "$SLOTS")"
echo "   osd restored=$(ev "!Object.prototype.hasOwnProperty.call(Main.osdWindowManager, 'showAll')") tray restored=$(ev "Main.messageTray.translation_y === 0 && Main.messageTray.opacity === 255") shortcut restored=$(ev "!Object.prototype.hasOwnProperty.call(Main.panel, 'toggleQuickSettings')") modal released=$(ev "Main.modalCount === $MODAL0")"
shot disabled 560 0 1360 60

finish_shell "$SHELL_PID"
