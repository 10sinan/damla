#!/usr/bin/env python3
"""python3 tests/diconfig.test.py — `damla-config claude-hooks` keeps settings.json private.

Works on a temporary copy only; the real ~/.claude is never touched."""
import contextlib
import importlib.machinery
import importlib.util
import io
import json
import os
import stat
import tempfile

HERE = os.path.dirname(os.path.realpath(__file__))
TOOL = os.path.join(HERE, "..", "tools", "damla-config")
loader = importlib.machinery.SourceFileLoader("di_config", TOOL)
spec = importlib.util.spec_from_loader("di_config", loader)
mod = importlib.util.module_from_spec(spec)
loader.exec_module(mod)

fails = 0


def ok(cond, msg):
    global fails
    if not cond:
        fails += 1
        print("FAIL", msg)


def mode(path):
    return stat.S_IMODE(os.stat(path).st_mode)


def hooks(action):
    with contextlib.redirect_stdout(io.StringIO()):
        mod.claude_hooks(action)


with tempfile.TemporaryDirectory() as tmp:
    path = os.path.join(tmp, ".claude", "settings.json")
    mod.CLAUDE_SETTINGS = path

    # new file: private
    hooks("install")
    ok(mode(path) == 0o600, f"new settings.json is 0600, got {oct(mode(path))}")
    data = json.load(open(path, encoding="utf-8"))
    ok(set(data["hooks"]) == set(mod.HOOK_EVENTS), f"hooks installed: {list(data.get('hooks', {}))}")

    # existing file: its mode survives install and remove, other keys are kept
    for m in (0o600, 0o640, 0o644):
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"env": {"ANTHROPIC_API_KEY": "dummy-test-value"}, "model": "x"}, f)
        os.chmod(path, m)
        hooks("install")
        ok(mode(path) == m, f"install keeps {oct(m)}, got {oct(mode(path))}")
        ok(mode(path + ".bak") == m, f"backup keeps {oct(m)}")
        hooks("remove")
        ok(mode(path) == m, f"remove keeps {oct(m)}, got {oct(mode(path))}")
        d = json.load(open(path, encoding="utf-8"))
        ok(d == {"env": {"ANTHROPIC_API_KEY": "dummy-test-value"}, "model": "x"}, f"other settings kept: {d}")
    ok(not os.path.exists(path + ".tmp"), "no temp file left behind")

    # a symlink planted at the temp name is not followed
    target = os.path.join(tmp, "elsewhere")
    open(target, "w").close()
    os.symlink(target, path + ".tmp")
    try:
        hooks("install")
        ok(False, "symlinked temp file must be refused")
    except OSError:
        pass
    ok(os.path.getsize(target) == 0, "symlink target untouched")
    os.unlink(path + ".tmp")

    # rename (Dynamic Island -> Damla): migrate swaps the old di-claude-hook entries for new ones
    old = "/home/x/.local/bin/di-claude-hook"
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"model": "x", "hooks": {
            "Stop": [{"hooks": [{"type": "command", "command": old}]},
                     {"hooks": [{"type": "command", "command": "/usr/bin/other-hook"}]}],
            "Notification": [{"hooks": [{"type": "command", "command": old}]}]}}, f)
    os.chmod(path, 0o640)
    hooks("migrate")
    d = json.load(open(path, encoding="utf-8"))
    cmds = [h["command"] for ev in d["hooks"].values() for e in ev for h in e["hooks"]]
    ok(not any(c.endswith("di-claude-hook") for c in cmds), f"old hook gone: {cmds}")
    ok(set(d["hooks"]) == set(mod.HOOK_EVENTS), f"migrate installs every event: {list(d['hooks'])}")
    ok("/usr/bin/other-hook" in cmds, "someone else's hook is kept")
    ok(d["model"] == "x" and mode(path) == 0o640, "migrate keeps other keys and the mode")

    # no old entries: migrate writes nothing (it must not install hooks nobody asked for)
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"model": "y"}, f)
    before = os.stat(path).st_mtime_ns
    hooks("migrate")
    ok(os.stat(path).st_mtime_ns == before and json.load(open(path)) == {"model": "y"},
       "migrate without old hooks leaves the file alone")

    # remove also takes old entries away
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"hooks": {"Stop": [{"hooks": [{"type": "command", "command": old}]}]}}, f)
    hooks("remove")
    ok("hooks" not in json.load(open(path)), "remove drops old di-claude-hook entries too")

print(f"{fails} FAILED" if fails else "diconfig ok")
raise SystemExit(1 if fails else 0)
