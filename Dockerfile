FROM node:26-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1 DREY_WORKER=off DREY_DATA_DIR=/tmp/build-data
RUN npm run build && npm prune --omit=dev

FROM node:26-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg poppler-utils tesseract-ocr ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 DREY_DATA_DIR=/data PORT=3000
COPY --from=build /app/package.json /app/package-lock.json /app/next.config.ts /app/tsconfig.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/src ./src
COPY --from=build /app/scripts ./scripts
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
CMD ["npx", "next", "start", "-p", "3000"]
