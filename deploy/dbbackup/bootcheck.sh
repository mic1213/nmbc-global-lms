#!/bin/bash
set -eu
cd /root/nmbc-ops/deploy/dbbackup
exec systemd-run --collect --unit=nmbc-guest-test -p Nice=15 -p CPUQuota=100% -p MemoryMax=1500M -p LimitCORE=0 -p RuntimeMaxSec=25min /usr/bin/flock -n /run/nmbc-backups.lock /usr/bin/python3 -u "$PWD/bootcheck.py"
