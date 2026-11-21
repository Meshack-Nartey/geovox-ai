# GeoVox Operator console (Next.js). Build from the repo root, because the app imports ../shared:
#   docker build -f geovox-operator/Dockerfile -t geovox-operator \
#     --build-arg NEXT_PUBLIC_HUB_URL=https://hub.example.com \
#     --build-arg NEXT_PUBLIC_FIELD_URL=https://field.example.com .
# NEXT_PUBLIC_* values are baked into the browser bundle at BUILD time. On Railway, service variables
# are passed to the Docker build as build args, so set them as variables on the service (docs/RAILWAY.md).
FROM node:22-slim

WORKDIR /app

COPY geovox-operator/package.json geovox-operator/package-lock.json ./geovox-operator/
RUN npm --prefix geovox-operator ci --no-audit --no-fund

COPY shared ./shared
COPY geovox-operator ./geovox-operator

ARG NEXT_PUBLIC_HUB_URL
ARG NEXT_PUBLIC_FIELD_URL
ENV NEXT_PUBLIC_HUB_URL=$NEXT_PUBLIC_HUB_URL \
    NEXT_PUBLIC_FIELD_URL=$NEXT_PUBLIC_FIELD_URL \
    NEXT_TELEMETRY_DISABLED=1
RUN npm --prefix geovox-operator run build

WORKDIR /app/geovox-operator
ENV NODE_ENV=production PORT=3000
EXPOSE 3000

# Railway injects PORT; `next start` reads it.
CMD ["npx", "next", "start", "-H", "0.0.0.0"]
