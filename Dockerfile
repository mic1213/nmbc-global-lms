# NMBC Global LMS — Production Docker Image (Node 22 + FFmpeg + React SPA)
FROM node:22-bookworm-slim

# Install ffmpeg (for AES-128 HLS video packaging) and curl (for healthcheck)
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg curl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# 1. Install server dependencies
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev 2>/dev/null || npm install --omit=dev

# 2. Install client dependencies & build production React SPA
COPY client/package.json client/package-lock.json* ./client/
RUN npm --prefix client ci 2>/dev/null || npm --prefix client install
COPY client ./client
RUN npm run build \
  && rm -rf client/node_modules

# 3. Copy backend source & default demo assets
COPY server ./server

# Create unified persistent storage mount point (/data -> db, hls_cache, tmp_transcode, uploads)
RUN mkdir -p /data/db /data/hls_cache /data/tmp_transcode /data/uploads

ENV NODE_ENV=production
ENV PORT=3000
ENV LMS_STORAGE_DIR=/data

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "server/index.js"]
