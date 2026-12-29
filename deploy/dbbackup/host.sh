#!/bin/bash
set -eu
cd /root/nmbc-ops/deploy/dbbackup
exec systemd-run --collect --unit=nmbc-initial-host -p Nice=15 -p CPUQuota=120% -p MemoryMax=1600M -p LimitCORE=0 -p RuntimeMaxSec=4h /usr/bin/python3 -u "$PWD/host.py" init drill
