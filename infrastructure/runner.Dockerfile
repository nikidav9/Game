FROM node:24-alpine
RUN apk add --no-cache python3
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
RUN npm ci --omit=dev --workspace apps/api --include-workspace-root
COPY apps/code-runner ./apps/code-runner
COPY packages/tech-grade ./packages/tech-grade
COPY packages/tech-tracks ./packages/tech-tracks
COPY content/tech-tracks.mjs ./content/tech-tracks.mjs
USER node
EXPOSE 3100
CMD ["node","apps/code-runner/index.mjs"]
