#!/usr/bin/env bash
# Isolated smoke test: starts a headless GNOME Shell on its own D-Bus session,
# with a throw-away dconf database and an extensions dir that contains ONLY
# this extension (+ a tiny test-only helper that enables unsafe mode so the
# test can call org.gnome.Shell.Eval and take screenshots).
# Your real session, settings and other extensions are untouched.
#
# Usage: tests/headless-smoke.sh [cycles] [screenshot-dir]
# The checks themselves are in tests/smoke-body.sh.
set -u
export CYCLES="${1:-10}"
export SHOTS="${2:-}"
export HERE="$(cd "$(dirname "$0")/.." && pwd)"
export UUID="dynamic-island@10sinan.github.io"
export HELPER="di-test-helper@local"
export SCHEMA="org.gnome.shell.extensions.dynamic-island"
export SANDBOX="$(mktemp -d -t di-smoke-XXXXXX)"
[ -n "${KEEP:-}" ] || trap 'rm -rf "$SANDBOX"' EXIT

glib-compile-schemas "$HERE/$UUID/schemas"

EXT_DIR="$SANDBOX/data/gnome-shell/extensions"
mkdir -p "$EXT_DIR/$HELPER" "$SANDBOX/config" "$SANDBOX/cache"
ln -s "$HERE/$UUID" "$EXT_DIR/$UUID"
# EXTRA_EXT=<uuid>: also link one of YOUR installed extensions (read-only symlink) for
# compatibility checks, e.g. EXTRA_EXT=blur-my-shell@aunetx BODY=tests/bms-body.sh
export EXTRA_EXT="${EXTRA_EXT:-}" EXTRA_DIR=""
if [ -n "$EXTRA_EXT" ]; then
    EXTRA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$EXTRA_EXT"
    [ -d "$EXTRA_DIR" ] || { echo "EXTRA_EXT not installed: $EXTRA_DIR" >&2; exit 1; }
    ln -s "$EXTRA_DIR" "$EXT_DIR/$EXTRA_EXT"
fi
cat > "$EXT_DIR/$HELPER/metadata.json" <<EOF
{"uuid": "$HELPER", "name": "test helper", "description": "test only", "shell-version": ["50"]}
EOF
cat > "$EXT_DIR/$HELPER/extension.js" <<'EOF'
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
export default class H extends Extension {
    enable() { global.context.unsafe_mode = true; }
    disable() { global.context.unsafe_mode = false; }
}
EOF

export XDG_DATA_HOME="$SANDBOX/data" XDG_CONFIG_HOME="$SANDBOX/config" XDG_CACHE_HOME="$SANDBOX/cache"

export CHECKS="$HERE/tests/check.sh"   # bodies source this for expect / expect_re / fail / finish_shell
dbus-run-session -- bash "${BODY:-$HERE/tests/smoke-body.sh}" 2>&1 | tee "$SANDBOX/body.log" |
    grep -vE "^dbus-daemon|^$|WARNING \*\*|goa-daemon|libgoaidentity|discover_other_daemon|fusermount|Gdk-Message|bus can.t be made|calendar-server|portal"

echo "== extension log lines"
grep -E "dynamic-island|JS ERROR|JS WARNING|already disposed|CRITICAL" "$SANDBOX/shell.log" |
    grep -v "modules ready\|not available on this system" | sort | uniq -c | head -40
echo "== total log lines: $(wc -l < "$SANDBOX/shell.log")"
# `if`, not `&&`: with DI_LOG unset a bare `[ ... ] && ...` made the whole script exit 1
if [ -n "${DI_LOG:-}" ]; then
    grep -n -B3 -A1 "CRITICAL" "$SANDBOX/shell.log" | head -60
fi

# ------------------------------------------------------------------ verdict
# Exit 1 when anything below failed; the count is printed last.
FAILS=0
bad() { echo "   FAIL $*"; FAILS=$((FAILS + 1)); }

# Known, harmless lines from OTHER programs in the private session. gnome-shell's own
# output goes to shell.log, so none of these come from the shell or the extension.
# Each entry is an ERE matched against one line of the body's output (step 6 below).
BODY_ALLOW=(
    # GLib log lines of other programs, "(program:pid): Domain-LEVEL **": xdg-desktop-portal
    # and evolution-data-server losing the bus when the test stops the shell, localsearch
    # indexing the real home folder, a Mozilla search provider's GLib-GIO-CRITICAL at shutdown
    '^\([^)]*:[0-9]+\): '
    # timestamped logs of Gtk / GNOME Software apps, e.g. "Unable to acquire the address of
    # the accessibility bus" (the private session has no a11y bus) and "Lost connection to
    # Wayland compositor" when the test stops the shell
    '^[0-9]{2}:[0-9]{2}:[0-9]{2}:[0-9]{3} '
    # Gtk apps that lose the display when the shell is stopped ("Error reading events from display")
    '^Gdk-Message: '
    # the same Mozilla search provider, in its own log format, at shutdown
    '^\[[0-9]+, [^]]*\] (WARNING|ERROR)'
    # image decoding noise printed by another process in the session (source not
    # identified; not gnome-shell, whose output is in shell.log)
    '^libpng (error|warning): '
)
# Known, harmless lines in shell.log. None so far: add one only with a reason.
SHELL_ALLOW=()

allowed() {   # allowed LINE PATTERN...
    local line="$1" pat
    shift
    for pat in "$@"; do
        [[ $line =~ $pat ]] && return 0
    done
    return 1
}

echo "== verdict"
# 1. checks in the body (expect / expect_re / fail), already printed above as FAIL lines
if [ -s "$SANDBOX/failures" ]; then
    n=$(wc -l < "$SANDBOX/failures")
    echo "   $n failed check(s) in the test body:"
    sed 's/^/     - /' "$SANDBOX/failures"
    FAILS=$((FAILS + n))
fi
# 2. a body that uses the checks must reach its end (finish_shell)
if [ -e "$SANDBOX/uses-checks" ] && [ ! -e "$SANDBOX/body-done" ]; then
    bad "the test body stopped before its end"
fi
# 3. a JS expression of the test threw inside the shell (ev printed: (false, "TypeError: …"))
while IFS= read -r line; do
    bad "a test expression threw: ${line:0:200}"
done < <(grep -E '\(false, "' "$SANDBOX/body.log")
# 4. JS errors and criticals of gnome-shell (and the extension)
while IFS= read -r line; do
    allowed "$line" "${SHELL_ALLOW[@]}" || bad "shell.log: ${line:0:200}"
done < <(grep -E 'JS ERROR|CRITICAL' "$SANDBOX/shell.log")
# 5. gnome-shell crashed (a normal stop at the end of the body leaves none of these)
while IFS= read -r line; do
    bad "gnome-shell crashed: ${line:0:200}"
done < <(grep -E 'Segmentation fault|core dumped|Aborted|Bail out!|SIGSEGV|SIGABRT' "$SANDBOX/shell.log")
# 6. errors from the test's own commands and from other programs, minus the allow list
#    (FAIL lines are counted in 1, thrown expressions in 3)
while IFS= read -r line; do
    allowed "$line" "${BODY_ALLOW[@]}" || bad "output: ${line:0:200}"
done < <(grep -E 'JS ERROR|CRITICAL|Traceback|[Ee]rror[: ]' "$SANDBOX/body.log" | grep -vE '^   (FAIL|ok) |\(false, "')

if [ "$FAILS" -gt 0 ]; then
    echo "== FAILED: $FAILS problem(s)"
    exit 1
fi
echo "== passed"

