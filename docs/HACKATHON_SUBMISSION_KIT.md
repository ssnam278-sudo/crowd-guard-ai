# CrowdGuard AI — Hackathon Submission Kit

**Tagline:** *Predict Before. Prevent Early. Protect Everyone.*

---

## 1. Refined Problem Statement
Mass gatherings at religious sites, concerts, stadiums, transit hubs, and rallies frequently face dangerous overcrowding and bottlenecks. Traditional crowd-management workflows are predominantly reactive—responding only after congestion has already built up near entry gates, narrow passages, or stage fronts. CrowdGuard AI shifts the paradigm from reactive response to **proactive pre-event readiness planning** combined with **real-time computer-vision monitoring** and **human-in-the-loop public safety advisories**.

## 2. Project Abstract
CrowdGuard AI is a full-stack public-safety decision-support platform built on two integrated pillars:
1. **Proactive Pre-Event Risk Intelligence:** Evaluates upcoming events across capacity utilisation, entry/exit gate throughput, narrow passages, weather, traffic, staffing, and nearby simultaneous events to produce an explainable 0–100 Pre-Event Readiness Risk Index, a What-If Scenario Simulator, and an interactive OpenStreetMap Regional Risk Radar.
2. **Real-Time Crowd Density & Flow Monitoring:** Processes live webcam streams, uploaded videos, or clearly labelled simulation scenarios using Ultralytics YOLO11n person detection, ByteTrack temporary session tracking, Farneback optical-flow movement analysis, and polygon zone state machines—without facial recognition or demographic profiling.

## 3. Innovation & Major Differentiators
- **Two-Stage Lifecycle (Before + During + After):** Combines pre-event readiness scoring with live CV monitoring and post-event learnings.
- **Explainable Risk Scoring:** Every risk index breaks down exact point contributions, missing-data assumptions, and confidence.
- **What-If Simulator:** Organisers test how adding gates, increasing trained staff, or capping attendance reduces readiness risk before the event.
- **Optical-Flow Movement Intelligence:** Goes beyond static counts by measuring mean crowd motion speed and directional turbulence.
- **Responsible AI & Human-in-the-Loop Advisories:** Bilingual (English + Hindi) calm public advisories remain in `draft` until explicitly approved by an authorised human operator.

## 4. Technical Architecture

```mermaid
flowchart LR
    UI["React + TypeScript + Vite Dashboard\n(Leaflet Map, Recharts, Canvas Overlay)"]
    API["FastAPI REST + WebSocket Server"]
    RISK["Explainable Risk Engine\n(Weighted Decision-Support)"]
    CV["CV Engine\n(YOLO11n + ByteTrack + Optical Flow)"]
    SIM["Demo Scenario Simulator\n(Explicitly Tagged DEMO DATA)"]
    ADV["Bilingual Advisory Engine\n(English + Hindi, Human-Approved)"]
    DB["SQLite (PostgreSQL-ready Schema)"]

    UI <-->|REST / JSON| API
    UI <-->|WebSocket Frames| API
    API --> RISK
    API --> CV
    API --> SIM
    API --> ADV
    API <--> DB
```

## 5. AI/ML Methodology (Technically Honest)
- **Person Detection & Temporary Tracking:** Ultralytics `yolo11n.pt` (COCO class `0: person`) paired with `bytetrack.yaml` for short-term session-scoped track IDs (`Person #1`, `Person #2`). Track IDs are temporary and never linked to real-world identities.
- **Crowd Movement Analysis:** OpenCV Farneback dense optical flow (`cv2.calcOpticalFlowFarneback`) computes mean motion magnitude and circular directional variance (`turbulence`).
- **Pre-Event Risk Index:** Configurable weighted heuristic model (NOT a trained stampede-prediction ML model). Explicitly reports missing fields and confidence.

## 6. Social Impact, Feasibility & Scalability
- **Social Impact:** Helps municipal authorities, campus fest teams, and event organisers spot gate bottlenecks and under-staffing days in advance, reducing overcrowding risk.
- **Feasibility:** Runs locally on standard laptops (CPU or CUDA) with zero paid API keys.
- **Scalability:** Modular FastAPI + SQLite architecture migrates cleanly to PostgreSQL and multi-worker RTSP/ONVIF edge nodes.

## 7. Suggested 10-Slide PPT Structure
1. **Title:** CrowdGuard AI — *Predict Before. Prevent Early. Protect Everyone.*
2. **The Problem:** Why reactive crowd monitoring is too late.
3. **Our Solution:** Two-pillar architecture (Pre-Event Readiness + Live CV Monitoring).
4. **Live Architecture Diagram:** React + FastAPI + YOLO11n + Optical Flow + Leaflet.
5. **Pre-Event Risk Intelligence:** Explainable 5-factor scoring & missing-data transparency.
6. **What-If Simulator & Regional Radar:** Testing interventions and watching multi-event hotspots.
7. **Live CV & Flow Detection:** YOLO11n + ByteTrack + Polygon Zone State Machine.
8. **Responsible AI & Privacy:** No facial recognition, human-approved English/Hindi advisories, audit trail.
9. **3-Scenario Live Demo:** Normal → Rising Congestion → Critical Pressure.
10. **Roadmap & Impact:** RTSP edge scaling, PostgreSQL migration, municipal deployment.

## 8. 2-Minute Product Demonstration Script
- **0:00–0:20 (Overview):** Show the Overview Dashboard and explain the two-stage mission: *Before Event* readiness + *During Event* CV monitoring.
- **0:20–0:45 (Event Registration & What-If):** Open *Event Management*, inspect the Lucknow Concert's explainable risk breakdown, then jump to *What-If Simulator* and increase Exit Gates & Staff to watch the risk score drop live.
- **0:45–1:05 (Regional Risk Radar):** Open *Regional Risk Radar* (OpenStreetMap), show high-risk venues, transit hubs, emergency hospitals, and activate a monitoring watch.
- **1:05–1:35 (Live Crowd Monitor):** Switch to *Simulation Mode* (`DEMO DATA`), toggle *Normal → Rising → Critical* to show zone density bars, optical-flow turbulence, and alerts; then show *Real CV* tab (Live Webcam / Upload Video).
- **1:35–2:00 (Alerts, Advisories & Reports):** Acknowledge an alert in *Alert Management*, approve a bilingual English/Hindi advisory in *Prevention & Advisories*, and show *Event Reports* + CSV export.

## 9. Likely Judges' Questions & Honest Answers
- **Q: Can your AI actually predict a stampede?**
  - *A:* No system can scientifically predict a stampede with certainty. CrowdGuard AI computes an explainable pre-event readiness index and detects sustained zone congestion + unusual optical-flow turbulence as a decision-support tool for trained human operators.
- **Q: What if there is no GPU or internet at the venue?**
  - *A:* `yolo11n.pt` runs on CPU out of the box, weights are cached locally, and no paid cloud APIs are required.
- **Q: How do you protect citizen privacy?**
  - *A:* Zero facial recognition, zero demographic classification, zero cross-camera tracking, and raw webcam video is never stored—only aggregate zone counts and incident snapshots.
