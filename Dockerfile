# ---- Stage 1: install Node packages ----
# The full image has make, g++ and python3, which better-sqlite3 needs to compile
# when no prebuilt binary exists for this Node version.
FROM node:24-bookworm AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

# ---- Stage 2: the image that runs ----
# Node (Express server in backend/) + Python (backend/ai/*.py, called by the server)
FROM node:24-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv \
 && rm -rf /var/lib/apt/lists/*

# Python packages in a venv; its python3 comes first on PATH, so server.js finds it
RUN python3 -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
RUN pip install --no-cache-dir openai python-dotenv numpy

WORKDIR /app

# Compiled node_modules from stage 1 (same Node version and Debian release, so the binary fits)
COPY --from=deps /app/node_modules ./node_modules
COPY . .

ENV NODE_ENV=production PORT=3000 PYTHONIOENCODING=utf-8
EXPOSE 3000
CMD ["node", "backend/server.js"]
