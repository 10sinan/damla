#!/usr/bin/env bash
# Quick settings pages growing out of their card and shrinking back (modules/qs/tabs.js).
# Run inside the private session of tests/headless-smoke.sh (about a minute):
#   BODY=tests/qs-grow-body.sh tests/headless-smoke.sh 1 [screenshot-dir]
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
}
. "$CHECKS"
EXT='Main.extensionManager.lookup("'"$UUID"'").stateObj'
Q="$EXT._islands.find(i => i._id === 'qs')"
mod() { echo "$Q._modules.find(m => m.constructor.id === '$1')"; }
TB="$(mod qs-tabs)" TG="$(mod toggles)" SL="$(mod sliders)" SY="$(mod system)"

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

echo "== a page opened while the island was never open (nothing is laid out yet)"
ev "$TG._heroMore.wifi.emit('clicked', 1); true" >/dev/null; sleep 0.5
ev "$Q._hold(true); $Q._setMode('expanded'); true" >/dev/null; sleep 1
expect "opened while closed: the box is around the page" "$(ev "(s => [$TB.ctx.pages.current, s.visible, Math.round(s.width - $TB._host.width), Math.round(s.height - $TB._host.height)].join(':'))($TB._surface)")" 'wifi:true:16:16'
ev "$TB.ctx.pages.close(); true" >/dev/null; sleep 0.8
expect "opened while closed: back on general" "$(ev "[$TB.ctx.pages.current, $TB._host.visible, $TB._surface.visible].join(':')")" 'general:false:false'
ev "$Q._hold(false); $Q._collapseAll(false); true" >/dev/null; sleep 0.8

echo "== QS pages grow out of their card and shrink back into it"
ev "$Q._hold(true); $Q._setMode('expanded'); true" >/dev/null; sleep 1
ev "$TB.ctx.pages.register({id: 'clipboard', build: h => h.add_child(new imports.gi.St.Label({text: 'tiny'}))}); true" >/dev/null; sleep 0.3
# every painted frame: [p, x, y, w, h of the box on screen, general opacity, page opacity]
ev "globalThis.__abs = a => { const [x, y] = a.get_transformed_position(); return [x, y, a.width, a.height]; }; $TB._paint = function () { this.constructor.prototype._paint.call(this); const o = this._surface.get_parent().get_transformed_position(), s = this._surface; (globalThis.__g ??= []).push([this._grow.p, o[0] + s.x, o[1] + s.y, s.width, s.height, this._grow.general, this._grow.page]); }; true" >/dev/null
NEAR="((f, c) => f.slice(1, 5).every((v, i) => Math.abs(v - c[i]) <= 2))"
GEN_BEFORE="$(ev "JSON.stringify([$Q._bg.height, $Q._bg.width])")"
grow() {   # label, button, the card it belongs to, page
    ev "globalThis.__card = __abs($3); globalThis.__g = []; $2.emit('clicked', 1); true" >/dev/null; sleep 1
    expect "grow $1: page open" "$(ev "$TB.ctx.pages.current + ':' + $TB._host.opacity + ':' + !$TB._tl")" "$4:255:true"
    expect "grow $1: starts on its card" "$(ev "$NEAR(__g[0], __card)")" 'true'
    expect "grow $1: 5+ sizes on the way" "$(ev "new Set(__g.map(f => Math.round(f[3]) + 'x' + Math.round(f[4]))).size >= 5")" 'true'
    # ±2 px: General is a little wider than a page, so the target moves a bit at the swap
    expect "grow $1: never shrinks on the way (±2)" "$(ev "__g.every((f, i) => !i || (f[3] >= __g[i - 1][3] - 2 && f[4] >= __g[i - 1][4] - 2))")" 'true'
    expect "grow $1: ends around the page" "$(ev "(([x, y, w, h], f) => Math.abs(f[1] - (x - 8)) <= 1 && Math.abs(f[2] - (y - 8)) <= 1 && Math.abs(f[3] - w - 16) <= 1 && Math.abs(f[4] - h - 16) <= 1)(__abs($TB._host), __g.at(-1))")" 'true'
    echo "     frames: $(ev "JSON.stringify(__g.map(f => f.map(v => +v.toFixed(1)).join(' ')))")"
    ev "globalThis.__g = []; $TB._back.emit('clicked', 1); true" >/dev/null; sleep 1
    expect "shrink $1: 5+ sizes on the way" "$(ev "new Set(__g.map(f => Math.round(f[3]) + 'x' + Math.round(f[4]))).size >= 5")" 'true'
    expect "shrink $1: lands on its card" "$(ev "$NEAR(__g.filter(f => f[0] === 0).at(-1), __card)")" 'true'
    expect "shrink $1: general as before" "$(ev "[$TB.ctx.pages.current, $TB._host.visible, $TB._surface.visible, $TB._host.get_n_children(), [...$Q._expandedActors.values()].every(a => a.opacity === 255)].join(':')")" 'general:false:false:1:true'
    expect "shrink $1: island size as before" "$(ev "JSON.stringify([$Q._bg.height, $Q._bg.width])")" "$GEN_BEFORE"
}
grow wifi "$TG._heroMore.wifi" "$TG._toggles.wifi.actor" wifi
grow bluetooth "$TG._heroMore.bt" "$TG._toggles.bt.actor" bluetooth
grow sound "$SL._soundMore" "$SL._soundMore.get_parent().get_parent()" sound
grow power "$SY._powerButton" "$SY._powerButton" system
grow clipboard "$SY._clipButton" "$SY._clipButton" clipboard
if [ "$(ev "!!$SY._bat")" = true ]; then
    grow battery "$SY._batBox.get_parent()" "$SY._batBox.get_parent()" system
