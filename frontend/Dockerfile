FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install
COPY . .
ARG VITE_API_BASE=http://localhost:18000/api/v1
ARG VITE_SANDBOX_BASE=/sandbox-api
ARG VITE_GRAFANA_URL=http://localhost:13001
ARG VITE_PROMETHEUS_URL=http://localhost:19090
ARG VITE_LANGSMITH_URL=
ARG VITE_APP_ENV=development
ENV VITE_API_BASE=$VITE_API_BASE \
    VITE_SANDBOX_BASE=$VITE_SANDBOX_BASE \
    VITE_GRAFANA_URL=$VITE_GRAFANA_URL \
    VITE_PROMETHEUS_URL=$VITE_PROMETHEUS_URL \
    VITE_LANGSMITH_URL=$VITE_LANGSMITH_URL \
    VITE_APP_ENV=$VITE_APP_ENV
RUN npm run build

FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
