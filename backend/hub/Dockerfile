# GeoVox backend hub (REST /hub/api, WebSocket /hub/ws, data gateway /api).
# Build from the repo root, because the hub imports ../../shared and ../database:
#   docker build -f backend/hub/Dockerfile -t geovox-hub .
#   docker run -p 4100:4100 -e MONGODB_URI=... geovox-hub
# Railway: set RAILWAY_DOCKERFILE_PATH=backend/hub/Dockerfile on the service.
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
    HTTPS=0
WORKDIR /app/backend/hub
EXPOSE 4100

# The host (Railway) terminates TLS; without MONGODB_URI the hub falls back to SQLite in /app/backend/data.
CMD ["node", "--import", "tsx", "src/index.ts"]
