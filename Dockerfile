# Video Studio server: API, hosted MCP (/mcp), render worker.
# Chrome setup follows remotion.dev/docs/docker: Debian base, Chrome's shared libraries,
# and `npx remotion browser ensure` (never a separately installed Chrome).
FROM node:24-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    libnss3 libdbus-1-3 libatk1.0-0 libgbm-dev libasound2 libxrandr2 libxkbcommon-dev \
    libxfixes3 libxcomposite1 libxdamage1 libatk-bridge2.0-0 libpango-1.0-0 libcairo2 libcups2 \
    ffmpeg python3 python3-venv ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*

# Kokoro TTS: a Python venv with pinned packages and the model files, checked by SHA-256.
ENV KOKORO_HOME=/opt/kokoro
RUN python3 -m venv $KOKORO_HOME/venv \
  && $KOKORO_HOME/venv/bin/pip install --no-cache-dir \
     kokoro-onnx==0.6.1 onnxruntime==1.30.0 numpy==2.5.3 soundfile==0.14.0 espeakng-loader==0.2.4
RUN set -eux; cd $KOKORO_HOME; \
  curl -fsSL -o kokoro-v1.0.onnx https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx; \
  curl -fsSL -o voices-v1.0.bin https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin; \
  curl -fsSL -o kokoro-v1.0-timestamped-q8.onnx https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/main/onnx/model_quantized.onnx; \
  printf '%s  %s\n' \
    7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5 kokoro-v1.0.onnx \
    bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d voices-v1.0.bin \
    c0c02b3299fd97c34ea92a98e6d41eaa1a739c8f77bf685aac34bd7b34c1132c kokoro-v1.0-timestamped-q8.onnx \
  | sha256sum -c -

WORKDIR /app
COPY package.json package-lock.json tsconfig.json remotion.config.ts ./
RUN npm ci --omit=dev && npx remotion browser ensure
COPY src ./src
COPY public ./public
COPY templates ./templates
COPY pipeline ./pipeline
COPY server ./server
COPY python ./python
COPY assets ./assets
COPY bin ./bin
COPY scripts ./scripts
COPY examples ./examples

# The container listens on all interfaces behind a TLS proxy (see docker-compose.yml);
# STUDIO_TRUST_PROXY makes sign-up rate limits use the proxy's X-Forwarded-For.
ENV STUDIO_HOST=0.0.0.0 STUDIO_PORT=3990 STUDIO_DATA_DIR=/data STUDIO_TRUST_PROXY=1 NODE_ENV=production
RUN mkdir -p /data && chown node:node /data /app
USER node
VOLUME /data
EXPOSE 3990
HEALTHCHECK --interval=30s --timeout=5s CMD curl -fsS http://127.0.0.1:3990/health || exit 1
CMD ["node", "server/main.ts"]
