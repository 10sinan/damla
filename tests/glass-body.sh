#!/usr/bin/env bash
# Liquid glass checks. Run inside the private session of tests/headless-smoke.sh:
#   BODY=tests/glass-body.sh tests/headless-smoke.sh 10 /some/shots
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
EXT='Main.extensionManager.lookup("'"$UUID"'").stateObj'
ISL="$EXT._islands"
C="$ISL.find(i => i._id === 'center')"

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

rebuilt() { sleep 1.2; }   # settings changes rebuild the islands after a 150 ms debounce
# every effect attached to one of the island's actors
FX="[$C._bg, ...$C._shoulders, $C._light, $C._glass?.actor, $C.actor, $C._root, $C._content, $C._compactBox, $C._expandedBox, $C._activityBox].filter(a => a).flatMap(a => a.get_effects?.() ?? []).length"

OPACITY="[$C._glass.actor.opacity, $C._bg.opacity, ...$C._shoulders.map(a => a.opacity), $C._light.opacity].join()"

echo "== defaults: glass is OFF"
expect "off: no glass, no effects" "$(ev "[$C._cfg.liquidGlass, !!$C._glass, $FX].join()")" false,false,0
shot glass-off-compact 560 0 800 60
STYLE0="$(ev "$C._bg.get_style()")"

echo "== liquid-glass on"
dset liquid-glass true; rebuilt
expect "closed: the same pill as without it" "$(ev "$C._bg.get_style()")" "$STYLE0"
shot glass-on-compact 560 0 800 60

echo "== refracted glass only while open (and closing)"
dset liquid-glass true; dset liquid-glass-blur true; rebuilt
GL="$C._glass"
expect "compact: no glass" "$(ev "$GL.active")" false
ev "$C.actor.hover = true; true" >/dev/null; sleep 1.5
expect "open: the shader alone" "$(ev "[$C.mode, $GL.active, $OPACITY].join()")" expanded,true,255,0,0,0,0
expect "open: around the pill, at the screen edge, with shoulders" "$(ev "const M = $GL._p.margin, a = $GL.actor, b = $C._bg; [a.x + M === b.x, a.y + M === b.y, a.width - 2 * M === b.width, $GL._fx._vals.shoulder[0], $GL._fx._loc.shoulder >= 0, $GL._fx._vals.radius.slice(0, 2)].join()")" true,true,true,9,true,0,0
shot glass-refract-frosted 460 0 1000 420
dset liquid-glass-blur false; rebuilt
ev "$C.actor.hover = true; true" >/dev/null; sleep 1.5
expect "clear: open" "$(ev "$C.mode + $C._glass.active")" expandedtrue
shot glass-refract-clear 460 0 1000 420
ev "$C.actor.hover = false; true" >/dev/null
for i in $(seq 1 60); do [ "$(ev "$C._phase")" = closing ] && break; sleep 0.05; done
expect "closing: still glass" "$(ev "$C._phase + $C._glass.active")" closingtrue
for i in $(seq 1 40); do [ "$(ev "$C._phase")" = closed ] && break; sleep 0.03; done
expect "closed: the CSS body alone" "$(ev "$OPACITY")" 0,255,255,255,255
sleep 1.5
expect "collapsed again" "$(ev "$C.mode + $C._glass.active")" compactfalse

echo "== the pill never jumps sideways while opening (hit box re-measured mid-morph)"
# first open after a rebuild: the content is measured while the morph runs
dset liquid-glass false; rebuilt; dset liquid-glass true; rebuilt
ev "globalThis.__xs = []; globalThis.__fid = global.stage.connect('after-paint', () => __xs.push($C._bg.get_transformed_position()[0])); true" >/dev/null
ev "$C.actor.hover = true; true" >/dev/null; sleep 1.5
ev "global.stage.disconnect(__fid); true" >/dev/null
expect "$(ev "__xs.length") frames: the spring settles by a few px only" "$(ev "Math.max(0, ...__xs.slice(1).map((x, i) => x - __xs[i])) < 20")" true
ev "$C.actor.hover = false; true" >/dev/null; sleep 2

echo "== thin activity (volume OSD) stays CSS: no sliver of glass popping in at rest"
VOL="imports.gi.Gio.ThemedIcon.new('audio-volume-medium-symbolic')"
ev "Main.osdWindowManager.showAll($VOL, null, 0.5, 1); true" >/dev/null; sleep 1.2
expect "osd: hangs as high as the closed pill, CSS" "$(ev "[$C.activityKey, !!$C._springTl, $C._bg.height - $C._rects.compact.h <= 4, $C._hb.y + $C._bg.y, $C._glass.actor.opacity < 20, $C._bg.opacity > 235].join()")" osd,false,true,0,true,true
shot glass-osd 560 0 800 60
ev "$C.endActivity(); true" >/dev/null; sleep 1.5