else
    echo "   (no battery: battery button not checked)"
fi
# a short page is padded to General's height; when its content grows later (a network list fills in)
# the page, the box behind it and the island grow too, nothing is cut off
ev "$TG._heroMore.bt.emit('clicked', 1); true" >/dev/null; sleep 1
ev "globalThis.__h = $Q._bg.height; $TG._netBox.add_child(new imports.gi.St.Widget({height: 400})); $Q._requestExpandedRelayout(); true" >/dev/null; sleep 1
expect "open page gets longer: the island grows" "$(ev "$Q._bg.height > __h + 200")" 'true'
expect "open page gets longer: the content fits" "$(ev "(b => b.get_transformed_position()[1] + b.height <= $TB._host.get_transformed_position()[1] + $TB._host.height + 1)($TG._netBox.get_last_child())")" 'true'
expect "open page gets longer: the box follows" "$(ev "(s => [Math.round(s.width - $TB._host.width), Math.round(s.height - $TB._host.height)].join(':'))($TB._surface)")" '16:16'
ev "delete globalThis.__h; $TB._back.emit('clicked', 1); true" >/dev/null; sleep 1
expect "open page gets longer: general as before" "$(ev "JSON.stringify([$Q._bg.height, $Q._bg.width])")" "$GEN_BEFORE"
# stills half way, for the eye: the transition is stopped at a fixed step
still() {   # name, ms to step
    ev "$TB._stop(); $TB._grow.step($2); $TB._apply(); true" >/dev/null; sleep 0.4
    shot "$1" 1300 0 620 520
}
ev "$TG._toggles.wifi.actor.add_style_pseudo_class('checked'); true" >/dev/null; sleep 0.4
shot qs-grow-0 1300 0 620 520
ev "$TG._heroMore.wifi.emit('clicked', 1); $TB._stop(); true" >/dev/null
still qs-grow-1 30; still qs-grow-2 40; still qs-grow-3 60; still qs-grow-4 60
ev "$TB._finish(); true" >/dev/null; sleep 0.6
shot qs-grow-5 1300 0 620 520
ev "$TB._back.emit('clicked', 1); $TB._stop(); true" >/dev/null
still qs-shrink-1 40; still qs-shrink-2 60; still qs-shrink-3 60
ev "$TB._finish(); $TG._sync(); true" >/dev/null; sleep 0.6
# ‹ Back in the middle of opening: turns round without a jump, nothing is left behind
ev "globalThis.__g = []; $TG._heroMore.wifi.emit('clicked', 1); imports.gi.GLib.timeout_add(0, 90, () => { globalThis.__turn = __g.length; $TB.ctx.pages.close(); return false; }); true" >/dev/null; sleep 1.2
expect "back while opening: no jump" "$(ev "(t => t > 0 && Math.abs(__g[t][3] - __g[t - 1][3]) <= 1)(__turn)")" 'true'
expect "back while opening: general as before" "$(ev "[$TB.ctx.pages.current, $TB._host.visible, $TB._surface.visible, $TB._host.get_n_children()].join(':')")" 'general:false:false:1'
# open, back, open another one, fast: one page, its own card
ev "$TG._heroMore.wifi.emit('clicked', 1); $TB.ctx.pages.close(); $SL._soundMore.emit('clicked', 1); true" >/dev/null; sleep 1
expect "open / back / open another: one page" "$(ev "[$TB.ctx.pages.current, $TB._host.visible, $TB._host.opacity, $TB._headEnd.get_n_children(), !!$SL._pageVol].join(':')")" 'sound:true:255:0:true'
ev "$TB.ctx.pages.close(); true" >/dev/null; sleep 0.8
# the card goes away while its page is open: a plain fade back
ev "$TG._heroMore.bt.emit('clicked', 1); true" >/dev/null; sleep 0.8
ev "global._realBt = $TG._bt; $TG._bt = new Proxy(global._realBt, {get: (t, k) => k === 'default_adapter' ? null : (typeof t[k] === 'function' ? t[k].bind(t) : t[k])}); globalThis.__g = []; $TG._sync(); true" >/dev/null; sleep 0.8
expect "card gone: back on general" "$(ev "[$TB.ctx.pages.current, $TB._host.visible, $TB._surface.visible].join(':')")" 'general:false:false'
expect "card gone: the box does not travel" "$(ev "new Set(__g.filter(f => f[6] > 0).map(f => Math.round(f[3]))).size <= 1")" 'true'
ev "$TG._bt = global._realBt; delete global._realBt; $TG._sync(); true" >/dev/null; sleep 0.4
# the island closes in the middle: general is whole when it opens again
ev "$TG._heroMore.wifi.emit('clicked', 1); imports.gi.GLib.timeout_add(0, 60, () => { $Q._hold(false); $Q._collapseAll(false); return false; }); true" >/dev/null; sleep 0.9
ev "$Q._hold(true); $Q._setMode('expanded'); true" >/dev/null; sleep 0.9
expect "closed while opening a page: general whole" "$(ev "[$TB.ctx.pages.current, $TB._host.visible, $TB._surface.visible, !$TB._tl, [...$Q._expandedActors.values()].every(a => a.opacity === 255)].join(':')")" 'general:false:false:true:true'
# animations switched off in GNOME: straight to the end
gsettings set org.gnome.desktop.interface enable-animations false; sleep 0.4
expect "no animations: opens at once" "$(ev "$TG._heroMore.wifi.emit('clicked', 1); [!$TB._tl, $TB._host.opacity, $TB._grow.p].join(':')")" 'true:255:1'
ev "$TB.ctx.pages.close(); true" >/dev/null; sleep 0.3
gsettings reset org.gnome.desktop.interface enable-animations; sleep 0.3
# a setting rebuilds the island in the middle: the new one is whole
ev "globalThis.__q = $Q; $TG._heroMore.wifi.emit('clicked', 1); true" >/dev/null
gsettings --schemadir "$HERE/$UUID/schemas" set "$SCHEMA" qs-modules "['toggles', 'system', 'sliders', 'clipboard']"; sleep 1.8
expect "rebuilt while opening a page: a new island" "$(ev "__q !== $Q && __q._destroyed")" 'true'
ev "delete globalThis.__q; $Q._hold(true); $Q._setMode('expanded'); true" >/dev/null; sleep 1
expect "rebuilt while opening a page: general whole" "$(ev "[$TB.ctx.pages.current, $TB._host.visible, $TB._surface.visible, [...$Q._expandedActors.values()].every(a => a.opacity === 255)].join(':')")" 'general:false:false:true'
# the shell stops with a page open: no disposed actor is touched (the runner reads shell.log)
ev "$TG._heroMore.bt.emit('clicked', 1); true" >/dev/null; sleep 0.8
expect "page open at shutdown" "$(ev "$TB.ctx.pages.current")" 'bluetooth'
finish_shell $SHELL_PID
