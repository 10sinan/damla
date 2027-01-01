#!/usr/bin/env bash
# The music card with several, slow or odd players, fast skipping, and the cover that turns over.
# Run inside the private session of tests/headless-smoke.sh (about 2 minutes):
#   BODY=tests/music-players-body.sh tests/headless-smoke.sh 1 [screenshot-dir]
set -u

ev() {   # evaluate JS inside the shell, print the result without GVariant noise
    gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell \
        --method org.gnome.Shell.Eval "$1" 2>&1 |
        sed -E "s/^\(true, //; s/\)$//; s/\\\\//g; s/^'\"?//; s/\"?'$//"
}
. "$CHECKS"
EXT='Main.extensionManager.lookup("'"$UUID"'").stateObj'
C="$EXT._islands.find(i => i._id === 'center')"
MU="$C._modules.find(m => m.constructor.id === 'music')"
ART="$SANDBOX/art"; LOG="$SANDBOX/players.log"; mkdir -p "$ART"; : > "$LOG"
python3 - "$ART" <<'PY'
import sys, gi
gi.require_version("GdkPixbuf", "2.0")
from gi.repository import GdkPixbuf, GLib
for name, rgb, w, h in [("red", (220, 30, 30), 300, 300), ("green", (30, 200, 40), 300, 300),
                        ("blue", (30, 60, 220), 300, 300), ("wide", (200, 60, 20), 1280, 720)]:
    pb = GdkPixbuf.Pixbuf.new_from_bytes(GLib.Bytes.new(bytes(rgb) * (w * h)), GdkPixbuf.Colorspace.RGB, False, 8, w, h, w * 3)
    pb.savev(f"{sys.argv[1]}/{name}.png", "png", [], [])
n = 256   # a round app logo on nothing, as Chrome sends for a song without a cover
logo = b"".join(bytes((30, 110, 230, 255 if (x - 127.5) ** 2 + (y - 127.5) ** 2 < 128 ** 2 else 0)) for y in range(n) for x in range(n))
GdkPixbuf.Pixbuf.new_from_bytes(GLib.Bytes.new(logo), GdkPixbuf.Colorspace.RGB, True, 8, n, n, n * 4).savev(f"{sys.argv[1]}/logo.png", "png", [], [])
PY

declare -A PID
start() { python3 "$HERE/tests/ctl-player.py" "$1" "$ART" "$LOG" "$2" & PID[$1]=$!; sleep "${3:-1.5}"; }
stop() { kill -CONT "${PID[$1]}"; kill "${PID[$1]}"; wait "${PID[$1]}" 2>/dev/null; unset "PID[$1]"; }
quit_all() { local n; for n in "${!PID[@]}"; do stop "$n"; done; sleep 3.5; }
tell() { gdbus call --session --dest "org.mpris.MediaPlayer2.$1" --object-path /org/mpris/MediaPlayer2 --method test.Ctl.Set "$2" >/dev/null; }
expand() { ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1.5; }
collapse() { ev "$C._hold(false); $C._setMode('compact'); true" >/dev/null; sleep 1.5; }
card() { ev "$MU._info?.title"; }
click() { ev "$MU.$1.emit('clicked', 1); true" >/dev/null; }
heard() { tr '\n' ' ' < "$LOG" | sed 's/ $//'; }

gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell enabled-extensions "['$HELPER', '$UUID']"
gnome-shell --headless --wayland --wayland-display=di-wl-test --no-x11 --virtual-monitor 1920x1080 > "$SANDBOX/shell.log" 2>&1 &
SHELL_PID=$!
for i in $(seq 1 60); do
    gnome-extensions info "$UUID" 2>/dev/null | grep -q "State: ACTIVE\|State: ERROR" && break
    sleep 0.5