echo "== live look settings: no rebuild, uniforms follow"
dset liquid-glass true; dset liquid-glass-blur false; rebuilt
ev "globalThis.__diGlass = $C._glass; true" >/dev/null
ev "$C.actor.hover = true; true" >/dev/null; sleep 1.5
V="$C._glass._fx._vals"
echo "   defaults: refraction=$(ev "$V.refraction[0].toFixed(1)") bevel=$(ev "$V.bevel[0]") dispersion=$(ev "$V.dispersion[0]") margin=$(ev "$V.margin[0]") tintA=$(ev "$V.tint_b[3]")"
dset liquid-glass-refraction 100; dset liquid-glass-rim 40; dset liquid-glass-dispersion 0; dset liquid-glass-tint 70; dset liquid-glass-highlight 100; sleep 0.6
expect "changed: refraction, bevel, dispersion, margin, tint, light (hovered)" "$(ev "[$V.refraction[0].toFixed(1), $V.bevel[0], $V.dispersion[0], $V.margin[0], $V.tint_b[3], $V.light[0].toFixed(2)].join()")" 64.0,40,0,72,0.7,2.60
expect "same glass object, still open" "$(ev "($C._glass === globalThis.__diGlass) + $C.mode")" trueexpanded
shot glass-live-strong 400 0 1120 480
dset liquid-glass-blur true; dset liquid-glass-blur-radius 20; sleep 0.6
expect "frost on" "$(ev "[$C._glass._scene.get_effect('di-glass-frost')?.radius, $C._glass === globalThis.__diGlass].join()")" 20,true
shot glass-live-frost 400 0 1120 480
dset liquid-glass-blur false; sleep 0.6
expect "frost off" "$(ev "!!$C._glass._scene.get_effect('di-glass-frost')")" false
for k in refraction rim dispersion tint highlight blur-radius; do gsettings --schemadir "$HERE/$UUID/schemas" reset "$SCHEMA" liquid-glass-$k; done
ev "$C.actor.hover = false; true" >/dev/null; sleep 1.5

echo "== preview (preferences window) holds the centre island open"
dset liquid-glass-preview true; sleep 1.5
expect "preview on, no hover" "$(ev "$C.mode + $C._glass.active")" expandedtrue
sleep 2
expect "still open after 2 s" "$(ev "$C.mode")" expanded
dset liquid-glass-preview false; sleep 2
expect "preview off" "$(ev "$C.mode")" compact
dset liquid-glass-preview true; sleep 0.3; dset liquid-glass false; sleep 2.5
expect "rebuilt while previewing" "$(ev "$C.mode")" expanded
dset liquid-glass-preview false; sleep 2

echo "== overview: the glass copies the overview (the windows are hidden there)"
dset liquid-glass true; dset liquid-glass-blur true; rebuilt
ev "Main.overview.show(); true" >/dev/null; sleep 1.5
ev "$C.actor.hover = true; true" >/dev/null; sleep 1.5
expect "in the overview: glass over a copy of it" "$(ev "[$C.mode, $C._glass.active, $C._glass.actor.opacity, $C._glass._overview.visible, $C._glass._windows.visible, $C._glass._overview.width, $C._glass._overview.height].join()")" expanded,true,255,true,false,1920,1080
shot glass-overview 460 0 1000 520
ev "$C.actor.hover = false; true" >/dev/null; sleep 1.5
ev "Main.overview.hide(); true" >/dev/null; sleep 1.5
ev "$C.actor.hover = true; true" >/dev/null; sleep 1.5
expect "back on the desktop: over the windows" "$(ev "[$C._glass.active, $C._glass._overview.visible, $C._glass._windows.visible].join()")" true,false,true
ev "$C.actor.hover = false; true" >/dev/null; sleep 1.5
dset liquid-glass-blur false; rebuilt

echo "== effects leak check: off -> on(+blur, opened) -> off, $CYCLES cycles"
dset liquid-glass-blur false; dset liquid-glass false; rebuilt
LEFT="[$FX, !!$C._glass, $ISL.length, Main.layoutManager.uiGroup.get_n_children()].join()"
before="$(ev "$LEFT")"
for i in $(seq 1 "$CYCLES"); do
    dset liquid-glass true; dset liquid-glass-blur true; rebuilt
    ev "$C.actor.hover = true; true" >/dev/null; sleep 0.8
    ev "$C.actor.hover = false; true" >/dev/null; sleep 0.6
    dset liquid-glass-blur false; dset liquid-glass false; rebuilt
done
expect "nothing is left: effects, glass, islands, uiGroup" "$(ev "$LEFT")" "$before"

if [ -n "${MEASURE:-}" ]; then
cpu() {   # percent of one core used by the shell over $1 seconds
    local t0 t1; t0=$(awk '{print $14+$15}' /proc/$SHELL_PID/stat); sleep "$1"; t1=$(awk '{print $14+$15}' /proc/$SHELL_PID/stat)
    awk -v a="$t0" -v b="$t1" -v s="$1" -v h="$(getconf CLK_TCK)" 'BEGIN{printf "%.1f", (b-a)*100/(s*h)}'
}
echo "== cost (headless shell, software GL: CPU includes the rendering, so an upper bound; real GPU not measured)"
for cfg in "off off" "on off" "on on"; do
    set -- $cfg
    dset liquid-glass "$([ $1 = on ] && echo true || echo false)"; dset liquid-glass-blur "$([ $2 = on ] && echo true || echo false)"; rebuilt; sleep 3
    idle=$(cpu 10)
    ev "$C.actor.hover = true; true" >/dev/null; sleep 1.5
    open=$(cpu 10)
    ev "$C.actor.hover = false; true" >/dev/null; sleep 1.5
    t0=$(awk '{print $14+$15}' /proc/$SHELL_PID/stat)
    for i in $(seq 1 15); do ev "$C.actor.hover = true; true" >/dev/null; sleep 0.5; ev "$C.actor.hover = false; true" >/dev/null; sleep 0.5; done
    t1=$(awk '{print $14+$15}' /proc/$SHELL_PID/stat)
    echo "   glass=$1 blur=$2: idle compact ${idle}% | idle open ${open}% | 15 hover cycles: $(( (t1 - t0) * 1000 / $(getconf CLK_TCK) )) ms CPU"
done
fi
finish_shell $SHELL_PID
