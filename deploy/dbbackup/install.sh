#!/bin/bash
set -eu
test "$(hostname)" = nmbc-lms
test "$(id -u)" = 0
test ! -e /etc/systemd/system/nmbc-db.timer
test ! -e /etc/systemd/system/nmbc-db.service
test ! -e /usr/local/sbin/nmbc-backup
install -d -m 700 /etc/nmbc-backup /var/backups/nmbc
install -m 700 backup.py /usr/local/sbin/nmbc-backup
install -m 644 nmbc-db.service nmbc-db.timer /etc/systemd/system/
systemctl daemon-reload
systemctl start nmbc-db.service
systemctl enable --now nmbc-db.timer
