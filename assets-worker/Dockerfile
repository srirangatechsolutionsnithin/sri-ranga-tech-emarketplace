# Assets worker: Google Drive sync, image verification/processing, release publishing. Separate from the website image; never serves traffic.
#   docker build -f assets-worker/Dockerfile -t sri-ranga-assets-worker .                       (CPU only, no AI model)
#   docker build -f assets-worker/Dockerfile --build-arg ENABLE_AI=1 -t sri-ranga-assets-worker:ai .   (adds rembg + onnxruntime for AI background removal)
FROM node:22-slim
ARG ENABLE_AI=0
ENV NODE_ENV=production PYTHONDONTWRITEBYTECODE=1 NUMBA_CACHE_DIR=/tmp/numba U2NET_HOME=/models
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pil python3-numpy $( [ "$ENABLE_AI" = "1" ] && echo python3-venv python3-pip ) \
 && if [ "$ENABLE_AI" = "1" ]; then python3 -m venv --system-site-packages /opt/ai && /opt/ai/bin/pip install --no-cache-dir "rembg[cpu]" ; fi \
 && rm -rf /var/lib/apt/lists/*
ENV PATH="/opt/ai/bin:${PATH}"
WORKDIR /app
COPY package.json ./
COPY assets-worker assets-worker
COPY scripts/product-images.js scripts/product-images.js
COPY db/product-images.json db/product-images.json
COPY db/catalogue.json db/catalogue.json
COPY assets/store/product-images/manifest.json assets/store/product-images/manifest.json
RUN mkdir -p /models && chown node:node /models
USER node
ENTRYPOINT ["node", "assets-worker/cli.js"]
CMD ["doctor"]
