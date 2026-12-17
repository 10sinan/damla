#!/usr/bin/env bash
# Fast checks without GNOME Shell: schema, pure-logic GJS tests, Python tool tests.
# Run by .github/workflows/tests.yml on every pull request; also fine locally.
# The headless smoke tests (tests/headless-smoke.sh) are NOT part of this: they need
# a real session's services and logs and stay a local step before a PR.
set -u
cd "$(dirname "$0")/.."
fails=0
run() {   # label, command...
    local label=$1; shift
    if "$@"; then
        echo "ok   $label"
    else
        echo "FAIL $label"
        fails=$((fails + 1))
    fi
}

SCHEMAS=damla@10sinan.github.io/schemas
run "schema (strict)" glib-compile-schemas --strict --dry-run "$SCHEMAS"
# the TUI test reads the compiled schema next to the source (git ignores the file)
run "schema compiled" glib-compile-schemas --strict "$SCHEMAS"

for t in tests/*.test.js; do
    run "$t" gjs -m "$t"
done
for t in tests/diconfig.test.py tests/claudehook.test.py tests/claudepermission.test.py; do
    run "$t" python3 -I "$t"
done
tui() {
    local cfg
    cfg=$(mktemp -d)
    XDG_CONFIG_HOME=$cfg dbus-run-session -- python3 -I tests/tui.test.py
    local rc=$?
    rm -rf "$cfg"
    return $rc
}
run tests/tui.test.py tui

if [ "$fails" -gt 0 ]; then
    echo "== $fails FAILED"
    exit 1
fi
echo "== all passed"
