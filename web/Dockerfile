# Site do CS2 Companion. Construa a partir da raiz do repositório:
#   docker build -f web/Dockerfile -t cs2-companion-web .
#   docker run -p 8787:8787 -v cs2web:/data -e BASE_URL=https://seu-dominio cs2-companion-web

FROM node:22-bookworm-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY web/package.json web/package-lock.json web/
RUN cd web && npm ci
COPY . .
RUN cd web && npx vite build --config vite.config.ts

FROM node:22-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 DATA_DIR=/data
WORKDIR /repo
# O servidor lê content/maps.json e a migração de callouts direto do repositório (mesma fonte do app).
COPY --from=build /repo/content content
COPY --from=build /repo/src-tauri/migrations src-tauri/migrations
COPY --from=build /repo/web/package.json /repo/web/package-lock.json web/
COPY --from=build /repo/src/demo src/demo
COPY --from=build /repo/web/server web/server
COPY --from=build /repo/web/dist web/dist
RUN cd web && npm ci --omit=dev && mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8787
CMD ["node", "web/server/main.ts"]
