FROM python:3.12-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

COPY backend backend

ENV CROWDSHIELD_DATA_DIR=/app/data
EXPOSE 8001

CMD ["uvicorn", "crowdshield.main:app", "--app-dir", "backend", "--host", "0.0.0.0", "--port", "8001"]
