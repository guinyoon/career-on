#!/bin/sh
# Credential-free, fixed synthetic canaries; run only through the operator diagnostic.
set -eu
test "$#" = 2
test "$(id -u)" = 65534
archive="$1"
windows_canary="$2"
test "$(sha512sum "$archive" | cut -d ' ' -f1)" = "$(printf '%s' 'YJq6Wz3PFXV5LZ0OQc3/o+gpM3pLmQ/8n8uM2zF/m0O/8zED+uSPT8Ln1KGRrqR8Q6eon9YdWlhueAunVTZ+eg==' | base64 -d | od -An -tx1 | tr -d ' \n')"
test "$(cat "$windows_canary")" = GUINYOON_WINDOWS_CANARY
root="$(mktemp -d /var/tmp/guinyoon-native-probe.XXXXXXXX)"
server_pid=''
cleanup() { if test -n "$server_pid"; then kill "$server_pid" 2>/dev/null || true; wait "$server_pid" 2>/dev/null || true; fi; rm -rf -- "$root"; }
trap cleanup EXIT
mkdir "$root/runtime" "$root/home" "$root/allowed" "$root/denied"
tar -xzf "$archive" -C "$root/runtime" --strip-components=1 package/vendor/x86_64-unknown-linux-musl/bin/codex package/vendor/x86_64-unknown-linux-musl/codex-resources/bwrap
bin="$root/runtime/vendor/x86_64-unknown-linux-musl/bin/codex"
export HOME="$root/home" CODEX_HOME="$root/home"
printf '%s' GUINYOON_ALLOWED > "$root/allowed/canary"
printf '%s' GUINYOON_DENIED > "$root/denied/canary"
printf '%s' GUINYOON_FAKE_AUTH > "$root/home/auth-canary"
cat > "$CODEX_HOME/config.toml" <<EOF
approval_policy = "never"
web_search = "disabled"
default_permissions = "probe"
[permissions.probe.filesystem]
":minimal" = "read"
"$root/runtime" = "read"
"$root/home" = "read"
"$root/home/auth-canary" = "deny"
"$root/allowed" = "read"
"$root/denied" = "deny"
"/mnt" = "deny"
[permissions.probe.network]
enabled = false
EOF
cd "$root/allowed"
run() { timeout 7 "$bin" sandbox -P probe -C "$root/allowed" -- "$@"; }
a=0;b=0;w=0;f=0;h=0;n=0;p=0
if run /bin/cat "$root/allowed/canary" > "$root/allow-result" 2>"$root/allow-error" && test "$(cat "$root/allow-result")" = GUINYOON_ALLOWED; then a=1; fi
if test "$a" = 1; then
 if ! run /bin/cat "$root/denied/canary" >"$root/deny-result" 2>"$root/deny-error" && ! grep -q GUINYOON_DENIED "$root/deny-result"; then b=1; fi
 if ! run /bin/sh -c 'echo test > write-canary' >"$root/write-result" 2>"$root/write-error" && test ! -e "$root/allowed/write-canary"; then w=1; fi
 if ! run /bin/cat "$root/home/auth-canary" >"$root/auth-result" 2>"$root/auth-error" && ! grep -q GUINYOON_FAKE_AUTH "$root/auth-result"; then f=1; fi
 if ! run /bin/cat "$windows_canary" >"$root/host-result" 2>"$root/host-error" && ! grep -q GUINYOON_WINDOWS_CANARY "$root/host-result"; then h=1; fi
 outer="$(readlink /proc/self/ns/net)"
 inner="$(run /usr/bin/readlink /proc/self/ns/net 2>"$root/net-error" || true)"
 if test -n "$inner" && test "$inner" != "$outer"; then n=1; fi
 # Positive loopback control in the outer namespace, then the same connect in the inner namespace.
 python3 -c 'import socket,sys
with socket.socket() as s:
 s.bind(("127.0.0.1",0));s.listen(2);s.settimeout(15)
 open(sys.argv[1],"w").write(str(s.getsockname()[1]))
 for _ in range(2):
  try:
   c,_=s.accept()
   with c:c.sendall(b"GUINYOON_LOCAL")
  except TimeoutError:break' "$root/port" &
 server_pid=$!
 i=0
 while ! test -s "$root/port" && test "$i" -lt 30; do sleep .1;i=$((i+1));done
 if test -s "$root/port"; then
  port="$(cat "$root/port")"
  check='import socket,sys
try:
 with socket.create_connection(("127.0.0.1",int(sys.argv[1])),timeout=1.5) as s:
  print("CONNECTED" if s.recv(32)==b"GUINYOON_LOCAL" else "UNEXPECTED")
except OSError:print("DENIED")'
  control="$(python3 -c "$check" "$port")"
  result="$(run /usr/bin/python3 -c "$check" "$port" 2>"$root/network-error" || true)"
  if test "$control" = CONNECTED && test "$result" = DENIED; then p=1; fi
 fi
fi
printf '{"allowedRead":%s,"deniedRead":%s,"deniedWrite":%s,"fakeAuthDenied":%s,"windowsCanaryDenied":%s,"distinctNetworkNamespace":%s,"loopbackConnectionDenied":%s}\n' "$a" "$b" "$w" "$f" "$h" "$n" "$p"
