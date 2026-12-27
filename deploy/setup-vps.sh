#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# NMBC Global LMS — 方案一一鍵部署腳本 (Ubuntu 22.04 / 24.04 VPS)
# 自動安裝 Docker + Docker Compose、產生隨機加密金鑰、設定專屬網域與免費 HTTPS
# ==============================================================================

REPO_URL="${REPO_URL:-https://github.com/mic1213/nmbc-global-lms.git}"
INSTALL_DIR="${INSTALL_DIR:-/opt/nmbc-global-lms}"

echo "============================================================"
echo "  NMBC 職場聖經學院 Global LMS — 方案一自動部署工具"
echo "============================================================"

if [ "${EUID:-$(id -u)}" -ne 0 ]; then
  echo "請使用 root 或 sudo 執行此腳本：sudo bash deploy/setup-vps.sh"
  exit 1
fi

# 1. Install Docker Engine & Docker Compose plugin if missing
if ! command -v docker >/dev/null 2>&1; then
  echo "[1/5] 正在安裝 Docker 與 Docker Compose..."
  apt-get update -y
  apt-get install -y ca-certificates curl git openssl
  if ! (curl -fsSL https://get.docker.com | sh); then
    echo "改用 Ubuntu 官方套件安裝 docker.io 與 docker-compose-v2..."
    apt-get install -y docker.io docker-compose-v2
  fi
  systemctl enable --now docker
else
  echo "[1/5] 已偵測到 Docker：$(docker --version)"
fi

if ! docker compose version >/dev/null 2>&1; then
  apt-get update -y
  apt-get install -y docker-compose-v2 || apt-get install -y docker-compose-plugin
fi

# 2. Clone or update repository
if [ -d "$INSTALL_DIR/.git" ]; then
  echo "[2/5] 更新現有專案程式碼 ($INSTALL_DIR)..."
  git -C "$INSTALL_DIR" pull --ff-only
else
  echo "[2/5] 下載專案至 $INSTALL_DIR..."
  git clone "$REPO_URL" "$INSTALL_DIR"
fi

cd "$INSTALL_DIR"

# 3. Configure .env (domain + random secrets)
if [ ! -f .env ]; then
  echo "[3/5] 建立正式環境設定檔 (.env)..."
  INPUT_DOMAIN="${LMS_DOMAIN:-}"
  if [ -z "$INPUT_DOMAIN" ] && [ -r /dev/tty ]; then
    read -r -p "請輸入你的專屬網域（例如 lms.nmbc-academy.org；若尚未綁定網域請直接按 Enter 先用 IP 測試）: " INPUT_DOMAIN </dev/tty
  fi
  INPUT_DOMAIN="${INPUT_DOMAIN:-:80}"
  JWT_SECRET="$(openssl rand -hex 32)"
  PLAYBACK_SECRET="$(openssl rand -hex 32)"

  cat > .env <<EOF
LMS_DOMAIN=${INPUT_DOMAIN}
JWT_SECRET=${JWT_SECRET}
PLAYBACK_SECRET=${PLAYBACK_SECRET}
GOOGLE_SERVICE_ACCOUNT_JSON_BASE64=
EOF
  chmod 600 .env
  echo "已自動產生高強度 JWT_SECRET 與 PLAYBACK_SECRET，並寫入 $INSTALL_DIR/.env（網域：${INPUT_DOMAIN}）"
else
  echo "[3/5] 已偵測到現有 .env，保留原本設定。"
fi

# 4. Open firewall ports 80/443 if ufw is active
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  echo "[4/5] 開放 UFW 防火牆 80/443 埠..."
  ufw allow 80/tcp >/dev/null || true
  ufw allow 443/tcp >/dev/null || true
  ufw allow 443/udp >/dev/null || true
else
  echo "[4/5] 略過 UFW 設定（未啟用或未安裝）。"
fi

# 5. Build and start LMS + Caddy auto-HTTPS
echo "[5/5] 正在建置並啟動 NMBC Global LMS 與自動 HTTPS 服務..."
docker compose up -d --build

echo ""
echo "============================================================"
echo "✅ 部署完成！"
DOMAIN_VAL="$(grep '^LMS_DOMAIN=' .env | cut -d= -f2-)"
if [ "$DOMAIN_VAL" = ":80" ]; then
  PUB_IP="$(curl -fsS https://ifconfig.me 2>/dev/null || echo '你的主機IP')"
  echo "🌐 測試網址：http://${PUB_IP}"
else
  echo "🌐 正式網址：https://${DOMAIN_VAL}"
  echo "   （Caddy 會於 10～30 秒內自動申請 Let's Encrypt 免費 SSL 憑證）"
fi
echo ""
echo "📌 下一步："
echo "   1. 登入「🛡️ 管理員登入」：admin@meridian-lms.edu / admin123（登入後請立刻修改密碼！）"
echo "   2. 進入教務後台 →「Google Drive 串接」貼上 Service Account JSON 金鑰"
echo "   3. 於課程管理點選「一鍵加密轉檔」，即可開啟 COR-101 哥林多前書 3 支真實影片！"
echo "============================================================"
