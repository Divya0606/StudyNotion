# Build with repo root as Docker context (Render default).
# Example: docker build -f server/Dockerfile .

FROM node:20-alpine

WORKDIR /app

COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev

COPY server/ .

ENV NODE_ENV=production
EXPOSE 4000

CMD ["npm", "start"]
