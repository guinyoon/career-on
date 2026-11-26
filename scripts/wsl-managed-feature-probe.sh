#!/bin/sh
# Offline diagnostic only; never use an authenticated CODEX_HOME.
set -eu
test "$(id -u)" = 0
test "$(findmnt -n -o PROPAGATION /)" = private
test ! -e /etc/codex && test ! -L /etc/codex
test "$#" = 0
root="$(mktemp -d /var/tmp/guinyoon-managed-probe.XXXXXXXX)"
mounted=0
cleanup() {
 if test "$mounted" = 1; then umount /etc || return 1; fi
 rm -rf -- "$root"
}
trap cleanup EXIT
mkdir "$root/upper" "$root/ovwork" "$root/home"
chmod 0755 "$root"
chown guinyoon-v1:guinyoon-v1 "$root/home"
mount -t overlay overlay -o "lowerdir=/etc,upperdir=$root/upper,workdir=$root/ovwork" /etc
mounted=1
mkdir -m 0755 /etc/codex
cat > /etc/codex/requirements.toml <<'EOF'
[features]
unified_exec = false
shell_tool = false
EOF
chmod 0444 /etc/codex/requirements.toml
runuser -u guinyoon-v1 -- env -i PATH=/usr/bin:/bin HOME="$root/home" CODEX_HOME="$root/home" /usr/bin/python3 -I -B /mnt/c/Users/user/Documents/GUINYOON/career-on/scripts/wsl-pilot-offline-test.py /mnt/c/Users/user/Documents/GUINYOON/career-on/scripts/wsl-account-network.py