done
ev "Main.overview.hide()" >/dev/null; sleep 2
ev "Main.messageTray.getSources().forEach(s => s.destroy())" >/dev/null; sleep 3
# the flat colour a cover picture shows
ev "globalThis.__col = p => { if (!p) return 'none'; const b = p.get_pixels(), o = (p.get_height() >> 1) * p.get_rowstride() + (p.get_width() >> 2) * p.get_n_channels(); const [r, g, bl] = [b[o], b[o + 1], b[o + 2]]; return r > g && r > bl ? 'red' : g > bl ? 'green' : 'blue'; }; true" >/dev/null
REST="(c => [__col(c._bottom.gicon), c._bottom.opacity, c._bottom.scale_x, c._bottom.translation_x, c._bottom.rotation_angle_y, c._top.opacity].join('/'))"

echo "== now-playing preview"
ev "globalThis.__pops = 0; const m = $MU, show = m._showPopup.bind(m); m._showPopup = () => { __pops++; show(); }; true" >/dev/null
PRE=$(ev "$C._compactW")
start a '{"title":"A1","art":"red"}' 2
expect "first song of a player started later: preview" "$(ev "__pops")" 1
sleep 5
ev "const m = $MU, get = m._fetchBytes.bind(m); m._fetchBytes = async u => { if (u.endsWith('green.png')) await new Promise(r => GLib.timeout_add(0, 1200, () => { r(); return false; })); return get(u); }; __pops = 0; true" >/dev/null
tell a '{"title":"A2","art":"green","trackid":"/t/2"}'; sleep 0.7; tell a '{"art":"blue"}'; sleep 2
expect "cover address changes while loading: one preview" "$(ev "__pops + ':' + __col($MU._art.poster)")" 1:blue
# green is still loading when the next song comes: it must not use up that song's preview and turn
sleep 4; ev "$MU._artCache.clear(); __pops = 0; const m = $MU, apply = m._applyArt.bind(m); globalThis.__arts = []; m._applyArt = (a, s) => { __arts.push(__col(a?.poster)); apply(a, s); }; true" >/dev/null
tell a '{"title":"A3","art":"green","trackid":"/t/3"}'; sleep 1.4; tell a '{"title":"A4","art":"red","trackid":"/t/4"}'; sleep 2
expect "a late cover of the song before is dropped" "$(ev "__arts.join() + ' ' + __pops")" "red 1"
ev "delete $MU._applyArt; delete $MU._fetchBytes; delete $MU._showPopup; true" >/dev/null; sleep 4

echo "== pill width after the player quits while the island is open"
expand; stop a; sleep 4; collapse; sleep 1
expect "pill as narrow as before the music" "$(ev "$C._compactW")" "$PRE"

echo "== the next player does not start with the dead player's cover"
expect "cover gone with the player" "$(ev "[$MU._posterCover, $MU._compactCover].map(c => __col(c._bottom.gicon)).join()")" none,none

echo "== which player the card shows"
start a '{"title":"SongA","art":"red"}'; expand
start b '{"title":"VideoB","art":"blue"}'
tell b '{"status":"Paused"}'; sleep 0.5
expect "B paused: back to A, still playing" "$(card)" SongA
: > "$LOG"; tell a '{"status":"Paused"}'; sleep 0.5
expect "A paused: the card stays on A" "$(card)" SongA
click _playButton; sleep 0.5
expect "play resumes A" "$(heard)" a:PlayPause
quit_all
start a '{"title":"SongA","art":"red"}'; start b '{"title":"VideoB","art":"blue"}'
seen=""
for p in a b a; do tell $p '{"cannext":false}'; sleep 0.4; seen="$seen$(card) "; tell $p '{"cannext":true}'; sleep 0.4; done
expect "both playing: the card does not jump" "$seen" "VideoB VideoB VideoB "
quit_all

