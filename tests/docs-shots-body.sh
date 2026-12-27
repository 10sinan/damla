#!/usr/bin/env bash
# README pictures (docs/img): one look for all of them. Run inside the private session of
# tests/headless-smoke.sh, then build the GIF with tools/docs-gif.sh:
#   BODY=tests/docs-shots-body.sh tests/headless-smoke.sh 1 /some/shots
#
# GNOME's Amber wallpaper (dark), liquid glass with the Frosted preset, a fake music player
# and two fake Claude sessions. Every network name NetworkManager knows (saved connections,
# visible Wi-Fi) is replaced in the islands' labels before anything is captured: the
# headless shell uses this machine's NetworkManager, and these pictures are published. The
# same goes for the names of the running programs in the left island.
set -u
ev() {
    gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell \
        --method org.gnome.Shell.Eval "$1" 2>&1 |
        sed -E "s/^\(true, //; s/\)$//; s/\\\\//g; s/^'\"?//; s/\"?'$//"
}
shot() {
    gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell/Screenshot \
        --method org.gnome.Shell.Screenshot.ScreenshotArea "$2" "$3" "$4" "$5" false "$SHOTS/$1.png" >/dev/null
}
dset() { gsettings --schemadir "$HERE/$UUID/schemas" set "$SCHEMA" "$@"; }
[ -n "$SHOTS" ] || { echo "usage: BODY=$0 tests/headless-smoke.sh 1 <shots-dir>" >&2; exit 1; }
EXT='Main.extensionManager.lookup("'"$UUID"'").stateObj'
C="$EXT._islands.find(i => i._id === 'center')"
L="$EXT._islands.find(i => i._id === 'stats')"
R="$EXT._islands.find(i => i._id === 'qs')"
CL="$C._modules.find(m => m.constructor.id === 'claude')"

WALL=/usr/share/backgrounds/gnome/amber-d.jxl
[ -f "$WALL" ] || { echo "wallpaper missing: $WALL" >&2; exit 1; }
gsettings set org.gnome.desktop.background picture-uri "file://$WALL"
gsettings set org.gnome.desktop.background picture-uri-dark "file://$WALL"
gsettings set org.gnome.desktop.interface color-scheme prefer-dark
gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell enabled-extensions "['$HELPER', '$UUID']"
gnome-shell --headless --wayland --wayland-display=di-wl-test --no-x11 --virtual-monitor 1920x1080 > "$SANDBOX/shell.log" 2>&1 &
SHELL_PID=$!
for i in $(seq 1 60); do
    gnome-extensions info "$UUID" 2>/dev/null | grep -q "State: ACTIVE\|State: ERROR" && break
    sleep 0.5
done
ev "Main.overview.hide()" >/dev/null; sleep 3

# liquid glass, Frosted preset (prefs.js GLASS_PRESETS)
dset liquid-glass true; dset liquid-glass-blur true; dset liquid-glass-blur-radius 12
dset liquid-glass-refraction 45; dset liquid-glass-rim 22; dset liquid-glass-tint 30
dset liquid-glass-highlight 45; dset liquid-glass-dispersion 25
sleep 1.5
# the distro's welcome dialog, notifications from the test helper
ev "Main.layoutManager.modalDialogGroup.get_children().forEach(c => c.hide()); Main.messageTray.getSources().forEach(s => s.destroy()); true" >/dev/null

# ensure_ascii=False: gdbus rejects the \ud83d\ude00 escapes json writes for an emoji in a name
NAMES_JSON="$( { nmcli -t -f NAME connection show 2>/dev/null; nmcli -t -f SSID dev wifi 2>/dev/null; } |
    python3 -c 'import json,sys; print(json.dumps(sorted({l.strip() for l in sys.stdin if len(l.strip()) >= 3}, key=len, reverse=True), ensure_ascii=False))')"
