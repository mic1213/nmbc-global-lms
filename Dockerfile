FROM node:22-bookworm-slim

# Install FFmpeg for free AES-128 encrypted HLS transcoding
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install backend dependencies
COPY package.json package-lock.json* ./
RUN npm install --omit=dev

# Install and build frontend
COPY client/package.json client/package-lock.json* ./client/
RUN npm --prefix client install
COPY client ./client
RUN npm run build

# Copy backend source and sample media
COPY server ./server
COPY docs ./docs

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

CMD ["node", "server/index.js"]
