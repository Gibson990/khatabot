FROM node:20-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY web/package.json ./web/package.json
RUN npm ci

COPY server ./server
COPY web ./web
COPY data ./data
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8787
ENV DEMO_MODE=1

COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY web/package.json ./web/package.json
RUN npm ci --omit=dev --ignore-scripts

COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/server/src/data ./server/src/data
COPY --from=builder /app/web/dist ./web/dist
COPY --from=builder /app/data ./data

RUN chown -R node:node /app
USER node

EXPOSE 8787
CMD ["node", "server/dist/index.js"]
