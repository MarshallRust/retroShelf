# RetroShelf web app: builds the React client, then runs Express, which serves the API and the built page.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
# Only the React app's packages. Optional ones stay in: Vite's bundler keeps its Linux binary there.
RUN npm ci -w client
COPY client client
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production PORT=4000 UPLOAD_DIR=/data/uploads
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --omit=dev --omit=optional -w server
COPY server server
COPY host-agent host-agent
COPY --from=build /app/client/dist client/dist
RUN mkdir -p /data/uploads && chown -R node:node /data /app
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1
CMD ["sh", "-c", "npm run migrate --workspace server && node server/src/index.js"]
