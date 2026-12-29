#!/bin/bash
set -euo pipefail
cd /root/nmbc-ops/deploy/dbbackup
test "$(hostname)" = nmbc-lms
test "$(id -u)" = 0
command -v lsinitramfs >/dev/null
python3 test_host.py
# Only replace the two installed Python modules. Do not run any service or VM.
exec 9>/run/nmbc-backups.lock
flock -n 9
for module in boot.py host.py; do
    dst="/usr/local/lib/nmbc-vault/$module"
    test -f "$dst"
    install -m 600 "$module" "$dst.new"
    mv -T "$dst.new" "$dst"
    cmp "$module" "$dst"
done
echo "Daily checks updated. No virtual machine in scheduled tasks."