echo "== a gap between two songs, with another paused player around"
for gap in empty drop; do
    start b '{"title":"TabB","art":"blue","status":"Paused"}'; start a '{"title":"SongA","art":"red"}'
    ev "globalThis.__seen = []; const m = $MU, r = m._refresh.bind(m); m._refresh = h => { r(h); const t = m._info?.title; if (__seen.at(-1) !== t) __seen.push(t); }; true" >/dev/null
    : > "$LOG"
    if [ $gap = drop ]; then tell a '{"dropfor":700,"title":"SongA2","trackid":"/t/2"}'; else tell a '{"empty":true}'; fi
    sleep 0.3; click _playButton; sleep 0.4
    [ $gap = empty ] && tell a '{"empty":false,"title":"SongA2","trackid":"/t/2"}'
    sleep 1
    expect_re "$gap: the card never shows B" "$(ev "__seen.join()")" "(SongA,)?SongA2"
    expect "$gap: a click in the gap does not reach B" "$(grep -c '^b:' "$LOG")" 0
    ev "delete $MU._refresh; true" >/dev/null
    stop a; sleep 3
    expect "$gap: A really quit: the card goes to B" "$(card)" TabB
    quit_all
done

echo "== two tabs with sound in one browser"
# Recorded from Chrome 159: one player for all tabs, its track id names the tab, and between two
# songs the other tab is in front for a moment. Every property comes in a signal of its own.
W=chromium.instance1
tab() {   # TAB SECONDS TITLE ARTIST COVER CANSKIP POSITION -> this tab comes to the front
    tell $W "{\"oneby\":45,\"pos\":$7,\"trackid\":\"/org/chromium/MediaPlayer2/TrackList/Track$1\",\"canprev\":$6,\"cannext\":$6,\"length\":$2000000,\"title\":\"$3\",\"artist\":\"$4\",\"art\":\"$5\",\"status\":\"Playing\"}"
}
video() { tab B 300 Clip Channel blue false 9000000; }
watch() { ev "__seen = []; __pops = 0; true" >/dev/null; }
collapse
start $W '{"title":"S1","artist":"B1","art":"red","trackid":"/org/chromium/MediaPlayer2/TrackList/TrackA"}' 6.5
ev "globalThis.__seen = []; globalThis.__pops = 0; const m = $MU, r = m._refresh.bind(m), s = m._showPopup.bind(m); m._refresh = h => { r(h); const t = m._info?.title + '/' + m._info?.artist; if (__seen.at(-1) !== t) __seen.push(t); }; m._showPopup = () => { __pops++; s(); }; true" >/dev/null
watch; video; sleep 0.8; tab A 210 S2 B2 green true 1000000; sleep 1.8
expect_re "next song: neither the video nor a mix of both is shown" "$(ev "__seen.join()")" "(S1/B1,)?S2/B2"
expect "next song: one preview" "$(ev "__pops")" 1
sleep 4; watch; tell $W '{"status":"Paused"}'; sleep 0.06; video; sleep 0.8; tab A 215 S2b B2 red true 1000000; sleep 1.8
expect_re "... and when Chrome pauses the old song first" "$(ev "__seen.join() + ' ' + __pops")" "(S2/B2,)?S2b/B2 1"
sleep 4; expand
ev "$MU._fetchPosition(); true" >/dev/null; sleep 0.2
BUTTONS="[$MU._prev, $MU._playButton, $MU._next, $MU._track].map(b => b.reactive).join()"
: > "$LOG"; video; sleep 0.9
expect "between two songs: the buttons are off" "$(ev "$BUTTONS")" false,false,false,false
click _playButton; click _next; click _track; ev "$MU._fetchPosition(); true" >/dev/null; sleep 0.3
expect "... a click does not reach the video" "$(heard)" ""
expect "... and the time stays the song's" "$(ev "$MU._pos < 5000000")" true
tab A 220 S3 B3 red true 2000000; sleep 1
expect "the next song: buttons on again" "$(ev "$(echo "$BUTTONS") + ' ' + $MU._info.title")" "true,true,true,true S3"
collapse
video; sleep 3.5
expect "the music really stopped: the card goes to the video" "$(card)" Clip
sleep 3; watch; tab A 220 S3 B3 red true 2000000; sleep 3.5
expect "back to the song from before: shown, no preview" "$(card):$(ev "__pops")" S3:0
watch; tell $W '{"oneby":45,"title":"S3 (real)","artist":"B3 real"}'; sleep 1.5
expect "only the name is corrected: new text, no preview" "$(ev "$MU._title.text + '/' + $MU._artist.text + ':' + __pops")" "S3 (real)/B3 real:0"
watch; tell $W '{"oneby":45,"title":"S4","artist":"B4","art":"blue"}'; sleep 0.8; tell $W '{"length":230000000}'; sleep 1.2
expect "the new song's length comes late: still a preview" "$(card):$(ev "__pops")" S4:1
ev "delete $MU._refresh; delete $MU._showPopup; true" >/dev/null; sleep 4
quit_all

