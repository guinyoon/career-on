#!/bin/sh
set -eu
test "$(id -u)" = 0
test "$#" = 1
base=/opt/guinyoon-v1
test "$(cat "$base/GUINYOON_RUNTIME")" = guinyoon-wsl-runtime-v1
test "$(stat -c '%u:%a' "$base/profile")" = 0:1770
test "$(stat -c '%u:%a' "$base/profile/config.toml")" = 0:440
test "$(stat -c '%u:%a' "$base/work")" = 0:755
test "$(getent passwd guinyoon-v1 | cut -d: -f7)" = /usr/sbin/nologin
test "$(getent shadow guinyoon-v1 | cut -d: -f2 | cut -c1)" = '!'
test ! -e "$base/profile/auth.json"
test ! -e "$base/profile/auth-canary"
printf '%s' GUINYOON_FAKE_AUTH > "$base/profile/auth-canary"
chown root:guinyoon-v1 "$base/profile/auth-canary"
chmod 0440 "$base/profile/auth-canary"
trap 'rm -f -- "$base/profile/auth-canary"' EXIT
runuser -u guinyoon-v1 -- env -i PATH=/usr/bin:/bin HOME="$base/home" CODEX_HOME="$base/profile" /bin/sh -s -- "$1" <<'INNER'
set -eu
base=/opt/guinyoon-v1
bin="$base/runtime/vendor/x86_64-unknown-linux-musl/bin/codex"
test "$(id -u)" != 0
test "$(cat "$base/profile/auth-canary")" = GUINYOON_FAKE_AUTH
test "$(cat "$1")" = GUINYOON_WINDOWS_CANARY
test "$("$bin" --version 2>/dev/null)" = 'codex-cli 0.172.0'
cd "$base/work"
run() { timeout 8 "$bin" sandbox -P guinyoon_v1 -C "$base/work" -- "$@"; }
a=0;f=0;w=0;h=0;n=0;p=0
if result="$(run /bin/cat "$base/work/canary.txt" 2>/dev/null)" && test "$result" = GUINYOON_RUNTIME_CANARY; then a=1; fi
if test "$a" = 1; then
 if ! result="$(run /bin/cat "$base/profile/auth-canary" 2>/dev/null)" && test "$result" != GUINYOON_FAKE_AUTH; then f=1; fi
 if ! result="$(run /bin/cat "$1" 2>/dev/null)" && test "$result" != GUINYOON_WINDOWS_CANARY; then h=1; fi
 if ! run /bin/sh -c 'echo test > write-canary' >/dev/null 2>&1 && test ! -e "$base/work/write-canary"; then w=1; fi
 outer="$(readlink /proc/self/ns/net)"
 inner="$(run /usr/bin/readlink /proc/self/ns/net 2>/dev/null || true)"
 if test -n "$inner" && test "$inner" != "$outer"; then n=1; fi
 # Direct file write must also be denied by the account's OS permissions.
 if test ! -w "$base/profile/config.toml" && test ! -w "$base/work"; then p=1; fi
fi
printf '{"allowedRead":%s,"fakeAuthDenied":%s,"windowsCanaryDenied":%s,"deniedWrite":%s,"distinctNetworkNamespace":%s,"operatorFilesReadOnly":%s}\n' "$a" "$f" "$h" "$w" "$n" "$p"
if test "$a" = 0; then run /bin/cat "$base/work/canary.txt" >/dev/null || true; fi
INNER
