FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --include=optional --no-audit --no-fund \
    && node -e "require('sharp'); require('node:sqlite'); require('nodemailer')"

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production BIND_HOST=0.0.0.0 PORT=5173 TRAVEL_DB=/app/data/travelline.sqlite
RUN mkdir -p /app/data && chown node:node /app/data
COPY --from=deps /app/node_modules ./node_modules
COPY package.json server.js app.js export.js index.html postcard.png ./
COPY style.css refresh.css account.css checkins.css ./
COPY src/ ./src/
USER node
EXPOSE 5173
HEALTHCHECK --start-period=10s --interval=30s --timeout=5s --retries=3 \
  CMD ["node","-e","fetch('http://127.0.0.1:'+process.env.PORT+'/healthz',{signal:AbortSignal.timeout(3500)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.js"]