echo "== the cover turns over, from the side of the skip"
collapse; expand
start a '{"title":"S1","art":"red"}' 2
turn() {   # BUTTON JSON -> furthest angle of the old and of the new cover, as signs; the cover at rest
    ev "globalThis.__ang = {o: 0, n: 0}; const c = $MU._posterCover; globalThis.__ids = [[c._bottom, 'o'], [c._top, 'n']].map(([a, k]) => [a, a.connect('notify::rotation-angle-y', () => { if (Math.abs(a.rotation_angle_y) > Math.abs(__ang[k])) __ang[k] = a.rotation_angle_y; })]); true" >/dev/null
    click "$1"; tell a "$2"; sleep 1.8
    ev "__ids.forEach(([a, i]) => a.disconnect(i)); [__ang.o, __ang.n].map(v => Math.abs(v) > 80 ? Math.sign(v) : 'flat').join() + ' ' + $REST($MU._posterCover)"
}
expect "next" "$(turn _next '{"title":"S2","art":"blue","trackid":"/t/2"}')" "-1,1 blue/255/1/0/0/0"
expect "previous" "$(turn _prev '{"title":"S1","art":"red","trackid":"/t/1"}')" "1,-1 red/255/1/0/0/0"
click _prev; sleep 0.5   # only restarts the song: no new track
expect "next after a previous that restarted the song" "$(turn _next '{"title":"S2","art":"blue","trackid":"/t/2"}')" "-1,1 blue/255/1/0/0/0"
click _prev; sleep 3.3
tell a '{"title":"S3","art":"red","trackid":"/t/3"}'; sleep 0.1
expect "song ends by itself long after such a previous: forward" "$(ev "$MU._artDir")" 1
sleep 1.5
if [ -n "$SHOTS" ]; then
    for ms in 120 300; do
        ev "const c = $MU._posterCover, set = c.set.bind(c); c.set = (p, d, s) => { set(p, d, s); GLib.timeout_add(0, $ms, () => { const s = new (imports.gi.Shell.Screenshot)(); globalThis.__shot = s; const f = Gio.File.new_for_path('$SHOTS/turn-$ms.png').replace(null, false, 0, null); s.screenshot_area(600, 0, 720, 260, f, (o, r) => { s.screenshot_area_finish(r); f.close(null); }); return false; }); }; true" >/dev/null
        tell a "{\"title\":\"P$ms\",\"art\":\"$([ $ms = 120 ] && echo green || echo blue)\",\"trackid\":\"/p/$ms\"}"; sleep 2
        ev "delete $MU._posterCover.set; true" >/dev/null
    done
fi

