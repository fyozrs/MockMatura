# Node (Express server) + Python (main.py, called by the server for each prompt)
FROM node:24-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv \
 && rm -rf /var/lib/apt/lists/*

# Python packages in a venv; its python3 comes first on PATH, so server.js finds it
RUN python3 -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
RUN pip install --no-cache-dir openai python-dotenv numpy

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

ENV NODE_ENV=production PORT=3000 PYTHONIOENCODING=utf-8
EXPOSE 3000
CMD ["node", "server.js"]
