FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --onnxruntime-node-install-cuda=skip
COPY . .
RUN ./node_modules/.bin/esbuild scripts/studio-provision.ts --platform=node --target=node22 --bundle --packages=external --format=cjs --outfile=scripts/studio-provision.cjs
RUN ./node_modules/.bin/esbuild scripts/studio-ocr-check.ts --platform=node --target=node22 --bundle --packages=external --format=cjs --outfile=scripts/studio-ocr-check.cjs
RUN node scripts/check-runtime-config.mjs && npm run build && npm prune --omit=dev --onnxruntime-node-install-cuda=skip
FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 IMPRINT_REQUIRE_DATABASE=1 IMPRINT_ENABLE_CLIENT_AI=0 IMPRINT_REALTIME_SEMANTIC=0 IMPRINT_SEMANTIC_PROVIDER_CLEARED=0 PORT=3000
COPY --from=build --chown=node:node /app/package.json /app/package-lock.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/next.config.ts ./next.config.ts
COPY --from=build --chown=node:node /app/deploy/next-runtime.config.mjs ./next.config.mjs
COPY --from=build --chown=node:node /app/scripts ./scripts
COPY --from=build --chown=node:node /app/migrations ./migrations
COPY --from=build --chown=node:node /app/src/lib/database-config.mjs ./src/lib/database-config.mjs
RUN apt-get update && apt-get install -y --no-install-recommends fonts-dejavu-core tesseract-ocr tesseract-ocr-eng && rm -rf /var/lib/apt/lists/*
USER node
RUN node scripts/studio-ocr-check.cjs
EXPOSE 3000
CMD ["npm","run","start","--","--hostname","0.0.0.0"]
