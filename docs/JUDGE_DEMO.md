# CrowdGuard AI: 90-second judge demonstration

## Setup

Use Python 3.12 and Node 20+. On Windows run `./run.ps1` from the repository root, then open `http://localhost:5174`. If port 5174 is occupied, open the existing server instead of starting another. The backend runs on port 8001. Create or select a registered event before real monitoring. Set polygon zones on the chosen camera or video source.

Telegram uses **server environment variables** only. Copy the names in `.env.example` into the shell that starts FastAPI; `run.ps1` does not automatically load a `.env` file. Keep the token out of the browser and Git. Set `TELEGRAM_ENABLED=true` with `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`, then use Settings → Send test notification and check the resulting delivery status. `TELEGRAM_DEMO_ENABLED` and `TELEGRAM_RECORDED_ENABLED` default to false. Enable either explicitly only for a presentation, and keep its source label visible. No real Telegram delivery is verified until a configured test reaches `sent`.

Use your own or properly licensed local crowd footage. The repository does not ship demonstration footage. Allow browser camera access only if you intend to use the webcam. **Enable sound** in Incidents with a click before the demo. The role switcher is for demonstration; client supplied role headers are not production authentication.

## Script

| Time | Action | Say |
| --- | --- | --- |
| 0–12 s | Select the prepared event in Planning | “This is the venue’s baseline readiness score, based on capacity, exits, staff, and other declared inputs.” |
| 12–24 s | Change one supported input in What-If | “The new score is a planning estimate. It shows which input changed the heuristic; it is not a stampede probability.” |
| 24–38 s | Open Live Monitoring, select the same event and a local video | “The video is processed locally. Person boxes and IDs are temporary detections and tracks.” |
| 38–52 s | Show a saved zone and run analysis | “The configured zone threshold must be exceeded for the full duration before an incident is created.” |
| 52–67 s | Open the incident explanation | “Here are the observed count, limit, sustained time, movement proxy, and evidence. Sound and Telegram are separate operator channels.” |
| 67–79 s | Acknowledge with a note | “Acknowledgement records the response time; it does not mark the crowd safe.” |
| 79–90 s | Show recovery or manual resolution, then report | “The timeline distinguishes observed recovery from a manual close, and the report is scoped to this event.” |

If camera or model infrastructure is unavailable, switch explicitly to **DEMO DATA**. Describe the simulation as a deterministic workflow demonstration. Never present its values as CV detections or send its notifications without enabling the demo flag.

## Architecture

React sends selected-event video frames over a WebSocket to FastAPI. YOLO11n detects people; ByteTrack assigns temporary IDs. OpenCV estimates movement. Normalized polygons count detections by zone. A sustained-threshold state machine creates one incident, records evidence, and waits for observed recovery. SQLite stores events, zones, alerts, audit logs, reports, and a notification outbox. A background worker sends queued Telegram messages through the official Bot API; delivery failures do not stop inference. The browser owns sound activation and alarm playback. Public advisories retain human approval.

## Likely judge questions

1. **Does it predict a stampede?** No. Readiness is a heuristic planning score. Live alerts are threshold crossings from imperfect visual observations.
2. **Can it count everyone in a dense crowd?** No. Occlusion, distance, camera angle, and small-object detection cause misses. The count is a decision-support estimate.
3. **Do tracking IDs identify individuals?** No. They are temporary session IDs, without face recognition or cross-camera identity.
4. **Does Telegram prove an operator received the alert?** No. A `sent` record proves Telegram accepted the Bot API request, not that a person read it. `pending` and `failed` are shown separately.
5. **What happens if the model, network, or sound fails?** Real monitoring reports its error; the simulation stays separately labelled. Telegram retries from SQLite; visual incidents remain available even if sound is muted or blocked.

## Limits and next steps

This is a single-node local demonstration. YOLO11n can miss heavily occluded people, optical flow is a movement proxy, and recorded-video timestamps are not wall-clock emergency times. No licensed crowd clip is bundled. Telegram evidence-photo delivery is not implemented; notifications are text only. Sound has not been automatically browser-tested on every platform. The current role headers are a demo control, not secure authentication.

Next: validate on consented venue footage with annotated counts, tune zone thresholds per camera, measure false alerts and latency, add authenticated operators, add delivery observability and optional evidence photos, then test multi-camera processing and recovery under load.
