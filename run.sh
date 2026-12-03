#!/usr/bin/env bash
set -e
python3.12 -m venv .venv312
. .venv312/bin/activate
python -m pip install -r backend/requirements.txt
python -m uvicorn crowdshield.main:app --app-dir backend --host 127.0.0.1 --port 8001 &
npm install
npm run dev -- --port 5174 --strictPort
