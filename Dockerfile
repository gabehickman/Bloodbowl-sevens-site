FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production PORT=3000 DB_PATH=/app/data/league.db
VOLUME /app/data
EXPOSE 3000
CMD ["npx", "tsx", "src/server/index.ts"]
