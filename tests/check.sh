# Sourced by the headless test bodies (tests/*-body.sh): checks that count.
# Every failure is printed as "   FAIL …" and also written to $SANDBOX/failures;
# tests/headless-smoke.sh adds them up and exits 1 if there is any.
: "${SANDBOX:?check.sh needs SANDBOX (run the body through tests/headless-smoke.sh)}"
CHECK_FAILS="$SANDBOX/failures"
touch "$SANDBOX/uses-checks"   # tells the runner this body must reach finish_shell

fail() {
    echo "   FAIL $*"
    echo "$*" >> "$CHECK_FAILS"
}

# expect LABEL ACTUAL WANT: the two strings must be equal
expect() {
    if [ "$2" == "$3" ]; then
        echo "   ok   $1: $2"
    else
        fail "$1: got '$2', want '$3'"
    fi
}

# expect_re LABEL ACTUAL REGEX: ACTUAL must match REGEX as a whole (bash ERE)
expect_re() {
    if [[ $2 =~ ^($3)$ ]]; then
        echo "   ok   $1: $2"
    else
        fail "$1: got '$2', want /$3/"
    fi
}

# finish_shell PID: last step of a body. The shell must still be running here: if it is
# not, it exited (crashed) before the test ended.
finish_shell() {
    if kill -0 "$1" 2>/dev/null; then
        kill "$1"
        wait "$1" 2>/dev/null
    else
        fail "gnome-shell exited before the end of the test"
    fi
    touch "$SANDBOX/body-done"
}