mask() {   # replace network names in every label, also when a label is set again later
    ev "const St = imports.gi.St; globalThis.__diNames = $NAMES_JSON; globalThis.__diMask = a => { let t = a.text ?? ''; for (const n of __diNames) if (t.includes(n)) t = t.split(n).join('Ev ağı'); if (t !== a.text) a.text = t; }; const w = a => { if (a instanceof St.Label) { __diMask(a); if (!a.__diMasked) { a.__diMasked = true; a.connect('notify::text', l => __diMask(l)); } } a.get_children?.().forEach(w); }; $EXT._islands.forEach(i => w(i.actor)); true" >/dev/null
}
leaks() {   # labels that still show a network name
    ev "const St = imports.gi.St; const names = $NAMES_JSON; let k = 0; const w = a => { if (a instanceof St.Label && a.text && names.some(n => a.text.includes(n))) k++; a.get_children?.().forEach(w); }; $EXT._islands.forEach(i => w(i.actor)); k"
}
# the top-programs lists: this machine's numbers under made-up names (on the prototype, so
# a rebuilt island keeps them)
PR="$L._modules.find(m => m.constructor.id === 'procs')"
ev "const P = Object.getPrototypeOf($PR); const fill = P._fill; P._fill = function (col, items, f) { const names = col === this._cpu ? ['gnome-shell', 'firefox', 'code'] : ['firefox', 'code', 'gnome-shell']; return fill.call(this, col, items.slice(0, 3).map((it, i) => ({...it, name: names[i]})), f); }; true" >/dev/null
programs_masked() { ev "[...$PR._cpu.rows, ...$PR._mem.rows].every(r => ['', 'gnome-shell', 'firefox', 'code'].includes(r.name.text ?? ''))"; }
check() {
    [ "$(programs_masked)" = true ] || { echo "program name visible before '$1': stopping" >&2; kill $SHELL_PID; exit 1; }
    local k; k="$(leaks)"
    [ "$k" = 0 ] || { echo "network name visible before '$1' ($k labels): stopping" >&2; kill $SHELL_PID; exit 1; }
}
open() { mask; ev "$1.actor.hover = true; true" >/dev/null; sleep 3; mask; sleep 0.3; }
close() { ev "$1.actor.hover = false; true" >/dev/null; sleep 2; }

# Claude: two made-up sessions. The real sessions of this machine (read from ~/.claude) must
# not show up: the list only accepts these two keys. Again after every rebuild (theme change).
fake_agents() {
    ev "$CL._agents = new (class extends Map { set(k, v) { return k === 'a' || k === 'b' ? super.set(k, v) : this; } })(); const n = Date.now(); \
    $CL._agents.set('a', {session: 'a', cwd: '/h/damla', t: n - 3000, subT: 0, tool: {id: 't1', name: 'Bash', target: 'npm test'}, text: '', prompt: '', pending: 't1'}); \
    $CL._agents.set('b', {session: 'b', cwd: '/h/notes', t: n - 7 * 60000, subT: 0, tool: {id: 't2', name: 'Edit', target: 'lib/x.js'}, text: '', prompt: '', pending: null}); \
    $CL._renderAgents(); true" >/dev/null
}
fake_agents
open "$C"
ev "$CL._showAgents(); true" >/dev/null; sleep 2
check claude; shot claude 460 0 1000 540
close "$C"

# a theme on the glass
dset theme midnight; sleep 1.5; fake_agents
open "$C"; check theme; shot theme-midnight 460 0 1000 480
close "$C"; gsettings --schemadir "$HERE/$UUID/schemas" reset "$SCHEMA" theme; sleep 1.5
fake_agents

# music: the card takes the cover's colours
mkdir -p "$SANDBOX/art"
FAKE_PRETTY=1 python3 "$HERE/tests/fake-player.py" "$SANDBOX/art" &   # drawn covers, not the flat test colours
FAKE_PID=$!
sleep 4
open "$C"; check music; shot music-card 300 0 1320 330

# all three islands open at once
open "$L"; open "$R"; check islands; shot islands 0 0 1920 600
close "$L"; close "$C"; close "$R"

# GIF frames: the islands open in turn. Springs and eases run 5x slower so that the
# screenshots (a few per second) catch every step; tools/docs-gif.sh plays them back at
# normal speed.
ev "$C.actor.hover = true; true" >/dev/null; sleep 2; close "$C"
ev "const P = Object.getPrototypeOf($C._springs); if (!P.__slow) { const o = P.step; P.step = function (dt) { return o.call(this, dt / 5); }; P.__slow = true; } imports.gi.St.Settings.get().slow_down_factor = 5; true" >/dev/null
mkdir -p "$SHOTS/gif"
n=0
X=0
grab() {   # $1 seconds of frames, 1200 x 560 from $X
    local end=$(( $(date +%s%N) + $1 * 1000000000 ))
    while [ "$(date +%s%N)" -lt "$end" ]; do
        n=$((n+1))
        gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell/Screenshot \
            --method org.gnome.Shell.Screenshot.ScreenshotArea "$X" 0 1200 560 false "$SHOTS/gif/$(printf f%04d $n).png" >/dev/null
    done
}
mask
X=0;   grab 1; ev "$L.actor.hover = true; true" >/dev/null; grab 5; ev "$L.actor.hover = false; true" >/dev/null; grab 3
X=360; ev "$C.actor.hover = true; true" >/dev/null; grab 5; ev "$C.actor.hover = false; true" >/dev/null; grab 3
X=720; mask; ev "$R.actor.hover = true; true" >/dev/null; mask; grab 5; ev "$R.actor.hover = false; true" >/dev/null; grab 3
echo "gif frames=$n network names left=$(leaks) program names masked=$(programs_masked)"
kill $FAKE_PID 2>/dev/null
kill $SHELL_PID 2>/dev/null
