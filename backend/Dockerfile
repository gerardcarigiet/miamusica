FROM python:3.11-slim

# Install system dependencies (FFmpeg, Chromaprint, curl for healthcheck, gosu for safe privilege drop)
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    libchromaprint-tools \
    gcc \
    python3-dev \
    curl \
    gosu \
    postgresql-client \
    && rm -rf /var/lib/apt/lists/*

# Create dedicated non-root application user
RUN groupadd --system --gid 1001 appuser && \
    useradd --system --uid 1001 --gid appuser --create-home appuser

WORKDIR /app

# Copy python dependencies list
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy application source code, Alembic migrations & entrypoint
COPY app ./app
COPY alembic.ini .
COPY alembic ./alembic
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh && \
    chown -R appuser:appuser /app

# Set environment variables
ENV PYTHONUNBUFFERED=1
ENV DOCKER_ENV=1
ENV STORAGE_DIR=/storage

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8000/api/health || exit 1

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
