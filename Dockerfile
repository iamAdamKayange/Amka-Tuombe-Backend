FROM node:22-alpine

ENV NODE_ENV=production \
    UPLOAD_TMP_DIR=/tmp/amka-uploads

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY . .

RUN mkdir -p /tmp/amka-uploads && chown -R node:node /tmp/amka-uploads
USER node

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- http://127.0.0.1:5000/health || exit 1

CMD ["node", "server.js"]
