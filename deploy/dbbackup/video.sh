#!/bin/bash
set -eu
cd /root/nmbc-ops/deploy/dbbackup
exec systemd-run --collect --unit=nmbc-initial-video -p Nice=15 -p CPUQuota=120% -p MemoryMax=1600M -p LimitCORE=0 -p RuntimeMaxSec=8h /usr/bin/python3 -u "$PWD/vault.py" video init
