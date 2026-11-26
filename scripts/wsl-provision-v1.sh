#!/bin/sh
# One-time, operator-invoked provisioning. No credential input, no package manager, no network.
set -eu
umask 077
test "$(id -u)" = 0
test "$#" = 1
archive="$1"
base=/opt/guinyoon-v1
user=guinyoon-v1
test ! -e "$base" && test ! -L "$base"
if getent passwd "$user" >/dev/null || getent group "$user" >/dev/null; then exit 1; fi
test -f "$archive"
mkdir -m 0755 "$base"
# Hash the private copy before extraction; never execute the Windows-side archive.
cp -- "$archive" "$base/public-package.tgz"
test "$(sha512sum "$base/public-package.tgz" | cut -d ' ' -f1)" = "$(printf '%s' 'YJq6Wz3PFXV5LZ0OQc3/o+gpM3pLmQ/8n8uM2zF/m0O/8zED+uSPT8Ln1KGRrqR8Q6eon9YdWlhueAunVTZ+eg==' | base64 -d | od -An -tx1 | tr -d ' \n')"
mkdir -m 0755 "$base/runtime"
tar -xzf "$base/public-package.tgz" -C "$base/runtime" --strip-components=1 --no-same-owner --no-same-permissions package/vendor/x86_64-unknown-linux-musl/bin/codex package/vendor/x86_64-unknown-linux-musl/codex-resources/bwrap package/vendor/x86_64-unknown-linux-musl/codex-path/rg
chmod 0755 "$base/runtime/vendor" "$base/runtime/vendor/x86_64-unknown-linux-musl" "$base/runtime/vendor/x86_64-unknown-linux-musl/bin" "$base/runtime/vendor/x86_64-unknown-linux-musl/codex-resources" "$base/runtime/vendor/x86_64-unknown-linux-musl/codex-path"
chmod 0555 "$base/runtime/vendor/x86_64-unknown-linux-musl/bin/codex" "$base/runtime/vendor/x86_64-unknown-linux-musl/codex-resources/bwrap" "$base/runtime/vendor/x86_64-unknown-linux-musl/codex-path/rg"
rm -- "$base/public-package.tgz"
useradd --system --user-group --no-create-home --home-dir "$base/home" --shell /usr/sbin/nologin "$user"
install -d -m 0700 -o "$user" -g "$user" "$base/home"
install -d -m 1770 -o root -g "$user" "$base/profile"
install -d -m 0755 -o root -g root "$base/work"
printf '%s' GUINYOON_RUNTIME_CANARY > "$base/work/canary.txt"
chmod 0444 "$base/work/canary.txt"
cat > "$base/profile/config.toml" <<'EOF'
forced_login_method = "chatgpt"
cli_auth_credentials_store = "file"
approval_policy = "never"
web_search = "disabled"
default_permissions = "guinyoon_v1"
[permissions.guinyoon_v1.filesystem]
":minimal" = "read"
"/opt/guinyoon-v1/runtime" = "read"
"/opt/guinyoon-v1/work" = "read"
"/opt/guinyoon-v1/profile" = "deny"
"/opt/guinyoon-v1/home" = "deny"
"/mnt" = "deny"
[permissions.guinyoon_v1.network]
enabled = false
EOF
chown root:"$user" "$base/profile/config.toml"
chmod 0440 "$base/profile/config.toml"
printf '%s' guinyoon-wsl-runtime-v1 > "$base/GUINYOON_RUNTIME"
chmod 0444 "$base/GUINYOON_RUNTIME"
printf 'PROVISIONED\n'