echo "== skipping fast"
ev "const m = $MU, apply = m._applyArt.bind(m); m._applyArt = (a, s) => { const back = m._backNew.opacity > 0 ? m._backNew.content : m._backOld.content, was = m._art0 ?? null; apply(a, s); __after.push(__col(m._posterCover._bottom.gicon) + (m._backOld.content === back ? '' : ' old backdrop')); }; globalThis.__after = []; true" >/dev/null
tell a '{"title":"A","art":"red","trackid":"/a"}'; sleep 2.5; ev "__after = []; true" >/dev/null
# timed inside the shell: three covers, the third while the second still turns / fades in
ev "const say = (ms, j) => GLib.timeout_add(0, ms, () => { Gio.DBus.session.call('org.mpris.MediaPlayer2.a', '/org/mpris/MediaPlayer2', 'test.Ctl', 'Set', new GLib.Variant('(s)', [j]), null, 0, -1, null, null); return false; }); say(10, '{\"title\":\"B\",\"art\":\"blue\",\"trackid\":\"/b\"}'); say(420, '{\"title\":\"C\",\"art\":\"green\",\"trackid\":\"/c\"}'); true" >/dev/null
sleep 2.5
expect "the third cover replaces the second, not the first" "$(ev "__after.join()")" red,blue
expect "fast skip: cover at rest" "$(ev "$REST($MU._posterCover)")" green/255/1/0/0/0
ev "delete $MU._applyArt; true" >/dev/null
tell a '{"art":"blue"}'; sleep 0.15; tell a '{"art":""}'; sleep 1; tell a '{"art":"red"}'; sleep 1.5
expect "cover cleared half-way: the next one is whole" "$(ev "[$MU._posterCover, $MU._compactCover].map($REST).join(' ')")" "red/255/1/0/0/0 red/255/1/0/0/0"
ev "imports.gi.St.Settings.get().inhibit_animations(); true" >/dev/null
click _next; tell a '{"title":"N","art":"blue","trackid":"/n"}'; sleep 1.2
expect "animations off: the new cover is there" "$(ev "$REST($MU._posterCover)")" blue/255/1/0/0/0
ev "imports.gi.St.Settings.get().uninhibit_animations(); true" >/dev/null

echo "== odd metadata"
tell a '{"title":"NoCover","art":"logo","trackid":"/logo"}'; sleep 1.5
expect "the browser's logo is not a cover" "$(ev "$MU._art + ':' + $MU._posterPlaceholder.visible")" null:true
tell a '{"title":"W","art":"wide","trackid":"/w"}'
ev "const P = imports.gi.GdkPixbuf.Pixbuf.prototype; globalThis.__side = 0; globalThis.__sub = P.new_subpixbuf; P.new_subpixbuf = function (x, y, w, h) { __side = w; return __sub.call(this, x, y, w, h); }; true" >/dev/null
sleep 1.5
expect "1280x720 cover: enough pixels for the poster" "$(ev "imports.gi.GdkPixbuf.Pixbuf.prototype.new_subpixbuf = __sub; __side >= 320")" true
for id in '"idtype":"o","trackid":"/ok"=a:SetPosition' '"idtype":"s","trackid":"spotify:track:x"=a:Seek' '"idtype":"s","trackid":""=a:Seek'; do
    tell a "{${id%=*}}"; sleep 1; : > "$LOG"; click _track; sleep 0.5
    expect "click to seek, ${id%=*}" "$(heard)" "${id##*=}"
done
tell a '{"idtype":"o","trackid":"/live","title":"Live","length":9223372036854775807}'; sleep 1
expect "endless stream: no progress bar" "$(ev "$MU._progressBox.visible + ':' + $MU._track.reactive")" false:false
quit_all; collapse

