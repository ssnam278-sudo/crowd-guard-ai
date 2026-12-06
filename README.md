# CrowdGuard AI

CrowdGuard AI connects pre-event readiness planning with live congestion monitoring, explainable alerts, and measurable operator response.

**Plan → Monitor → Explain → Alert → Respond → Review**

**Predict Before. Prevent Early. Protect Everyone.**

CrowdGuard AI is a full-stack public-safety decision-support platform combining **Proactive Pre-Event Risk Intelligence** (explainable readiness scoring, What-If scenario simulation, and an OpenStreetMap Regional Risk Radar) with **Real-Time Crowd Density & Flow Monitoring** (Ultralytics YOLO11n person detection, ByteTrack temporary tracking, Farneback optical-flow movement analysis, and polygon zone alerts).

> **Responsible AI Notice:** CrowdGuard AI is a decision-support tool. It does **not** scientifically predict stampedes, replace trained crowd-management personnel, use facial recognition, or automatically issue evacuation commands. All simulated demo values are explicitly tagged `DEMO DATA`.

---

## Tech Stack
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, Recharts, Leaflet (OpenStreetMap)
- **Backend:** Python 3.12, FastAPI, WebSockets, SQLite (PostgreSQL-ready schema)
- **AI / CV:** Ultralytics YOLO11n (`yolo11n.pt`), ByteTrack, OpenCV (Farneback Optical Flow), NumPy

---

## Quick Start (Windows PowerShell)

For the 90-second presentation, setup, notification configuration, limitations, and judge Q&A, see [docs/JUDGE_DEMO.md](docs/JUDGE_DEMO.md).

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\run.ps1
```

Or run backend and frontend separately:

```powershell
# Terminal 1: Backend (http://127.0.0.1:8001)
.\.venv312\Scripts\python.exe -m uvicorn crowdshield.main:app --app-dir backend --host 127.0.0.1 --port 8001

# Terminal 2: Frontend (http://localhost:5174)
npm.cmd install
npm.cmd run dev -- --port 5174 --strictPort
```

---

## Database Schema (SQLite → PostgreSQL-ready)
Defined in `backend/crowdshield/db.py`:
- `events`: Pre-event registrations, venue infrastructure, weather/traffic, explainable risk breakdown, recommendations.
- `radar_watches`: Geographical monitoring watches (`lat`, `lng`, `radius_km`, time window).
- `zones`: Normalized polygon zones per camera/video source with warning/alert/duration/recovery thresholds.
- `alerts`: Sustained congestion incidents with `data_source` (`REAL CV` vs `DEMO DATA`), `confidence`, `explanation`, `recommended_action`, `acknowledged`, `resolved`, and evidence snapshot.
- `advisories`: Bilingual (English & Hindi) public safety messages with `draft` → `approved` → `published` workflow.
- `audit_logs`: Operator accountability trail.
- `density_history` & `settings`: Time-series crowd density records and platform configuration.

---

## Key API Endpoints
- `GET /api/status` — Backend & YOLO11n model readiness
- `GET /api/overview` — Command-centre KPIs and recent audit activity
- `GET/POST /api/events`, `POST /api/events/{id}/monitor`, `DELETE /api/events/{id}`
- `POST /api/risk/simulate` — What-If pre-event risk evaluation
- `GET /api/radar`, `POST /api/radar/watch`, `DELETE /api/radar/watch/{id}`
- `POST /api/demo/scenario/{normal|rising|critical}`, `GET /api/demo/tick`
- `POST /api/upload`, `GET/PUT /api/zones`, `WS /ws/frames`
- `GET /api/alerts`, `POST /api/alerts/{id}/acknowledge`, `POST /api/alerts/{id}/resolve`, `GET /api/alerts.csv`
- `GET /api/advisories`, `POST /api/advisories/generate`, `POST /api/advisories/{id}/approve`, `POST /api/advisories/{id}/publish`
- `GET /api/reports/{event_id}`, `GET /api/audit-logs`, `GET/PUT /api/settings`

---

## Testing
```powershell
$env:PYTHONPATH='backend'
.\.venv312\Scripts\python.exe -m pytest backend\tests -q
```
Frontend production build:
```powershell
npm.cmd run build
```

---

## Deployment
- **Docker (Backend):** `docker compose up --build` (exposes port `8001`, persists `./data`).
- **Frontend (Vercel):** Deploy `dist/` from `npm run build` and point `/api` & `/ws` rewrites to your hosted FastAPI URL (Render/Railway/EC2).

---

## Known Limitations & Future Scope
- Pre-event risk scoring is a transparent weighted heuristic, not a calibrated epidemiological or physics-based crowd-dynamics simulator.
- Local SQLite and single-process YOLO inference are designed for single-node demos; multi-camera RTSP ingestion scales via worker queues and PostgreSQL.
- See `docs/HACKATHON_SUBMISSION_KIT.md` for the 10-slide PPT outline, 2-minute demo script, and judges' Q&A.
