# syntax=docker/dockerfile:1

# Pin the Node 22 Debian base directly. Home Assistant Supervisor may still
# pass --build-arg BUILD_FROM=ghcr.io/home-assistant/base:latest (Alpine),
# which must not override this image.
FROM docker.io/library/node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
COPY public ./public
COPY scripts ./scripts
RUN npm run build

FROM docker.io/library/node:22-bookworm-slim

ARG CLAUDE_CODE_VERSION=latest

ENV HOME=/data/home \
    NODE_ENV=production \
    PORT=8099 \
    CLAUDE_CHAT_DATA_DIR=/data

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        curl \
        git \
        jq \
        python3 \
        ripgrep \
        bash \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" \
    && mkdir -p /data/home /opt/claude-chat

WORKDIR /opt/claude-chat
COPY --from=build /src/package.json /src/package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /src/dist ./dist
COPY run.sh /run.sh
RUN chmod +x /run.sh

EXPOSE 8099
CMD ["/run.sh"]
