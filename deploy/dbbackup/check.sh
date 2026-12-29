#!/bin/bash
set -eu
cd /root/nmbc-ops/deploy/dbbackup
systemctl list-timers --no-pager 'nmbc-*'
python3 vault.py status
for name in nmbc-vault@host nmbc-vault@video; do
    systemctl is-enabled "$name.timer"
done
docker inspect --format '{{.Name}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' nmbc-global-lms nmbc-lms-caddy
df -h /
