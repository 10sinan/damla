#!/usr/bin/env python3
"""python3 tests/claudehook.test.py"""
import importlib.machinery
import importlib.util
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.realpath(__file__))
HOOK = os.path.join(HERE, "..", "tools", "damla-claude-hook")
loader = importlib.machinery.SourceFileLoader("hook", HOOK)
spec = importlib.util.spec_from_loader("hook", loader)
hook = importlib.util.module_from_spec(spec)
loader.exec_module(hook)

fails = 0


def ok(cond, msg):
    global fails
    if not cond:
        fails += 1
        print("FAIL", msg)


a = hook.build_args({"hook_event_name": "Stop", "cwd": "/home/x/projects/damla/"}, [10, 5])
ok(a and a[-5:] == ["done", "damla", "", "10,5", ""], f"Stop -> done: {a}")
a = hook.build_args({"hook_event_name": "UserPromptSubmit", "cwd": "/p/app", "session_id": "abc"}, [7])
ok(a and a[-5:] == ["working", "app", "", "7", "abc"], f"UserPromptSubmit -> working: {a}")
a = hook.build_args({"hook_event_name": "Notification", "cwd": "/p/app",
                     "message": "Claude needs your permission to use Bash"}, [])
ok(a and a[-5:] == ["waiting", "app", "Claude needs your permission to use Bash", "", ""], f"Notification: {a}")
ok(hook.build_args({"hook_event_name": "PreToolUse"}, []) is None, "other events ignored")
ok("--timeout" in hook.build_args({"hook_event_name": "Stop", "cwd": "/a"}, []), "short D-Bus timeout")
# in a container the parent may be PID 1 (not listed): then only this process
ok(hook.ancestors()[0] == os.getpid() and len(hook.ancestors()) >= (2 if os.getppid() > 1 else 1),
   "ancestors start with this process")

# --- secrets are masked before anything leaves the hook (D-Bus -> window, logs) ---
M = "*****"
SECRET_CASES = [
    # (what the tool was asked to run, the secret in it, what must stay readable)
    ('curl -H "Authorization: Bearer abc123def456" https://x.io', "abc123def456", 'curl -H "Authorization: Bearer *****" https://x.io'),
    ("curl -H 'Authorization: Basic dXNlcjpwYXNz' x", "dXNlcjpwYXNz", "curl -H 'Authorization: Basic *****' x"),
    ("Authorization: token ghx12345678", "ghx12345678", "Authorization: token *****"),
    ("echo Bearer abcdefgh12345", "abcdefgh12345", "echo Bearer *****"),
    ("mysql --password hunter2 -u root", "hunter2", "mysql --password ***** -u root"),
    ("mysql --password=hunter2 -u root", "hunter2", "mysql --password=***** -u root"),
    ("tool --token abc123 --verbose", "abc123", "tool --token ***** --verbose"),
    ("tool --token=abc123 --verbose", "abc123", "tool --token=***** --verbose"),
    ("tool --api-key K3Y --x", "K3Y", "tool --api-key ***** --x"),
    ("tool --secret 's p a c e' go", "s p a c e", "tool --secret ***** go"),
    ("login user password=s3cret&user=bob", "s3cret", "login user password=*****&user=bob"),
    ("export DB_PASSWORD=hunter2 && run", "hunter2", "export DB_PASSWORD=***** && run"),
    ("export GITHUB_TOKEN=abc123 && run", "abc123", "export GITHUB_TOKEN=***** && run"),
    ('curl -H "x-api-key: KEY123456" u', "KEY123456", 'curl -H "x-api-key: *****" u'),
    ("api_key: sup3rs3cr3t", "sup3rs3cr3t", "api_key: *****"),
    ("api key = sup3rs3cr3t", "sup3rs3cr3t", "api key = *****"),
    ("git clone https://bob:pw123@github.com/a/b", "pw123", "git clone https://bob:*****@github.com/a/b"),
    ("curl -u bob:pw123 x", "pw123", "curl -u bob:***** x"),
    ("echo sk-ant-api03-abcdefghijkl-XYZ done", "sk-ant-api03-abcdefghijkl-XYZ", "echo ***** done"),
    ("echo sk-abcdefghijklmnopqrstuvwx done", "sk-abcdefghijklmnopqrstuvwx", "echo ***** done"),
    ("aws s3 ls # AKIAIOSFODNN7EXAMPLE", "AKIAIOSFODNN7EXAMPLE", "aws s3 ls # *****"),
    ("aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", "aws_secret_access_key = *****"),
    ("git push https://x:ghp_abcdefghijklmnopqrstuvwxyz0123456789@github.com/a/b", "ghp_abcdefghijklmnopqrstuvwxyz0123456789", None),
    ("echo ghp_abcdefghijklmnopqrstuvwxyz0123456789 | gh auth login", "ghp_abcdefghijklmnopqrstuvwxyz0123456789", "echo ***** | gh auth login"),
    ("echo github_pat_11ABCDEFG0abcdefghijklmnop_xyz", "github_pat_11ABCDEFG0abcdefghijklmnop_xyz", "echo *****"),
    ("echo xoxb-1234567890-abcdefghij", "xoxb-1234567890-abcdefghij", "echo *****"),
]
# formats added later; every value is made up and put together here, so no scanner takes it for a real key
_X = "FAKEfake0123456789"
SECRET_CASES += [
    ("curl --user admin:hunter2 https://x", "hunter2", f"curl --user admin:{M} https://x"),
    ("curl --user=admin:hunter2 https://x", "hunter2", f"curl --user=admin:{M} https://x"),
    ("curl -uadmin:hunter2 https://x", "hunter2", f"curl -uadmin:{M} https://x"),
    ("curl --proxy-user a:hunter2 https://x", "hunter2", f"curl --proxy-user a:{M} https://x"),
    ("mysql -u root -phunter2 db", "hunter2", f"mysql -u root -p{M} db"),
    ("mysqldump -phunter2 db > x", "hunter2", f"mysqldump -p{M} db > x"),
    ("sshpass -p hunter2 ssh h", "hunter2", f"sshpass -p {M} ssh h"),
    ("redis-cli -h x -a hunter2 ping", "hunter2", f"redis-cli -h x -a {M} ping"),
    ("redis-cli -u redis://:hunter2@host", "hunter2", None),   # rule 6 masks more than needed
    ("REDIS_URL=redis://:hunter2@host", "hunter2", f"REDIS_URL=redis://:{M}@host"),
    ("echo sk-" + "proj-" + _X + "_a-b", _X, f"echo {M}"),
    ("echo AI" + "za" + (_X * 2)[:35], _X, f"echo {M}"),
    ("echo npm" + "_" + _X * 2, _X, f"echo {M}"),
    ("echo hf" + "_" + _X * 2, _X, f"echo {M}"),
    ("echo sk" + "_live_" + _X, _X, f"echo {M}"),
    ("curl https://hooks.slack" + ".com/services/T0/B0/" + _X, _X, f"curl https://hooks.slack.com/services/{M}"),
    ("git clone https://" + _X + "@github.com/a/b", _X, f"git clone https://{M}@github.com/a/b"),
    ("PASSWORD=ab\\ hunter2 ls", "hunter2", f"PASSWORD={M} ls"),
    ("echo '-----BEGIN RSA PRIVATE" + " KEY-----\n" + _X + "\n-----END RSA PRIVATE" + " KEY-----' x", _X, f"echo '{M}' x"),
    ("echo -----BEGIN PRIVATE" + " KEY----- " + _X, _X, f"echo {M}"),
]
for cmd, secret, want in SECRET_CASES:
    got = hook.redact(cmd)
    ok(secret not in got, f"secret removed from {cmd!r}: {got!r}")
    ok(M in got, f"masked: {cmd!r}")
    if want is not None:
        ok(got == want, f"rest stays readable: {got!r} != {want!r}")
    # the same through the code paths that feed D-Bus
    ok(secret not in hook.summarize("Bash", {"command": cmd}), f"summarize: {cmd!r}")
    pa = hook.build_permission_args({"hook_event_name": "PermissionRequest", "cwd": "/p/app", "tool_name": "Bash",
                                     "tool_input": {"command": cmd}}, [1])
    ok(pa is None or not any(secret in a for a in pa), f"permission args: {cmd!r}")
    ba = hook.build_args({"hook_event_name": "Notification", "cwd": "/p/app", "message": cmd}, [])
    ok(not any(secret in a for a in ba), f"notification args: {cmd!r}")

