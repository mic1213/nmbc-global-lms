#!/bin/bash
set -eu
cd /root/nmbc-ops/deploy/dbbackup
exec systemd-run --collect --unit=nmbc-export-test -p Nice=15 -p CPUQuota=100% -p MemoryMax=950M -p LimitCORE=0 -p RuntimeMaxSec=30min /usr/bin/python3 -u "$PWD/verify_export.py"
