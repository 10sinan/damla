#!/usr/bin/env bash
# "Keep awake" goes on while the screen is locked (GNOME disables extensions then) and is
# still on after unlocking; switching Damla off ends it.
# Locking is only the session mode here: no lock screen, no password.
# Run inside the private session of tests/headless-smoke.sh (under a minute):
#   BODY=tests/awake-lock-body.sh tests/headless-smoke.sh 1
set -u

ev() {   # evaluate JS inside the shell, print the result without GVariant noise
    gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell \
        --method org.gnome.Shell.Eval "$1" 2>&1 |
        sed -E "s/^\(true, //; s/\)$//; s/\\\\//g; s/^'\"?//; s/\"?'$//"
}
. "$CHECKS"
EXT='Main.extensionManager.lookup("'"$UUID"'").stateObj'
COOKIES="$SANDBOX/cookies"
ext_state() { ev "['', 'ACTIVE', 'INACTIVE'][Main.extensionManager.lookup('$UUID').state] ?? 'other'"; }
lock() { ev "Main.sessionMode.pushMode('unlock-dialog'); true" >/dev/null; sleep 1.5; }
unlock() { ev "Main.sessionMode.popMode('unlock-dialog'); true" >/dev/null; sleep 2; }

python3 "$HERE/tests/fake-session-manager.py" "$COOKIES" & FAKE=$!
gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell enabled-extensions "['$HELPER', '$UUID']"
gnome-shell --headless --wayland --wayland-display=di-wl-test --no-x11 --virtual-monitor 1920x1080 > "$SANDBOX/shell.log" 2>&1 &
SHELL_PID=$!
for i in $(seq 1 60); do
    gnome-extensions info "$UUID" 2>/dev/null | grep -q "State: ACTIVE\|State: ERROR" && break
    sleep 0.5
done
ev "Main.overview.hide()" >/dev/null
# the test helper is switched off by the lock too: keep Eval working
ev "Main.extensionManager.lookup('$HELPER').stateObj.disable = () => {}; true" >/dev/null
sleep 3

echo "== keep awake for 1 h, lock, unlock"
ev "$EXT._caffeine.set(3600); true" >/dev/null; sleep 0.5
expect "on: inhibitor taken" "$(cat "$COOKIES")" 1
lock
expect "locked: GNOME disabled Damla" "$(ext_state)" INACTIVE
expect "locked: inhibitor still there" "$(cat "$COOKIES")" 1
unlock
expect "unlocked: Damla is back" "$(ext_state)" ACTIVE
expect "unlocked: the same inhibitor" "$(cat "$COOKIES")" 1
expect_re "unlocked: time goes on" "$(ev "Math.round($EXT._caffeine?.remaining)")" '35[89][0-9]'

echo "== the time ends while locked"
ev "$EXT._caffeine.set(3); true" >/dev/null; sleep 0.3
lock; sleep 3
expect "inhibitor given back" "$(cat "$COOKIES")" ''
unlock
expect "off after unlocking" "$(ev "$EXT._caffeine.active")" false

echo "== off: locking changes nothing"
lock; unlock
expect "no inhibitor" "$(cat "$COOKIES")" ''

echo "== Damla switched off"
ev "$EXT._caffeine.set(-1); true" >/dev/null; sleep 0.5
expect_re "on again" "$(cat "$COOKIES")" '[0-9]+'
gnome-extensions disable "$UUID"; sleep 1
expect "inhibitor given back" "$(cat "$COOKIES")" ''

kill $FAKE; wait $FAKE 2>/dev/null
finish_shell "$SHELL_PID"