# values are masked even when the 120-character cut would have split them
long_cmd = "x" * 100 + " --token abcdefghijklmnopqrstuvwxyz0123456789"
ok("abcdefghij" not in hook.summarize("Bash", {"command": long_cmd}), "secret not half-shown by the cut")
# project name (a directory) and tool name are masked too
ok("hunter2" not in " ".join(hook.build_args({"hook_event_name": "Stop", "cwd": "/home/x/password=hunter2"}, [])), "cwd")

# ordinary commands are not touched
for cmd in ["ls -la /tmp && git status", "git log --oneline -n 20", "npm run build --max-old-space-size=4096",
            'grep -rn "token" src/', 'git commit -m "fix token refresh"', "cat README.md | head -n 20",
            'python3 -c "print(1)"', "ssh -i ~/.ssh/id_rsa host", "echo $PASSWORD", "claude --max-tokens=100",
            "docker run -p 8080:80 -e MODE=prod nginx", "pip install requests==2.31.0", "curl -s https://example.com/api?page=2",
            "git diff HEAD~1 -- src/lib/token.js", "tail -f /var/log/auth.log", "echo 'Bearer of bad news'",
            "sed -i 's/foo/bar/' file.txt", "make -j8 CFLAGS=-O2", "mysql -u root -p db", "mkdir -p a/b", "ssh://git@github.com/a/b",
            "git clone https://sinan@example.com/a", "git push -u origin main", "sort -u names.txt", "redis-cli ping",
            "npm_config_cache=/tmp/x npm ci", "ls -a sk-learn-docs"]:
    ok(hook.redact(cmd) == cmd, f"ordinary command unchanged: {cmd!r} -> {hook.redact(cmd)!r}")
    ok(hook.summarize("Bash", {"command": cmd}) == " ".join(cmd.split()), f"summarize unchanged: {cmd!r}")
ok(hook.redact(hook.redact("a --token abc")) == hook.redact("a --token abc"), "masking twice changes nothing")

# never fails Claude: garbage input, no shell listening -> exit 0, fast
for data in ["not json", "[1,2]", "", '{"hook_event_name":"Stop","cwd":"/tmp"}']:
    env = dict(os.environ, DBUS_SESSION_BUS_ADDRESS="unix:path=/nonexistent")
    r = subprocess.run([sys.executable, HOOK], input=data, text=True, capture_output=True, timeout=5, env=env)
    ok(r.returncode == 0 and not r.stdout, f"exit 0 for {data!r}: {r.returncode} {r.stdout!r}")

print(f"{fails} FAILED" if fails else "claudehook ok")
sys.exit(1 if fails else 0)
