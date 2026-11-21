# GeoVox backend hub (REST /hub/api, WebSocket /hub/ws, data gateway /api).
# Build from the repo root, because the hub imports ../../shared and ../database:
#   docker build -f backend/hub/Dockerfile -t geovox-hub .
#   docker run -p 4100:4100 -v geovox-data:/data geovox-hub
# Railway: see docs/RAILWAY.md (config: deploy/railway/hub.json, volume mounted at /data).
FROM node:22-slim

WORKDIR /app

# Dependencies first, so code changes don't reinstall them
COPY backend/hub/package.json backend/hub/package-lock.json ./backend/hub/
RUN npm --prefix backend/hub ci --omit=dev --no-audit --no-fund

COPY shared ./shared
COPY backend/database ./backend/database
COPY backend/hub ./backend/hub

ENV NODE_ENV=production \
    PORT=4100 \
    HTTPS=0 \
    GEOVOX_DATA_DIR=/data
WORKDIR /app/backend/hub
EXPOSE 4100

# The host (Railway) terminates TLS. Without MONGODB_URI the hub uses SQLite in /data: mount a persistent volume there
# (Railway: a service volume at /data; Docker: `-v geovox-data:/data`). No Docker VOLUME instruction: Railway rejects it.
CMD ["node", "--import", "tsx", "src/index.ts"]
