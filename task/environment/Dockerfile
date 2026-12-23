FROM node:22-slim

ENV NODE_ENV=test \
    NO_UPDATE_NOTIFIER=1

WORKDIR /workspace

COPY workspace/ /workspace/

RUN node --test
