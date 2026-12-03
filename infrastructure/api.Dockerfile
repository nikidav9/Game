FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
RUN npm ci --omit=dev --workspace apps/api
COPY apps/api ./apps/api
COPY packages ./packages
COPY content ./content
USER node
EXPOSE 3000
CMD ["sh", "-c", "npm run migrate -w apps/api && exec node apps/api/src/index.mjs"]
