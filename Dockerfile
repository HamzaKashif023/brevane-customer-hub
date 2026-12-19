# One container for Hugging Face Spaces: React build served by FastAPI, plus the Brévane dataset.
FROM node:22-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM python:3.13-slim
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*
# Synthetic case dataset from the organizers' public repo, pinned to the version we built against.
ARG CASE_COMMIT=c15718258f037136489e2aea5a8225390ad3687d
RUN git clone https://github.com/abhinxx/kaoly-hackathon-2026 /case && git -C /case checkout ${CASE_COMMIT}
WORKDIR /app
COPY api/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY api/app ./app
COPY --from=web /web/dist ./web_dist
ENV BREVANE_DATA_DIR=/case/data \
    WEB_DIST_DIR=/app/web_dist \
    PORT=7860
# HF Spaces runs as user 1000
RUN useradd -m -u 1000 user && chown -R user /app
USER user
EXPOSE 7860
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]
