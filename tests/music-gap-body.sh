#!/usr/bin/env bash
# The music card and the pill's cover stay while a player changes tracks, even when it
# has no title, or no bus name, for a moment in between. When it really quits the card stays,
# empty, and the pill's cover goes.
# Run inside the private session of tests/headless-smoke.sh (under a minute):
#   BODY=tests/music-gap-body.sh tests/headless-smoke.sh 1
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

gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell enabled-extensions "['$HELPER', '$UUID']"
gnome-shell --headless --wayland --wayland-display=di-wl-test --no-x11 --virtual-monitor 1920x1080 > "$SANDBOX/shell.log" 2>&1 &
SHELL_PID=$!
for i in $(seq 1 60); do
    gnome-extensions info "$UUID" 2>/dev/null | grep -q "State: ACTIVE\|State: ERROR" && break
    sleep 0.5
done
ev "Main.overview.hide()" >/dev/null
sleep 4

mkdir -p "$SANDBOX/art"
SEEN="[$MU._card.visible, $MU._compact.visible].join(':')"
for gap in empty:700 drop:700; do
    echo "== track change with a gap ($gap)"
    FAKE_GAP=$gap python3 "$HERE/tests/fake-player.py" "$SANDBOX/art" & FAKE=$!
    sleep 2
    ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1
    expect "$gap: first track" "$(ev "$MU._title.text")" Yak
    # every hide / show counts: looking only after the change would miss the flicker
    ev "globalThis.__flips = 0; globalThis.__ids = [$MU._card, $MU._compact].map(a => [a, a.connect('notify::visible', () => globalThis.__flips++)]); true" >/dev/null
    ev "$MU._call('Next'); true" >/dev/null; sleep 0.3
    expect "$gap: in the gap the player has no track" "$(ev "$MU._pick() === null")" true
    ev "$MU._call('PlayPause'); $MU._fetchPosition(); true" >/dev/null   # buttons in the gap: no errors
    sleep 1.7
    expect "$gap: new track" "$(ev "$MU._title.text")" "Mavi Gece"
    expect "$gap: card and pill never went away" "$(ev "__flips")" 0
    ev "__ids.forEach(([a, id]) => a.disconnect(id)); true" >/dev/null
    sleep 2.5
    expect "$gap: still there later" "$(ev "$SEEN")" true:true
    kill $FAKE; wait $FAKE 2>/dev/null; sleep 3.5
    expect "$gap: player quit, empty card" "$(ev "$SEEN + ':' + $MU._info")" true:false:null
    ev "$C._hold(false); $C._setMode('compact'); true" >/dev/null; sleep 0.8
done

echo "== a long gap after a skip (paused, the old song once more, then nothing; 4.5 s)"
FAKE_GAP=leave:4500 python3 "$HERE/tests/fake-player.py" "$SANDBOX/art" & FAKE=$!
sleep 2
ev "$C.endActivity('music'); true" >/dev/null; sleep 1   # its end would close the card
ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1.5
# every painted frame: card height, its place on the stage, cover there, title
ev "globalThis.__f = new Set(); globalThis.__pid = global.stage.connect('after-paint', () => __f.add([$MU._card.visible, Math.round($MU._card.height), Math.round($MU._card.get_transformed_position()[0]), !!$MU._posterCover._bottom.gicon, $MU._next.reactive].join())); true" >/dev/null
ev "$MU._next.emit('clicked', 1); true" >/dev/null; sleep 4
expect "long gap: the old song stays" "$(ev "$MU._title.text + ':' + $MU._info.status")" Yak:Playing
sleep 3
expect "long gap: the new song" "$(ev "$MU._title.text")" "Mavi Gece"
expect "long gap: card, cover and buttons never changed" "$(ev "global.stage.disconnect(__pid); __f.size + ' ' + [...__f][0].replace(/,[0-9]+,[0-9]+,/, ',')")" "1 true,true,true"
expect "card as high as the cover" "$(ev "$MU._card.height === $MU._poster.height")" true
echo "== the music's part of the pill comes back while the island is open"
ev "globalThis.__x = new Set(); globalThis.__pid = global.stage.connect('after-paint', () => __x.add(Math.round($C._expandedBox.get_transformed_position()[0]))); true" >/dev/null
kill $FAKE; wait $FAKE 2>/dev/null; sleep 9
FAKE_GAP= python3 "$HERE/tests/fake-player.py" "$SANDBOX/art" & FAKE=$!
sleep 3
expect "the content does not jump sideways" "$(ev "global.stage.disconnect(__pid); __x.size")" 1
kill $FAKE; wait $FAKE 2>/dev/null; sleep 3
ev "$C._hold(false); $C._setMode('compact'); true" >/dev/null; sleep 1

echo "== track change as Chrome sends it (old cover, new cover, the same cover again)"
FAKE_GAP=chrome python3 "$HERE/tests/fake-player.py" "$SANDBOX/art" & FAKE=$!
sleep 2.5
ev "$C._hold(true); $C._setMode('expanded'); true" >/dev/null; sleep 1.5
# a fade that ends or is cut short goes back to opacity 0: each one counts
ev "globalThis.__fades = {}; [['poster', $MU._posterCover._top], ['backdrop', $MU._backNew]].forEach(([n, a]) => { let was = a.opacity; __fades[n] = 0; a.connect('notify::opacity', () => { if (was > 0 && a.opacity === 0) __fades[n]++; was = a.opacity; }); }); true" >/dev/null
ev "$MU._call('Next'); true" >/dev/null; sleep 3
expect "chrome: new track and its colours" "$(ev "$MU._title.text + ':' + $MU._album.text + ':' + (c => parseInt(c.slice(5, 7), 16) > parseInt(c.slice(1, 3), 16))($MU._art.accent)")" "Mavi Gece:Okyanus:true"
expect "chrome: poster and backdrop fade once" "$(ev "__fades.poster + ':' + __fades.backdrop")" 1:1
COVERS="[$MU._posterCover, $MU._compactCover].map(c => [c._bottom.opacity, c._bottom.scale_x, c._top.opacity].join('/')).join(' ')"
expect "chrome: covers whole afterwards (card, pill)" "$(ev "$COVERS")" "255/1/0 255/1/0"
ev "$C._hold(false); $C._setMode('compact'); true" >/dev/null; sleep 1
ev "$MU._call('Next'); true" >/dev/null; sleep 6
expect "chrome: covers whole after the popup" "$(ev "$C.mode + ' ' + $COVERS")" "compact 255/1/0 255/1/0"
kill $FAKE; wait $FAKE 2>/dev/null

finish_shell $SHELL_PID
