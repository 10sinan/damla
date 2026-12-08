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
FX="[$C._bg, $C._rim, $C._glass?.actor, $C.actor, $C._root, $C._content, $C._compactBox, $C._expandedBox, $C._activityBox].filter(a => a).flatMap(a => a.get_effects?.() ?? []).length"

echo "== defaults: glass is OFF"
echo "   liquidGlass=$(ev "$C._cfg.liquidGlass") blur=$(ev "$C._cfg.liquidGlassBlur") rim=$(ev "!!$C._rim") effects=$(ev "$FX")"
shot glass-off-compact 560 0 800 60

echo "== liquid-glass on (style only)"
dset liquid-glass true; rebuilt
echo "   rim=$(ev "!!$C._rim") bgStyle=$(ev "$C._bg.get_style()")"
echo "   rimStyle=$(ev "$C._rim.get_style()")"
echo "   rim box=$(ev "JSON.stringify([$C._rim.x,$C._rim.y,$C._rim.width,$C._rim.height])") bg box=$(ev "JSON.stringify([$C._bg.x,$C._bg.y,$C._bg.width,$C._bg.height])")"
shot glass-on-compact 560 0 800 60
ev "$C.actor.hover = true; true" >/dev/null; sleep 1.5
echo "   hover: mode=$(ev "$C.mode") rim=$(ev "JSON.stringify([$C._rim.x,$C._rim.y,$C._rim.width,$C._rim.height])") bg=$(ev "JSON.stringify([$C._bg.x,$C._bg.y,$C._bg.width,$C._bg.height])")"
shot glass-on-expanded 460 0 1000 420
ev "$C.actor.hover = false; true" >/dev/null; sleep 1

echo "== refracted glass only while open (and closing)"
dset liquid-glass true; dset liquid-glass-blur true; rebuilt
GL="$C._glass"
echo "   compact: glass active=$(ev "$GL.active") (expect false)"
ev "$C.actor.hover = true; true" >/dev/null; sleep 1.5
echo "   expanded: mode=$(ev "$C.mode") active=$(ev "$GL.active") effect=$(ev "$GL.actor.get_effect('di-liquid-glass')?.constructor?.name") opacity glass/css=$(ev "$GL.actor.opacity")/$(ev "$C._bg.opacity") (expect 255/0 at rest)"
echo "   glass box=$(ev "JSON.stringify([$GL.actor.x,$GL.actor.y,$GL.actor.width,$GL.actor.height])") bg box=$(ev "JSON.stringify([$C._bg.x,$C._bg.y,$C._bg.width,$C._bg.height])")"
shot glass-refract-frosted 460 0 1000 420
dset liquid-glass-blur false; rebuilt
ev "$C.actor.hover = true; true" >/dev/null; sleep 1.5
echo "   clear: mode=$(ev "$C.mode") active=$(ev "$C._glass.active")"
shot glass-refract-clear 460 0 1000 420
ev "$C.actor.hover = false; true" >/dev/null
for i in $(seq 1 60); do [ "$(ev "$C._phase")" = closing ] && break; sleep 0.05; done
echo "   closing: phase=$(ev "$C._phase") active=$(ev "$C._glass.active") (expect closing / true)"
for i in $(seq 1 40); do [ "$(ev "$C._phase")" = closed ] && break; sleep 0.03; done
echo "   closed: opacity glass/css=$(ev "$C._glass.actor.opacity")/$(ev "$C._bg.opacity") (expect 0/255)"
sleep 1.5
echo "   collapsed again: mode=$(ev "$C.mode") active=$(ev "$C._glass.active") (expect false)"

echo "== the pill never jumps sideways while opening (hit box re-measured mid-morph)"
# first open after a rebuild: the content is measured while the morph runs
dset liquid-glass false; rebuilt; dset liquid-glass true; rebuilt
ev "globalThis.__xs = []; globalThis.__fid = global.stage.connect('after-paint', () => __xs.push($C._bg.get_transformed_position()[0])); true" >/dev/null
ev "$C.actor.hover = true; true" >/dev/null; sleep 1.5
ev "global.stage.disconnect(__fid); true" >/dev/null
echo "   frames=$(ev "__xs.length") worst move back to the right=$(ev "Math.round(Math.max(0, ...__xs.slice(1).map((x, i) => x - __xs[i])))") px (expect < 20; the spring settles by a few px)"
ev "$C.actor.hover = false; true" >/dev/null; sleep 2

echo "== thin activity (volume OSD) stays CSS: no sliver of glass popping in at rest"
VOL="imports.gi.Gio.ThemedIcon.new('audio-volume-medium-symbolic')"
ev "Main.osdWindowManager.showAll($VOL, null, 0.5, 1); true" >/dev/null; sleep 1.2
echo "   osd: activity=$(ev "$C.activityKey") morphing=$(ev "!!$C._springTl") pill h=$(ev "$C._bg.height") opacity glass/css=$(ev "$C._glass.actor.opacity")/$(ev "$C._bg.opacity") (expect osd / false / ~32 / <20 / >235)"
ev "$C.endActivity(); true" >/dev/null; sleep 1.5

