FROM node:24-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
RUN npm ci --workspace apps/web
COPY apps/web ./apps/web
COPY packages ./packages
COPY content ./content
RUN npm run build
FROM nginx:1.28-alpine
RUN apk add --no-cache ca-certificates curl
COPY infrastructure/live/nginx.conf.template /etc/skilltools/nginx.conf.template
COPY infrastructure/live/start-edge.sh /usr/local/bin/start-skilltools-edge
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html
EXPOSE 8080 8443
CMD ["sh", "/usr/local/bin/start-skilltools-edge"]