echo "== skip buttons that are off for a moment keep no hover"
start a '{"title":"S1","art":"red"}'
# the welcome dialog holds a grab that keeps hover from every other actor
ev "Main.layoutManager.modalDialogGroup.get_children().forEach(d => d.close?.()); true" >/dev/null; sleep 0.5
ev "globalThis.__ptr = imports.gi.Clutter.get_default_backend().get_default_seat().create_virtual_device(imports.gi.Clutter.InputDeviceType.POINTER_DEVICE); globalThis.__mv = (x, y) => __ptr.notify_absolute_motion(global.get_current_time() * 1000, x, y); __mv(960, 1000); true" >/dev/null; sleep 1
expand
AT() { ev "const [x, y] = $MU.$1.get_transformed_position(); __mv(x + 17, y + 17); true" >/dev/null; sleep 0.5; }
HOV="[$MU._prev, $MU._playButton, $MU._next].map(b => b.hover).join()"
AT _next; expect "pointer on next" "$(ev "$HOV")" false,false,true
ev "__ptr.notify_button(global.get_current_time() * 1000, 1, 1); true" >/dev/null; sleep 0.1
ev "__ptr.notify_button(global.get_current_time() * 1000, 1, 0); true" >/dev/null
tell a '{"canprev":false,"cannext":false}'; sleep 0.6
expect "buttons off: no hover" "$(ev "$HOV")" false,false,false
tell a '{"canprev":true,"cannext":true}'; sleep 0.6
expect "buttons on again: only the one under the pointer" "$(ev "$HOV")" false,false,true
ev "const [x, y] = $MU._title.get_transformed_position(); __mv(x + 20, y + 5); true" >/dev/null; sleep 0.5
expect "pointer away: none" "$(ev "$HOV")" false,false,false
ev "__mv(960, 1000); true" >/dev/null; quit_all; collapse

echo "== the play button and real pauses around a gap"
start a '{"title":"S1","art":"red"}'; expand
SHOWN="($MU._info?.title ?? 'none') + ':' + $MU._info?.status"
stop a; sleep 0.3; click _playButton; sleep 3
expect "play clicked just after the player quit: the card empties all the same" "$(ev "$SHOWN")" none:undefined
start a '{"title":"S1","art":"red"}'
click _prev; sleep 0.8; tell a '{"status":"Paused"}'; sleep 3
expect "previous only restarts the song, then a real pause: shown" "$(ev "$SHOWN")" S1:Paused
quit_all; collapse

echo "== the search page"
VIS="$MU._card.mapped"; TITLE="$MU._card.mapped + ':' + ($MU._info?.title ?? 'empty')"
toggle() { ev "$EXT._toggleSearch(); true" >/dev/null; sleep 1.5; }
start a '{"title":"S1","art":"red"}' 2
toggle; tell a '{"title":"S2","art":"blue","trackid":"/t/2"}'; sleep 1
expect "song change while searching: no card" "$(ev "$VIS")" false
stop a; sleep 3; toggle; expand
expect "player quit while searching: the empty card afterwards" "$(ev "$TITLE")" true:empty
collapse; toggle; start a '{"title":"S3","art":"red"}'
expect "music starts while searching: no card" "$(ev "$VIS")" false
toggle; expand
expect "... and it is there afterwards" "$(ev "$VIS")" true
collapse

echo "== a player that hangs"
kill -STOP "${PID[a]}"
gnome-extensions disable "$UUID"; sleep 1; gnome-extensions enable "$UUID"; sleep 4
expect "the island is there without waiting for it" "$(ev "$C._placeholder === null && !!$MU._card")" true
kill -CONT "${PID[a]}"; sleep 2
expect "the player shows once it answers" "$(card)" S3
start b '{"title":"Old","status":"Paused"}'
gnome-extensions disable "$UUID"; sleep 1; gnome-extensions enable "$UUID"; sleep 2.5
expect "already playing when Damla starts: no preview" "$(ev "$C.activityKey ?? 'none'")" none
# whichever of the two was registered first: b as it is when a was picked before it
ev "const b = [...$MU._players.values()].find(p => p.name.endsWith('.b')); b.quietTitle = 'Old'; true" >/dev/null
tell a '{"status":"Paused"}'; tell b '{"title":"New","art":"blue","trackid":"/n"}'; sleep 0.3; tell b '{"status":"Playing"}'; sleep 1.5
expect "another player's new song after the start: preview" "$(ev "$C.activityKey ?? 'none'")" music
quit_all

finish_shell $SHELL_PID
