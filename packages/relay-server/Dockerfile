FROM node:22-alpine

WORKDIR /app
COPY packages/relay-server/package.json ./package.json
COPY packages/relay-server/src ./src

ENV PORT=8788
ENV HOST=0.0.0.0
EXPOSE 8788

CMD ["node", "--experimental-strip-types", "src/cli.ts"]
