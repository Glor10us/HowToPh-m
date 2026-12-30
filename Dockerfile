FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY src ./src
COPY tools ./tools
COPY web ./web
RUN npm run build

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY --from=build /app/dist ./dist

RUN mkdir data && chown node:node data
USER node
VOLUME /app/data
EXPOSE 3005
CMD ["node", "--disable-warning=ExperimentalWarning", "src/server/index.js"]
