# Assets worker: Google Drive sync, image verification/processing, release publishing. Separate from the website image; never serves traffic.
#   docker build -f assets-worker/Dockerfile -t sri-ranga-assets-worker .                       (CPU only, no AI model)
#   docker build -f assets-worker/Dockerfile --build-arg ENABLE_AI=1 -t sri-ranga-assets-worker:ai .   (adds rembg + onnxruntime for AI background removal)
FROM node:22-slim
ARG ENABLE_AI=0
ENV NODE_ENV=production PYTHONDONTWRITEBYTECODE=1 NUMBA_CACHE_DIR=/tmp/numba U2NET_HOME=/models
# Use the same isolated Python runtime for the default CPU worker and optional AI worker.
# Debian's python3-pil may be too old to decode AVIF; install the native-codec wheel.
COPY assets-worker/requirements-image.txt /tmp/requirements-image.txt
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv python3-numpy \
 && python3 -m venv --system-site-packages /opt/ai \
 && if [ "$ENABLE_AI" = "1" ]; then /opt/ai/bin/pip install --no-cache-dir --only-binary=Pillow -r /tmp/requirements-image.txt "rembg[cpu]" ; \
    else /opt/ai/bin/pip install --no-cache-dir --only-binary=Pillow -r /tmp/requirements-image.txt ; fi \
 && rm -rf /var/lib/apt/lists/* /tmp/requirements-image.txt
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
# Test the actual Python runtime as the worker user before producing a deployable image.
RUN python3 assets-worker/check_image_codecs.py
ENTRYPOINT ["node", "assets-worker/cli.js"]
CMD ["doctor"]
