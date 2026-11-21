# GeoVox Responder (field) web app (Next.js). Build from the repo root, because the app imports ../shared:
#   docker build -f geovox-responder/Dockerfile -t geovox-responder \
#     --build-arg NEXT_PUBLIC_HUB_URL=https://hub.example.com .
# NEXT_PUBLIC_* values are baked into the browser bundle at BUILD time. On Railway, service variables
# are passed to the Docker build as build args, so set them as variables on the service (docs/RAILWAY.md).
FROM node:22-slim

WORKDIR /app

COPY geovox-responder/package.json geovox-responder/package-lock.json ./geovox-responder/
RUN npm --prefix geovox-responder ci --no-audit --no-fund

COPY shared ./shared
COPY geovox-responder ./geovox-responder

ARG NEXT_PUBLIC_HUB_URL
ENV NEXT_PUBLIC_HUB_URL=$NEXT_PUBLIC_HUB_URL \
    NEXT_TELEMETRY_DISABLED=1
RUN npm --prefix geovox-responder run build

WORKDIR /app/geovox-responder
ENV NODE_ENV=production PORT=3001
EXPOSE 3001

# Railway injects PORT; `next start` reads it.
CMD ["npx", "next", "start", "-H", "0.0.0.0"]
