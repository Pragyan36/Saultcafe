# SAULT Café — single image serving API + website
FROM node:24-alpine AS frontend
WORKDIR /app/frontend
COPY frontend/package*.json ./
# npm install (not ci): the lockfiles are made on Windows and npm ci rejects them on Linux
# (optional wasm packages @emnapi/* missing). install still follows the lockfile versions.
RUN npm install --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM node:24-alpine AS backend
WORKDIR /app/backend
COPY backend/package*.json ./
# npm install (not ci): the lockfiles are made on Windows and npm ci rejects them on Linux
# (optional wasm packages @emnapi/* missing). install still follows the lockfile versions.
RUN npm install --no-audit --no-fund
COPY backend/ ./
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine
ENV NODE_ENV=production PORT=4000 FRONTEND_DIST=/app/frontend/dist
WORKDIR /app/backend
COPY --from=backend /app/backend/package*.json ./
COPY --from=backend /app/backend/node_modules ./node_modules
COPY --from=backend /app/backend/dist ./dist
COPY --from=frontend /app/frontend/dist /app/frontend/dist
RUN mkdir -p uploads && chown -R node:node uploads
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1
CMD ["node", "dist/server.js"]
