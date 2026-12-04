#!/usr/bin/env bash
# Blur my Shell compatibility: its dynamic panel blur must look the same while an island
# is open (the liquid glass backdrop must not paint BMS's framebuffer-reading effects).
#   EXTRA_EXT=blur-my-shell@aunetx BODY=tests/bms-body.sh tests/headless-smoke.sh 1 /some/shots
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
bset() { gsettings --schemadir "$EXTRA_DIR/schemas" set "org.gnome.shell.extensions.blur-my-shell.$1" "$2" "$3"; }
C='Main.extensionManager.lookup("'"$UUID"'").stateObj._islands.find(i => i._id === "center")'
[ -n "$SHOTS" ] || { echo "needs a screenshot dir"; exit 1; }

bset panel blur true; bset panel static-blur false; bset panel pipeline "'pipeline_liquid_glass'"
# a bright, flat wallpaper: a broken panel blur shows up as dark or foreign pixels
# a bright, striped wallpaper: a panel blur painted from the wrong place shows up as shifted stripes
python3 - "$SANDBOX/wall.png" <<'PY'
import sys, zlib, struct
w, h = 1920, 1080
cols = [(230, 120, 40), (40, 160, 230), (240, 230, 60), (200, 50, 160)]
rows = []
for y in range(h):
    r = bytearray([0])
    for x in range(w):
        r += bytes(cols[((x + y // 3) // 60) % 4])
    rows.append(bytes(r))
def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(b''.join(rows), 6)) + chunk(b'IEND', b'')
open(sys.argv[1], 'wb').write(png)
PY
gsettings set org.gnome.desktop.background picture-uri "file://$SANDBOX/wall.png"
gsettings set org.gnome.desktop.background picture-uri-dark "file://$SANDBOX/wall.png"
gsettings set org.gnome.desktop.background picture-options 'stretched'
gsettings set org.gnome.desktop.interface color-scheme 'prefer-dark'
gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell enabled-extensions "['$HELPER', '$UUID', '$EXTRA_EXT']"
gnome-shell --headless --wayland --wayland-display=di-wl-test --no-x11 --virtual-monitor 1920x1080 > "$SANDBOX/shell.log" 2>&1 &
SP=$!
for i in $(seq 1 60); do gnome-extensions info "$UUID" 2>/dev/null | grep -q "State: ACTIVE\|State: ERROR" && break; sleep 0.5; done
ev "Main.overview.hide()" >/dev/null
ev "Main.layoutManager.modalDialogGroup.get_children().forEach(c => c.close?.()); true" >/dev/null
sleep 4
echo "== blur my shell: $(gnome-extensions info "$EXTRA_EXT" | grep State) panel bg=$(ev "!!Main.layoutManager.panelBox.get_children().find(c => c !== Main.panel)")"
dset liquid-glass true; dset liquid-glass-blur false; sleep 2
# the panel strip left of the stats island .. right of the qs island, outside the open centre island
shot bms-before 0 0 1920 32
ev "$C.actor.hover = true; true" >/dev/null; sleep 2
echo "   open: mode=$(ev "$C.mode") glass=$(ev "$C._glass.active")"
shot bms-open 0 0 1920 32
ev "$C.actor.hover = false; true" >/dev/null; sleep 2.5
shot bms-after 0 0 1920 32
echo "   island box=$(ev "JSON.stringify([$C.actor.x, $C.actor.width])")"
kill $SP