echo "== live look settings: no rebuild, uniforms follow"
dset liquid-glass true; dset liquid-glass-blur false; rebuilt
ev "globalThis.__diGlass = $C._glass; true" >/dev/null
ev "$C.actor.hover = true; true" >/dev/null; sleep 1.5
V="$C._glass._fx._vals"
echo "   defaults: refraction=$(ev "$V.refraction[0].toFixed(1)") bevel=$(ev "$V.bevel[0]") dispersion=$(ev "$V.dispersion[0]") margin=$(ev "$V.margin[0]") tintA=$(ev "$V.tint_b[3]")"
dset liquid-glass-refraction 100; dset liquid-glass-rim 40; dset liquid-glass-dispersion 0; dset liquid-glass-tint 70; dset liquid-glass-highlight 100; sleep 0.6
echo "   changed: refraction=$(ev "$V.refraction[0].toFixed(1)") bevel=$(ev "$V.bevel[0]") dispersion=$(ev "$V.dispersion[0]") margin=$(ev "$V.margin[0]") tintA=$(ev "$V.tint_b[3]") light=$(ev "$V.light[0].toFixed(2)") (expect 64.0 / 40 / 0 / 72 / 0.7 / 2.60 hovered)"
echo "   same glass object=$(ev "$C._glass === globalThis.__diGlass") still open=$(ev "$C.mode") (expect true / expanded)"
shot glass-live-strong 400 0 1120 480
dset liquid-glass-blur true; dset liquid-glass-blur-radius 20; sleep 0.6
echo "   frost on: effect=$(ev "$C._glass._scene.get_effect('di-glass-frost')?.radius") same=$(ev "$C._glass === globalThis.__diGlass") (expect 20 / true)"
shot glass-live-frost 400 0 1120 480
dset liquid-glass-blur false; sleep 0.6
echo "   frost off: effect=$(ev "!!$C._glass._scene.get_effect('di-glass-frost')") (expect false)"
for k in refraction rim dispersion tint highlight blur-radius; do gsettings --schemadir "$HERE/$UUID/schemas" reset "$SCHEMA" liquid-glass-$k; done
ev "$C.actor.hover = false; true" >/dev/null; sleep 1.5

echo "== preview (preferences window) holds the centre island open"
dset liquid-glass-preview true; sleep 1.5
echo "   preview on, no hover: mode=$(ev "$C.mode") glass=$(ev "$C._glass.active") (expect expanded / true)"
sleep 2
echo "   still open after 2 s: mode=$(ev "$C.mode")"
dset liquid-glass-preview false; sleep 2
echo "   preview off: mode=$(ev "$C.mode") (expect compact)"
dset liquid-glass-preview true; sleep 0.3; dset liquid-glass false; sleep 2.5
echo "   rebuilt while previewing: mode=$(ev "$C.mode") (expect expanded)"
dset liquid-glass-preview false; sleep 2

echo "== overview: the glass copies the overview (the windows are hidden there)"
dset liquid-glass true; dset liquid-glass-blur true; rebuilt
ev "Main.overview.show(); true" >/dev/null; sleep 1.5
ev "$C.actor.hover = true; true" >/dev/null; sleep 1.5
echo "   in overview: mode=$(ev "$C.mode") glass active=$(ev "$C._glass.active") opacity=$(ev "$C._glass.actor.opacity") overview clone=$(ev "$C._glass._overview.visible") windows clone=$(ev "$C._glass._windows.visible") clone size=$(ev "$C._glass._overview.width")x$(ev "$C._glass._overview.height") (expect expanded / true / 255 / true / false / 1920x1080)"
shot glass-overview 460 0 1000 520
ev "$C.actor.hover = false; true" >/dev/null; sleep 1.5
ev "Main.overview.hide(); true" >/dev/null; sleep 1.5
ev "$C.actor.hover = true; true" >/dev/null; sleep 1.5
echo "   back on the desktop: active=$(ev "$C._glass.active") overview clone=$(ev "$C._glass._overview.visible") windows clone=$(ev "$C._glass._windows.visible") (expect true / false / true)"
ev "$C.actor.hover = false; true" >/dev/null; sleep 1.5
dset liquid-glass-blur false; rebuilt

echo "== effects leak check: off -> on(+blur, opened) -> off, $CYCLES cycles"
dset liquid-glass-blur false; dset liquid-glass false; rebuilt
before="$(ev "$FX")"
for i in $(seq 1 "$CYCLES"); do
    dset liquid-glass true; dset liquid-glass-blur true; rebuilt
    ev "$C.actor.hover = true; true" >/dev/null; sleep 0.8
    ev "$C.actor.hover = false; true" >/dev/null; sleep 0.6
    dset liquid-glass-blur false; dset liquid-glass false; rebuilt
done
echo "   effects before=$before after=$(ev "$FX") rim=$(ev "!!$C._rim") shadow=$(ev "!!$C._shadow") glass=$(ev "!!$C._glass") islands=$(ev "$ISL.length") uiGroup=$(ev "Main.layoutManager.uiGroup.get_n_children()") (expect same / same / false / false / false / 3 / same)"
echo "   shell alive: $(kill -0 $SHELL_PID && echo yes)"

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
kill $SHELL_PID 2>/dev/null
