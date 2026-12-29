#!/bin/bash
set -euo pipefail
test "$(hostname)" = nmbc-lms
test "$(id -u)" = 0
cd /root/nmbc-ops/deploy/dbbackup
test -s /etc/nmbc-backup/key
test -s /etc/nmbc-backup/folder
test -s /var/lib/nmbc-vault/host.repo
test -s /var/lib/nmbc-vault/video.repo
for app in restic rclone docker mkfs.ext4 sfdisk lsinitramfs qemu-system-x86_64; do command -v "$app" >/dev/null; done
python3 test_host.py
install -d -m 700 /usr/local/lib/nmbc-vault
install -m 600 vault.py host.py backup.py boot.py schedule.py /usr/local/lib/nmbc-vault/
install -m 644 nmbc-vault@.service nmbc-vault@host.timer nmbc-vault@video.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now nmbc-vault@host.timer nmbc-vault@video.timer
systemctl is-active nmbc-vault@host.timer nmbc-vault@video.timer nmbc-db.timer
