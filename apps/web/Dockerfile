# Multi-stage Web UI Dockerfile
FROM node:22-alpine AS build

WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/ ./packages/
COPY apps/web/ ./apps/web/
COPY tsconfig.base.json ./

ARG VITE_API_BASE=""
ENV VITE_API_BASE=$VITE_API_BASE
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1

RUN npm ci
RUN npm --workspace=@deskpilot/shared-types --workspace=@deskpilot/voice-engine run build && npm --workspace=@deskpilot/web run build

FROM nginx:alpine AS runner
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 3000

# Custom Nginx Config for SPA routing
RUN printf 'server {\n\
    listen 3000;\n\
    location / {\n\
        root /usr/share/nginx/html;\n\
        index index.html index.htm;\n\
        try_files $uri $uri/ /index.html;\n\
    }\n\
}\n' > /etc/nginx/conf.d/default.conf

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget --quiet --tries=1 --spider http://localhost:3000 || exit 1

CMD ["nginx", "-g", "daemon off;"]
