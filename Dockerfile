# Stage 1: Install dependencies and build client + server
FROM node:20-alpine AS builder
WORKDIR /app

COPY package.json ./
COPY server/package.json ./server/
COPY client/package.json ./client/
RUN npm install --prefix client && npm install --prefix server

COPY client ./client
COPY server ./server
RUN npm run build --prefix client && npm run build --prefix server

# Stage 2: Production runtime
FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY package.json ./
COPY server/package.json ./server/
RUN npm install --omit=dev --prefix server

COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/client/dist ./client/dist

EXPOSE 3000
CMD ["node", "server/dist/server.js"]
