"""CrowdGuard AI FastAPI Backend — Pre-Event Risk Intelligence + Real-Time CV Monitoring."""
import asyncio
import base64
import csv
import io
import json
import os
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from threading import Lock
from typing import Any, Dict, List, Optional

import cv2
import numpy as np
from fastapi import FastAPI, File, Header, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field

from .advisory_engine import generate_bilingual_advisory
from .db import DATA, ROOT, SNAP_DIR, get_db, init_db, log_audit
from .logic import ZoneMonitor, compute_optical_flow_metrics, point_in_polygon, valid_polygon, valid_thresholds
from .notifications import enqueue as enqueue_notification, status as telegram_status, worker as telegram_worker
from .risk_engine import evaluate_event_risk
from .simulator import SCENARIO_META, simulator

_raw_model = os.getenv('CROWDSHIELD_MODEL', 'yolo11n.pt')
MODEL_NAME = str((ROOT / _raw_model) if not Path(_raw_model).is_absolute() and (ROOT / _raw_model).is_file() else _raw_model)
UPLOAD_LIMIT = int(os.getenv('CROWDSHIELD_UPLOAD_LIMIT_MB', '250')) * 1024 * 1024
ALLOWED_ORIGINS = [
    o.strip()
    for o in os.getenv(
        'CROWDSHIELD_CORS_ORIGINS',
        'http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174',
    ).split(',')
    if o.strip()
]

VALID_ROLES = {'Admin', 'Control Room Operator', 'Event Organiser', 'Viewer / Judge'}

model = None
model_error: Optional[str] = None
model_lock = Lock()
inference_lock = asyncio.Semaphore(1)
sessions: Dict[str, Dict[str, Any]] = {}
active_demo_event_id: Optional[str] = None


# ---------------------------------------------------------------------------
# Pydantic Validation Schemas (prevents 500 errors on bad client payloads)
# ---------------------------------------------------------------------------

class RiskInput(BaseModel):
    event_type: str = 'concert'
    expected_attendance: Optional[int] = Field(default=None, ge=0, le=10000000)
    safe_capacity: Optional[int] = Field(default=None, ge=0, le=10000000)
    entry_gates: Optional[int] = Field(default=None, ge=0, le=500)
    exit_gates: Optional[int] = Field(default=None, ge=0, le=500)
    narrow_passages: Optional[int] = Field(default=0, ge=0, le=500)
    trained_staff: Optional[int] = Field(default=None, ge=0, le=100000)
    medical_facilities: Optional[int] = Field(default=0, ge=0, le=500)
    emergency_services_nearby: Optional[int] = Field(default=1, ge=0, le=1)
    weather: str = 'moderate'
    traffic: str = 'moderate'
    simultaneous_events: Optional[int] = Field(default=0, ge=0, le=100)
    historical_incidents: Optional[int] = Field(default=0, ge=0, le=100)


class EventCreateRequest(RiskInput):
    name: str = Field(..., min_length=1, max_length=120)
    city: str = Field(..., min_length=1, max_length=80)
    venue: str = Field(..., min_length=1, max_length=120)
    lat: float = Field(default=26.8467, ge=-90, le=90)
    lng: float = Field(default=80.9462, ge=-180, le=180)
    event_date: str = Field(default='2026-12-15 18:00', max_length=40)
    duration_hours: float = Field(default=4.0, gt=0, le=720)
    status: str = Field(default='upcoming', max_length=20)


class MonitorToggleRequest(BaseModel):
    enabled: bool = True


class IncidentActionRequest(BaseModel):
    note: str = Field(default='', max_length=500)


class RadarWatchRequest(BaseModel):
    title: str = Field(default='Enhanced Monitoring Watch', min_length=1, max_length=120)
    city: str = Field(default='Lucknow', min_length=1, max_length=80)
    lat: float = Field(default=26.8467, ge=-90, le=90)
    lng: float = Field(default=80.9462, ge=-180, le=180)
    radius_km: float = Field(default=3.5, gt=0.1, le=100)
    start_window: str = Field(default='2026-12-12 16:00', max_length=40)
    end_window: str = Field(default='2026-12-12 23:59', max_length=40)
    reason: str = Field(default='Elevated regional crowd density forecast', max_length=300)


class AdvisoryGenerateRequest(BaseModel):
    event_id: str = ''
    event_name: str = Field(default='Public Venue', max_length=120)
    zone_name: str = Field(default='Main Concourse', max_length=80)
    severity: str = Field(default='warning', max_length=20)


def load_model():
    global model, model_error
    if model is None and model_error is None:
        try:
            from ultralytics import YOLO
            model = YOLO(MODEL_NAME)
        except Exception as e:
            model_error = str(e)
    return model


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    asyncio.get_running_loop().run_in_executor(None, load_model)
    notification_task = asyncio.create_task(telegram_worker())
    try:
        yield
    finally:
        notification_task.cancel()
        try:
            await notification_task
        except asyncio.CancelledError:
            pass


app = FastAPI(title='CrowdGuard AI', version='2.1.0', lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allow_headers=['*'],
)


def _actor(x_operator_name: Optional[str], x_operator_role: Optional[str]):
    role = (x_operator_role or 'Control Room Operator').strip()
    if role not in VALID_ROLES:
        raise HTTPException(403, f'Unrecognised operator role: {role}')
    return (x_operator_name or 'Control Room Operator')[:60], role


def _require_role(role: str, allowed: set[str], action_label: str) -> None:
    if role not in allowed:
        raise HTTPException(
            403,
            f'Role "{role}" is not permitted to {action_label}. Allowed roles: {", ".join(sorted(allowed))}.',
        )


@app.get('/api/status')
async def status():
    return {
        'model': 'ready' if model else 'error' if model_error else 'loading',
        'error': model_error,
        'device': 'cuda-if-available',
        'platform': 'CrowdGuard AI',
    }


@app.get('/api/overview')
async def overview():
    with get_db() as c:
        events = [dict(r) for r in c.execute('SELECT * FROM events ORDER BY risk_score DESC').fetchall()]
        active_alerts = c.execute('SELECT COUNT(*) FROM alerts WHERE resolved=0').fetchone()[0]
        total_alerts = c.execute('SELECT COUNT(*) FROM alerts').fetchone()[0]
        watches = c.execute('SELECT COUNT(*) FROM radar_watches WHERE active=1').fetchone()[0]
        zones_count = c.execute('SELECT COUNT(*) FROM zones').fetchone()[0]
        advisories_pending = c.execute("SELECT COUNT(*) FROM advisories WHERE status='draft'").fetchone()[0]
        recent_audit = [dict(r) for r in c.execute('SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 8').fetchall()]

    high_readiness = sum(1 for e in events if e['risk_score'] >= 60)
    enhanced_active = sum(1 for e in events if e['enhanced_monitoring'])
    return {
        'total_events': len(events),
        'high_readiness_events': high_readiness,
        'enhanced_monitoring_events': enhanced_active,
        'active_monitoring_zones': zones_count,
        'active_alerts': active_alerts,
        'total_alerts': total_alerts,
        'active_radar_watches': watches,
        'pending_advisories': advisories_pending,
        'top_events': [
            {
                'id': e['id'],
                'name': e['name'],
                'city': e['city'],
                'venue': e['venue'],
                'event_date': e['event_date'],
                'risk_score': e['risk_score'],
                'risk_category': e['risk_category'],
                'enhanced_monitoring': bool(e['enhanced_monitoring']),
                'status': e['status'],
                'data_source': e['data_source'],
            }
            for e in events[:5]
        ],
        'recent_activity': recent_audit,
    }


# ---------------------------------------------------------------------------
# Pre-Event Management & Explainable Risk Engine
# ---------------------------------------------------------------------------

def _parse_event_row(r) -> Dict[str, Any]:
    d = dict(r)
    for k in ('risk_breakdown', 'recommendations', 'missing_fields'):
        try:
            d[k] = json.loads(d[k]) if d[k] else ([] if k != 'risk_breakdown' else {})
        except Exception:
            d[k] = [] if k != 'risk_breakdown' else {}
    return d


@app.get('/api/events')
async def list_events():
    with get_db() as c:
        rows = c.execute('SELECT * FROM events ORDER BY created_at DESC').fetchall()
    return [_parse_event_row(r) for r in rows]


@app.post('/api/events')
async def create_event(
    payload: EventCreateRequest,
    x_operator_name: Optional[str] = Header(default=None),
    x_operator_role: Optional[str] = Header(default=None),
):
    actor, role = _actor(x_operator_name, x_operator_role)
    _require_role(role, {'Admin', 'Control Room Operator', 'Event Organiser'}, 'register events')

    data = payload.model_dump()
    name = data['name'].strip()
    city = data['city'].strip()
    venue = data['venue'].strip()
    if not name or not city or not venue:
        raise HTTPException(400, 'Event name, city, and venue are required.')

    try:
        assessment = evaluate_event_risk(data)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    eid = uuid.uuid4().hex[:12]
    now = time.time()
    with get_db() as c:
        c.execute(
            '''INSERT INTO events (
                id, name, event_type, city, venue, lat, lng, event_date, duration_hours,
                expected_attendance, safe_capacity, entry_gates, exit_gates, narrow_passages,
                trained_staff, medical_facilities, emergency_services_nearby, weather, traffic,
                simultaneous_events, historical_incidents, risk_score, risk_category,
                data_confidence, risk_breakdown, recommendations, missing_fields,
                enhanced_monitoring, status, data_source, created_at
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)''',
            (
                eid,
                name,
                data['event_type'],
                city,
                venue,
                data['lat'],
                data['lng'],
                data['event_date'],
                data['duration_hours'],
                data['expected_attendance'] if data['expected_attendance'] is not None else 0,
                data['safe_capacity'] if data['safe_capacity'] is not None else 0,
                data['entry_gates'] if data['entry_gates'] is not None else 0,
                data['exit_gates'] if data['exit_gates'] is not None else 0,
                data['narrow_passages'] or 0,
                data['trained_staff'] if data['trained_staff'] is not None else 0,
                data['medical_facilities'] or 0,
                data['emergency_services_nearby'] if data['emergency_services_nearby'] is not None else 1,
                data['weather'],
                data['traffic'],
                data['simultaneous_events'] or 0,
                data['historical_incidents'] or 0,
                assessment['score'],
                assessment['category'],
                assessment['confidence'],
                json.dumps(assessment['factors']),
                json.dumps(assessment['recommendations']),
                json.dumps(assessment['missing_fields']),
                1 if assessment['score'] >= 70 else 0,
                data['status'],
                'OPERATOR ENTRY',
                now,
            ),
        )
        log_audit(c, actor, role, 'CREATE_EVENT', name, f"Risk {assessment['score']} ({assessment['category']})")
        row = c.execute('SELECT * FROM events WHERE id=?', (eid,)).fetchone()
    return _parse_event_row(row)


@app.post('/api/events/{event_id}/monitor')
async def toggle_event_monitoring(
    event_id: str,
    payload: MonitorToggleRequest,
    x_operator_name: Optional[str] = Header(default=None),
    x_operator_role: Optional[str] = Header(default=None),
):
    actor, role = _actor(x_operator_name, x_operator_role)
    _require_role(role, {'Admin', 'Control Room Operator', 'Event Organiser'}, 'toggle enhanced monitoring')
    enabled = 1 if payload.enabled else 0
    with get_db() as c:
        row = c.execute('SELECT name FROM events WHERE id=?', (event_id,)).fetchone()
        if not row:
            raise HTTPException(404, 'Event not found')
        c.execute('UPDATE events SET enhanced_monitoring=? WHERE id=?', (enabled, event_id))
        log_audit(c, actor, role, 'TOGGLE_ENHANCED_MONITORING', row['name'], f'Enhanced monitoring set to {bool(enabled)}')
    return {'id': event_id, 'enhanced_monitoring': bool(enabled)}


@app.delete('/api/events/{event_id}')
async def delete_event(
    event_id: str,
    x_operator_name: Optional[str] = Header(default=None),
    x_operator_role: Optional[str] = Header(default=None),
):
    actor, role = _actor(x_operator_name, x_operator_role)
    _require_role(role, {'Admin', 'Control Room Operator'}, 'delete events')
    with get_db() as c:
        row = c.execute('SELECT name FROM events WHERE id=?', (event_id,)).fetchone()
        if not row:
            raise HTTPException(404, 'Event not found')
        c.execute('DELETE FROM events WHERE id=?', (event_id,))
        log_audit(c, actor, role, 'DELETE_EVENT', row['name'], '')
    return {'deleted': True}


@app.post('/api/risk/evaluate')
@app.post('/api/risk/simulate')
async def simulate_risk(payload: RiskInput):
    try:
        return evaluate_event_risk(payload.model_dump())
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


# ---------------------------------------------------------------------------
# Regional Crowd-Safety Radar (Map Data + Monitoring Watches)
# ---------------------------------------------------------------------------

TRANSPORT_HOTSPOTS = [
    {'id': 'tr-lucknow', 'name': 'Charbagh Railway & Metro Hub', 'city': 'Lucknow', 'lat': 26.8318, 'lng': 80.9212, 'type': 'transit', 'source': 'SYNTHETIC DEMO'},
    {'id': 'tr-varanasi', 'name': 'Varanasi Junction Rail Terminal', 'city': 'Varanasi', 'lat': 25.3267, 'lng': 82.9866, 'type': 'transit', 'source': 'SYNTHETIC DEMO'},
    {'id': 'tr-delhi', 'name': 'New Delhi Metro & Rail Interchange', 'city': 'New Delhi', 'lat': 28.6419, 'lng': 77.2217, 'type': 'transit', 'source': 'SYNTHETIC DEMO'},
    {'id': 'tr-mumbai', 'name': 'Churchgate Suburban Terminus', 'city': 'Mumbai', 'lat': 18.9352, 'lng': 72.8272, 'type': 'transit', 'source': 'SYNTHETIC DEMO'},
]

EMERGENCY_SERVICES = [
    {'id': 'em-lucknow', 'name': 'KGMU Trauma & Emergency Unit', 'city': 'Lucknow', 'lat': 26.8692, 'lng': 80.9163, 'type': 'medical', 'source': 'SYNTHETIC DEMO'},
    {'id': 'em-varanasi', 'name': 'BHU Trauma Centre & Control Post', 'city': 'Varanasi', 'lat': 25.2749, 'lng': 82.9998, 'type': 'medical', 'source': 'SYNTHETIC DEMO'},
    {'id': 'em-delhi', 'name': 'LNJP Emergency Medical Hub', 'city': 'New Delhi', 'lat': 28.6384, 'lng': 77.2389, 'type': 'medical', 'source': 'SYNTHETIC DEMO'},
    {'id': 'em-mumbai', 'name': 'GT Hospital Emergency Wing', 'city': 'Mumbai', 'lat': 18.9437, 'lng': 72.8319, 'type': 'medical', 'source': 'SYNTHETIC DEMO'},
]


@app.get('/api/radar')
async def get_radar():
    with get_db() as c:
        events = [_parse_event_row(r) for r in c.execute('SELECT * FROM events ORDER BY risk_score DESC').fetchall()]
        watches = [dict(r) for r in c.execute('SELECT * FROM radar_watches WHERE active=1 ORDER BY created_at DESC').fetchall()]
    return {
        'events': events,
        'watches': watches,
        'transport_hotspots': TRANSPORT_HOTSPOTS,
        'emergency_services': EMERGENCY_SERVICES,
    }


@app.post('/api/radar/watch')
async def create_radar_watch(
    payload: RadarWatchRequest,
    x_operator_name: Optional[str] = Header(default=None),
    x_operator_role: Optional[str] = Header(default=None),
):
    actor, role = _actor(x_operator_name, x_operator_role)
    _require_role(role, {'Admin', 'Control Room Operator', 'Event Organiser'}, 'activate regional radar watches')
    wid = uuid.uuid4().hex[:10]
    with get_db() as c:
        c.execute(
            'INSERT INTO radar_watches VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
            (
                wid, payload.title.strip(), payload.city.strip(), payload.lat, payload.lng,
                payload.radius_km, payload.start_window, payload.end_window, payload.reason,
                1, actor, time.time(),
            ),
        )
        log_audit(c, actor, role, 'ACTIVATE_RADAR_WATCH', payload.title, f'{payload.city} ({payload.radius_km} km)')
        row = c.execute('SELECT * FROM radar_watches WHERE id=?', (wid,)).fetchone()
    return dict(row)


@app.delete('/api/radar/watch/{watch_id}')
async def deactivate_radar_watch(
    watch_id: str,
    x_operator_name: Optional[str] = Header(default=None),
    x_operator_role: Optional[str] = Header(default=None),
):
    actor, role = _actor(x_operator_name, x_operator_role)
    _require_role(role, {'Admin', 'Control Room Operator'}, 'deactivate regional radar watches')
    with get_db() as c:
        c.execute('UPDATE radar_watches SET active=0 WHERE id=?', (watch_id,))
        log_audit(c, actor, role, 'DEACTIVATE_RADAR_WATCH', watch_id, '')
    return {'deactivated': True}


# ---------------------------------------------------------------------------
# Demo Scenarios (Explicitly Tagged DEMO DATA)
# ---------------------------------------------------------------------------

@app.get('/api/demo/scenarios')
async def list_scenarios():
    return {'active': simulator.active_scenario, 'scenarios': list(SCENARIO_META.values())}


@app.post('/api/demo/scenario/{name}')
async def activate_scenario(
    name: str,
    eventId: str = '',
    x_operator_name: Optional[str] = Header(default=None),
    x_operator_role: Optional[str] = Header(default=None),
):
    if name not in SCENARIO_META:
        raise HTTPException(404, 'Unknown demo scenario')
    result = simulator.set_scenario(name)
    meta = SCENARIO_META[name]
    created_demo_ids = []
    global active_demo_event_id
    active_demo_event_id = eventId or meta['event_id']
    with get_db() as c:
        if not c.execute('SELECT 1 FROM events WHERE id=?', (active_demo_event_id,)).fetchone():
            raise HTTPException(404, 'Selected demo event not found')
    actor, role = _actor(x_operator_name, x_operator_role)
    with get_db() as c:
        log_audit(c, actor, role, 'ACTIVATE_DEMO_SCENARIO', meta['label'], 'DEMO DATA simulation mode')
        for al in result['alerts']:
            demo_alert_id = f"{al['id']}:{active_demo_event_id}"
            existing = c.execute('SELECT id FROM alerts WHERE id=? AND resolved=0', (demo_alert_id,)).fetchone()
            if not existing:
                c.execute(
                    '''INSERT OR REPLACE INTO alerts (
                        id, event_id, zone, zone_name, source, data_source, confidence, severity,
                        explanation, recommended_action, activated, occupancy, peak, config,
                        acknowledged, resolved
                    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,0)''',
                    (
                        demo_alert_id, active_demo_event_id, al['zone'], al['zone_name'], f'demo:{name}', 'DEMO DATA',
                        0.0, al['severity'], al['explanation'], al['recommended_action'],
                        time.time(), al['occupancy'], al['occupancy'], json.dumps({'mode': 'demo'}),
                    ),
                )
                created_demo_ids.append(demo_alert_id)
    for incident_id in created_demo_ids:
        try:
            enqueue_notification(incident_id, 'detected')
        except Exception:
            pass
    return result


@app.get('/api/demo/tick')
async def demo_tick():
    result = simulator.step()
    event_id = active_demo_event_id or SCENARIO_META[simulator.active_scenario]['event_id']
    with get_db() as c:
        for zone in result['zones']:
            c.execute('INSERT INTO density_history(id,event_id,source,zone_name,occupancy,density_ratio,flow_score,data_source,timestamp) VALUES(?,?,?,?,?,?,?,?,?)',
                      (uuid.uuid4().hex, event_id, f'demo:{simulator.active_scenario}', zone['name'], zone['count'], zone['density_pct'] / 100, zone['turbulence'], 'DEMO DATA', time.time()))
    return result


@app.post('/api/demo/reset')
async def reset_demo(
    x_operator_name: Optional[str] = Header(default=None),
    x_operator_role: Optional[str] = Header(default=None),
):
    actor, role = _actor(x_operator_name, x_operator_role)
    _require_role(role, {'Admin', 'Control Room Operator'}, 'reset demo data')
    with get_db() as c:
        c.execute("DELETE FROM notification_outbox WHERE incident_id IN (SELECT id FROM alerts WHERE data_source='DEMO DATA')")
        c.execute("DELETE FROM alerts WHERE data_source='DEMO DATA'")
        c.execute("DELETE FROM density_history WHERE data_source='DEMO DATA'")
        log_audit(c, actor, role, 'RESET_DEMO_DATA', '', 'Only DEMO DATA records removed')
    simulator.set_scenario('normal')
    global active_demo_event_id
    active_demo_event_id = None
    return {'reset': True}


# ---------------------------------------------------------------------------
# Video Upload, Zones, Alerts & Real-Time CV Inference
# ---------------------------------------------------------------------------

@app.post('/api/upload')
async def upload(file: UploadFile = File(...)):
    if Path(file.filename or '').suffix.lower() not in ('.mp4', '.mov', '.webm', '.avi', '.m4v'):
        raise HTTPException(400, 'Unsupported video type. Upload MP4, MOV, WebM, AVI, or M4V.')
    target = DATA / (uuid.uuid4().hex + '.mp4')
    size = 0
    try:
        with target.open('wb') as out:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > UPLOAD_LIMIT:
                    raise HTTPException(413, 'Video exceeds the 250 MB upload limit.')
                out.write(chunk)
    except Exception:
        target.unlink(missing_ok=True)
        raise
    cap = cv2.VideoCapture(str(target))
    if not cap.isOpened():
        target.unlink(missing_ok=True)
        raise HTTPException(400, 'Could not open this video. Try a browser-compatible MP4.')
    fps = cap.get(cv2.CAP_PROP_FPS) or 0
    frames = cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0
    duration = round(frames / fps, 2) if fps > 0 and frames > 0 else 0
    cap.release()
    return {'id': target.stem, 'url': f'/api/video/{target.stem}', 'size': size, 'duration': duration}


@app.get('/api/video/{video_id}')
async def video(video_id: str):
    p = DATA / (video_id + '.mp4')
    if not p.is_file() or p.parent != DATA:
        raise HTTPException(404, 'Video not found')
    return FileResponse(p, media_type='video/mp4')


@app.get('/api/snapshots/{name}')
async def snapshot(name: str):
    p = SNAP_DIR / Path(name).name
    if Path(name).name != name or not p.is_file():
        raise HTTPException(404, 'Snapshot not found')
    return FileResponse(p, media_type='image/jpeg')


@app.get('/api/zones')
async def zones(source: str):
    with get_db() as c:
        rows = c.execute('SELECT * FROM zones WHERE source=?', (source,)).fetchall()
    return [dict(r) | {'polygon': json.loads(r['polygon'])} for r in rows]


@app.put('/api/zones')
async def save_zones(
    payload: dict,
    x_operator_name: Optional[str] = Header(default=None),
    x_operator_role: Optional[str] = Header(default=None),
):
    actor, role = _actor(x_operator_name, x_operator_role)
    _require_role(role, {'Admin', 'Control Room Operator', 'Event Organiser'}, 'configure monitoring zones')
    source = str(payload.get('source', ''))
    zlist = payload.get('zones', [])
    if not source or len(source) > 120 or not isinstance(zlist, list) or len(zlist) > 30:
        raise HTTPException(400, 'Invalid source or zone list')
    with get_db() as c:
        c.execute('DELETE FROM zones WHERE source=?', (source,))
        for z in zlist:
            if not isinstance(z, dict) or not valid_polygon(z.get('polygon')):
                raise HTTPException(400, 'Zone polygons need three or more valid, non-crossing points in normalized coordinates.')
            try:
                w = int(z.get('warning', 3))
                a = int(z.get('alert', 4))
                d = float(z.get('duration', 5))
                r = float(z.get('recovery', 5))
                area_sqm = float(z.get('area_sqm', 0) or 0)
            except (TypeError, ValueError) as exc:
                raise HTTPException(400, 'Zone thresholds and area_sqm must be valid numbers.') from exc
            if not valid_thresholds(w, a, d, r) or area_sqm < 0 or area_sqm > 1000000:
                raise HTTPException(400, 'Thresholds must be positive, alert must exceed warning, and area_sqm must be >= 0.')
            c.execute(
                'INSERT INTO zones (id, source, name, polygon, warning, alert, duration, recovery, area_sqm) VALUES(?,?,?,?,?,?,?,?,?)',
                (z.get('id') or uuid.uuid4().hex, source, str(z.get('name', 'Zone'))[:80], json.dumps(z['polygon']), w, a, d, r, area_sqm),
            )
        log_audit(c, actor, role, 'SAVE_ZONES', source, f'{len(zlist)} zone(s)')
    return {'saved': len(zlist)}


@app.get('/api/alerts')
async def alerts():
    with get_db() as c:
        return [dict(x) for x in c.execute('SELECT * FROM alerts ORDER BY activated DESC LIMIT 500').fetchall()]


@app.get('/api/notifications/status')
async def notification_status():
    with get_db() as db:
        deliveries = [dict(row) for row in db.execute(
            'SELECT incident_id,event_id,kind,status,attempts,created,sent_at,last_error FROM notification_outbox ORDER BY created DESC LIMIT 30'
        )]
    return {**telegram_status(), 'deliveries': deliveries}


@app.post('/api/notifications/test')
async def test_notification(
    x_operator_name: Optional[str] = Header(default=None),
    x_operator_role: Optional[str] = Header(default=None),
):
    actor, role = _actor(x_operator_name, x_operator_role)
    _require_role(role, {'Admin', 'Control Room Operator'}, 'test Telegram delivery')
    cfg = telegram_status()
    if not cfg['configured'] or not cfg['enabled']:
        raise HTTPException(400, 'Telegram is not enabled and configured on the server')
    nid = uuid.uuid4().hex
    with get_db() as db:
        db.execute('INSERT INTO notification_outbox(id,dedupe_key,incident_id,event_id,kind,message,next_attempt,created) VALUES(?,?,?,?,?,?,?,?)',
                   (nid, nid, None, None, 'test', f'CrowdGuard AI test notification from {actor} — no incident', time.time(), time.time()))
    return {'queued': True, 'id': nid}


@app.post('/api/alerts/{alert_id}/acknowledge')
async def acknowledge(
    alert_id: str,
    payload: IncidentActionRequest = IncidentActionRequest(),
    x_operator_name: Optional[str] = Header(default=None),
    x_operator_role: Optional[str] = Header(default=None),
):
    actor, role = _actor(x_operator_name, x_operator_role)
    _require_role(role, {'Admin', 'Control Room Operator'}, 'acknowledge alerts')
    with get_db() as c:
        cur = c.execute(
            'UPDATE alerts SET acknowledged=1, acknowledged_by=?, acknowledged_at=?, operator_note=? WHERE id=? AND acknowledged=0',
            (actor, time.time(), payload.note.strip(), alert_id),
        )
        if not cur.rowcount:
            raise HTTPException(404, 'Alert not found')
        log_audit(c, actor, role, 'ACKNOWLEDGE_ALERT', alert_id, '')
    return {'acknowledged': True}


@app.post('/api/alerts/{alert_id}/resolve')
async def resolve_alert(
    alert_id: str,
    payload: IncidentActionRequest = IncidentActionRequest(),
    x_operator_name: Optional[str] = Header(default=None),
    x_operator_role: Optional[str] = Header(default=None),
):
    actor, role = _actor(x_operator_name, x_operator_role)
    _require_role(role, {'Admin', 'Control Room Operator'}, 'resolve alerts')
    with get_db() as c:
        cur = c.execute(
            "UPDATE alerts SET resolved=1, resolved_by=?, resolved_at=?, resolution_kind='manual', operator_note=CASE WHEN ?='' THEN operator_note ELSE ? END WHERE id=? AND resolved=0",
            (actor, time.time(), payload.note.strip(), payload.note.strip(), alert_id),
        )
        if not cur.rowcount:
            raise HTTPException(404, 'Alert not found')
        log_audit(c, actor, role, 'RESOLVE_ALERT', alert_id, '')
    return {'resolved': True}


@app.get('/api/alerts.csv')
async def export_alerts():
    with get_db() as c:
        rows = c.execute(
            'SELECT id,event_id,zone_name,source,data_source,severity,activated,media_time,occupancy,peak,acknowledged,acknowledged_by,resolved,resolved_by FROM alerts ORDER BY activated DESC'
        ).fetchall()
    s = io.StringIO()
    w = csv.writer(s)
    cols = rows[0].keys() if rows else [
        'id', 'event_id', 'zone_name', 'source', 'data_source', 'severity', 'activated',
        'media_time', 'occupancy', 'peak', 'acknowledged', 'acknowledged_by', 'resolved', 'resolved_by',
    ]
    w.writerow(cols)
    w.writerows([tuple(x) for x in rows])
    return Response(
        s.getvalue(),
        media_type='text/csv',
        headers={'Content-Disposition': 'attachment; filename=crowdguard-incidents.csv'},
    )


@app.delete('/api/sessions/{sid}')
async def delete_session(
    sid: str,
    x_operator_name: Optional[str] = Header(default=None),
    x_operator_role: Optional[str] = Header(default=None),
):
    actor, role = _actor(x_operator_name, x_operator_role)
    _require_role(role, {'Admin', 'Control Room Operator'}, 'delete monitoring sessions')
    with get_db() as c:
        if sid == 'null':
            sid_row = c.execute('SELECT id FROM sessions ORDER BY started DESC LIMIT 1').fetchone()
            sid = sid_row[0] if sid_row else sid
        sources = [r[0] for r in c.execute('SELECT source FROM sessions WHERE id=?', (sid,))]
        if not sources:
            raise HTTPException(404, 'Session not found')
        for source in sources:
            shots = [r[0] for r in c.execute('SELECT snapshot FROM alerts WHERE source=?', (source,))]
            c.execute('DELETE FROM alerts WHERE source=?', (source,))
            c.execute('DELETE FROM zones WHERE source=?', (source,))
            for shot in shots:
                if shot:
                    (SNAP_DIR / Path(shot).name).unlink(missing_ok=True)
            if source.startswith('video:') and source[6:].isalnum():
                (DATA / (source[6:] + '.mp4')).unlink(missing_ok=True)
        c.execute('DELETE FROM sessions WHERE id=?', (sid,))
        log_audit(c, actor, role, 'DELETE_SESSION', sid, '')
    return {'deleted': True}


# ---------------------------------------------------------------------------
# Public Safety Advisories (English + Hindi, Human-Approval Required)
# ---------------------------------------------------------------------------

@app.get('/api/advisories')
async def list_advisories():
    with get_db() as c:
        return [dict(r) for r in c.execute('SELECT * FROM advisories ORDER BY created_at DESC').fetchall()]


@app.post('/api/advisories/generate')
async def generate_advisory(
    payload: AdvisoryGenerateRequest,
    x_operator_name: Optional[str] = Header(default=None),
    x_operator_role: Optional[str] = Header(default=None),
):
    actor, role = _actor(x_operator_name, x_operator_role)
    _require_role(role, {'Admin', 'Control Room Operator', 'Event Organiser'}, 'generate advisory drafts')
    gen = generate_bilingual_advisory(payload.event_name, payload.zone_name, payload.severity)
    aid = uuid.uuid4().hex[:10]
    with get_db() as c:
        c.execute(
            'INSERT INTO advisories VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
            (
                aid, payload.event_id, payload.event_name, payload.zone_name, gen['severity'],
                gen['message_en'], gen['message_hi'], 'draft', actor, None, None, None, time.time(),
            ),
        )
        log_audit(c, actor, role, 'GENERATE_ADVISORY_DRAFT', payload.event_name, f'{payload.zone_name} ({payload.severity})')
        row = c.execute('SELECT * FROM advisories WHERE id=?', (aid,)).fetchone()
    return dict(row)


@app.post('/api/advisories/{adv_id}/approve')
async def approve_advisory(
    adv_id: str,
    x_operator_name: Optional[str] = Header(default=None),
    x_operator_role: Optional[str] = Header(default=None),
):
    actor, role = _actor(x_operator_name, x_operator_role)
    _require_role(role, {'Admin', 'Control Room Operator'}, 'approve public advisories')
    with get_db() as c:
        cur = c.execute(
            "UPDATE advisories SET status='approved', approved_by=?, approved_at=? WHERE id=?",
            (actor, time.time(), adv_id),
        )
        if not cur.rowcount:
            raise HTTPException(404, 'Advisory not found')
        log_audit(c, actor, role, 'APPROVE_ADVISORY', adv_id, '')
    return {'status': 'approved'}


@app.post('/api/advisories/{adv_id}/publish')
async def publish_advisory(
    adv_id: str,
    x_operator_name: Optional[str] = Header(default=None),
    x_operator_role: Optional[str] = Header(default=None),
):
    actor, role = _actor(x_operator_name, x_operator_role)
    _require_role(role, {'Admin', 'Control Room Operator'}, 'publish public advisories')
    with get_db() as c:
        row = c.execute('SELECT status FROM advisories WHERE id=?', (adv_id,)).fetchone()
        if not row:
            raise HTTPException(404, 'Advisory not found')
        if row['status'] != 'approved':
            raise HTTPException(400, 'Human operator approval is required before publishing an advisory.')
        c.execute("UPDATE advisories SET status='published', published_at=? WHERE id=?", (time.time(), adv_id))
        log_audit(c, actor, role, 'PUBLISH_ADVISORY', adv_id, '')
    return {'status': 'published'}


# ---------------------------------------------------------------------------
# Post-Event Reports (Strictly Scoped to Selected Event), Audit Logs & Settings
# ---------------------------------------------------------------------------

@app.get('/api/reports/{event_id}')
async def get_event_report(event_id: str):
    with get_db() as c:
        ev = c.execute('SELECT * FROM events WHERE id=?', (event_id,)).fetchone()
        if not ev:
            raise HTTPException(404, 'Event not found')
        event_data = _parse_event_row(ev)
        history = [
            dict(r)
            for r in c.execute(
                'SELECT * FROM density_history WHERE event_id=? ORDER BY timestamp ASC',
                (event_id,),
            ).fetchall()
        ]
        alerts_rows = [
            dict(r)
            for r in c.execute(
                'SELECT * FROM alerts WHERE event_id=? ORDER BY activated DESC LIMIT 100',
                (event_id,),
            ).fetchall()
        ]
        for alert in alerts_rows:
            delivery = c.execute('SELECT status,sent_at FROM notification_outbox WHERE incident_id=? ORDER BY created DESC LIMIT 1', (alert['id'],)).fetchone()
            alert['notification_status'] = delivery['status'] if delivery else 'not queued'
            alert['notification_sent_at'] = delivery['sent_at'] if delivery else None
            alert['seconds_to_acknowledge'] = round(alert['acknowledged_at'] - alert['activated'], 1) if alert['acknowledged_at'] else None

    peak_occ = max((h['occupancy'] for h in history), default=0)
    avg_occ = round(sum(h['occupancy'] for h in history) / len(history), 1) if history else 0.0
    congested = sorted({h['zone_name'] for h in history if h['density_ratio'] >= 0.7})
    has_telemetry = bool(history or alerts_rows)

    learnings: List[str] = []
    if not has_telemetry:
        learnings.append(
            'No live or simulated monitoring telemetry has been recorded for this event yet; run monitoring to populate observed zone findings.'
        )
    else:
        if congested:
            learnings.append(
                f"Observed high density (>=70% threshold) in: {', '.join(congested)}. Prioritize gate pacing and steward coverage at these locations."
            )
        else:
            learnings.append(
                f"Recorded peak zone occupancy of {peak_occ} across {len(history)} observation(s) without sustained high-density saturation."
            )
        if alerts_rows:
            unacked = sum(1 for a in alerts_rows if not a['acknowledged'])
            learnings.append(
                f"{len(alerts_rows)} incident alert(s) logged ({len(alerts_rows) - unacked} acknowledged, {sum(1 for a in alerts_rows if a['resolved'])} resolved)."
            )
    for rec in (event_data.get('recommendations') or [])[:2]:
        learnings.append(f'Pre-event readiness note: {rec}')

    return {
        'event': event_data,
        'has_telemetry': has_telemetry,
        'summary': {
            'peak_observed_occupancy': peak_occ,
            'average_zone_occupancy': avg_occ,
            'congested_zones': congested,
            'total_alerts': len(alerts_rows),
            'acknowledged_alerts': sum(1 for a in alerts_rows if a['acknowledged']),
            'resolved_alerts': sum(1 for a in alerts_rows if a['resolved']),
        },
        'density_trends': history,
        'alerts': alerts_rows,
        'learnings': learnings,
    }


@app.get('/api/audit-logs')
async def get_audit_logs():
    with get_db() as c:
        return [dict(r) for r in c.execute('SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 100').fetchall()]


@app.get('/api/settings')
async def get_settings():
    with get_db() as c:
        rows = c.execute('SELECT key, value FROM settings').fetchall()
    return {r['key']: r['value'] for r in rows}


@app.put('/api/settings')
async def update_settings(
    payload: Dict[str, Any],
    x_operator_name: Optional[str] = Header(default=None),
    x_operator_role: Optional[str] = Header(default=None),
):
    actor, role = _actor(x_operator_name, x_operator_role)
    _require_role(role, {'Admin'}, 'update system settings')
    with get_db() as c:
        for k, v in payload.items():
            c.execute('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', (str(k)[:60], str(v)[:200]))
        log_audit(c, actor, role, 'UPDATE_SETTINGS', 'System Settings', ', '.join(payload.keys()))
    return {'saved': True}


# ---------------------------------------------------------------------------
# WebSocket Real-Time Inference (YOLO11n + ByteTrack + Optical Flow)
# ---------------------------------------------------------------------------

async def infer(image, conf: float):
    async with inference_lock:
        loop = asyncio.get_running_loop()

        def run():
            m = load_model()
            if m is None:
                raise RuntimeError(model_error or 'YOLO model is loading')
            h, w = image.shape[:2]
            scale = min(1280 / w, 960 / h, 1)
            frame = cv2.resize(image, (int(w * scale), int(h * scale))) if scale < 1 else image
            res = m.track(
                frame,
                persist=True,
                tracker='bytetrack.yaml',
                classes=[0],
                conf=conf,
                imgsz=960,
                max_det=1000,
                verbose=False,
                device=0 if __import__('torch').cuda.is_available() else 'cpu',
            )[0]
            boxes = []
            if res.boxes is not None:
                xy = res.boxes.xyxy.cpu().numpy() / scale
                cs = res.boxes.conf.cpu().numpy()
                ids = res.boxes.id
                ids = ids.int().cpu().tolist() if ids is not None else list(range(1, len(xy) + 1))
                for b, c, i in zip(xy, cs, ids):
                    boxes.append({'box': [float(x) for x in b], 'confidence': float(c), 'id': int(i)})
            return boxes

        return await loop.run_in_executor(None, run)


def _derive_cv_severity(count: int, alert_thr: int, unusual_movement: bool) -> str:
    if unusual_movement or count >= max(alert_thr + 2, int(alert_thr * 1.5)):
        return 'critical'
    return 'warning'


@app.websocket('/ws/frames')
async def frames(ws: WebSocket):
    await ws.accept()
    sid = None
    try:
        while True:
            msg = await ws.receive_json()
            if not isinstance(msg, dict):
                continue
            if msg.get('type') == 'start':
                sid = msg.get('session') or uuid.uuid4().hex
                source = str(msg.get('source', ''))[:120]
                event_id = str(msg.get('eventId', ''))[:40]
                with get_db() as c:
                    event = c.execute('SELECT id FROM events WHERE id=?', (event_id,)).fetchone()
                if not event:
                    await ws.send_json({'type': 'error', 'message': 'Select a registered event before starting real monitoring.'})
                    continue
                if not source.startswith(('camera:', 'video:')):
                    await ws.send_json({'type': 'error', 'message': 'Choose a webcam or recorded video source.'})
                    continue
                if any(k != sid for k in sessions):
                    await ws.send_json({'type': 'error', 'message': 'Inference capacity is in use. Stop the active analysis session first.'})
                    continue
                if load_model() is None:
                    await ws.send_json({'type': 'error', 'message': f'Person detector unavailable: {model_error or "model is loading"}'})
                    continue
                sessions[sid] = {'source': source, 'event_id': event_id, 'zones': {}, 'recent_counts': {}, 'last_history': {}, 'last': time.monotonic(), 'prev_gray': None}
                if model is not None and getattr(model, 'predictor', None) is not None:
                    try:
                        for tracker in model.predictor.trackers:
                            tracker.reset()
                    except Exception:
                        pass
                with get_db() as c:
                    c.execute('INSERT OR REPLACE INTO sessions VALUES(?,?,?)', (sid, source, time.time()))
                await ws.send_json({'type': 'started', 'session': sid})
                continue

            if msg.get('type') == 'stop':
                if sid:
                    sessions.pop(sid, None)
                sid = None
                await ws.send_json({'type': 'stopped'})
                continue

            if msg.get('type') != 'frame' or not sid or sid not in sessions:
                continue

            s = sessions[sid]
            fid = msg.get('frameId')
            started = time.perf_counter()
            try:
                raw_img = msg.get('image')
                if not isinstance(raw_img, str) or not raw_img:
                    raise ValueError('Missing frame image')
                raw = base64.b64decode(raw_img.split(',', 1)[-1])
                im = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
                if im is None:
                    raise ValueError('Invalid frame image')
                conf = float(msg.get('confidence', 0.20))
                conf = max(0.05, min(0.95, conf))
                boxes = await infer(im, conf)
                gray_small = cv2.resize(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY), (320, 180))
                flow_metrics = compute_optical_flow_metrics(s.get('prev_gray'), gray_small)
                s['prev_gray'] = gray_small
            except Exception as e:
                await ws.send_json({'type': 'error', 'frameId': fid, 'message': str(e)[:240]})
                continue

            elapsed = time.perf_counter() - started
            try:
                media_time = float(msg['mediaTime']) if msg.get('mediaTime') is not None else None
            except (TypeError, ValueError):
                media_time = None
            now = media_time if media_time is not None else time.monotonic()

            raw_zones = msg.get('zones', [])
            zlist = raw_zones if isinstance(raw_zones, list) else []
            results = []
            for z in zlist:
                if not isinstance(z, dict) or not z.get('id') or not valid_polygon(z.get('polygon')):
                    continue
                zid = str(z['id'])[:64]
                zname = str(z.get('name') or 'Zone')[:80]
                try:
                    w_thr = int(z.get('warning', 3))
                    a_thr = int(z.get('alert', 4))
                    dur = float(z.get('duration', 5))
                    rec_dur = float(z.get('recovery', 5))
                    area_sqm = float(z.get('area_sqm', 0) or 0)
                except (TypeError, ValueError):
                    continue
                if not valid_thresholds(w_thr, a_thr, dur, rec_dur):
                    continue

                mon = s['zones'].setdefault(zid, ZoneMonitor(w_thr, a_thr, dur, rec_dur))
                count = sum(
                    1
                    for b in boxes
                    if point_in_polygon(
                        ((b['box'][0] + b['box'][2]) / 2, b['box'][3]),
                        [(x * im.shape[1], y * im.shape[0]) for x, y in z['polygon']],
                    )
                )
                density_per_sqm = round(count / area_sqm, 2) if area_sqm > 0 else None
                recent_counts = s['recent_counts'].setdefault(zid, [])
                recent_counts.append(count)
                del recent_counts[:-5]
                trend = 'rising' if count > recent_counts[0] else 'falling' if count < recent_counts[0] else 'steady'
                state = mon.update(count, now)
                if time.monotonic() - s['last_history'].get(zid, 0) >= 2:
                    with get_db() as c:
                        c.execute('INSERT INTO density_history(id,event_id,source,zone_name,occupancy,density_ratio,flow_score,data_source,timestamp) VALUES(?,?,?,?,?,?,?,?,?)',
                                  (uuid.uuid4().hex, s['event_id'], s['source'], zname, count, round(count / max(a_thr, 1), 3), flow_metrics['turbulence'], 'REAL CV', time.time()))
                    s['last_history'][zid] = time.monotonic()
                if state['created']:
                    aid = uuid.uuid4().hex
                    snap = SNAP_DIR / (aid + '.jpg')
                    cv2.imwrite(str(snap), im)
                    avg_conf = round(sum(b['confidence'] for b in boxes) / len(boxes), 2) if boxes else 0.0
                    sev = _derive_cv_severity(count, a_thr, flow_metrics['unusual_movement'])
                    density_note = f' (~{density_per_sqm} people/m²)' if density_per_sqm is not None else ''
                    sustained = round(now - mon.pending_since, 1) if mon.pending_since is not None else dur
                    movement = 'Irregular movement proxy detected' if flow_metrics['unusual_movement'] else 'No irregular movement proxy flagged'
                    expl = f'{zname} exceeded its configured limit of {a_thr} people for {sustained} seconds. Current detected count: {count}{density_note}. Recent count trend: {trend}. {movement}. Optical flow is not a crowd pressure measurement.'
                    rec_action = 'Review zone video feed, pace incoming foot traffic, and dispatch venue stewards if needed.'
                    with get_db() as c:
                        c.execute(
                            '''INSERT INTO alerts(
                                id, event_id, zone, zone_name, source, data_source, confidence, severity,
                                explanation, recommended_action, activated, media_time, occupancy, peak, config, snapshot
                            ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)''',
                            (
                                aid, s['event_id'], zid, zname, s['source'], 'REAL CV', avg_conf, sev,
                                expl, rec_action, time.time(), media_time, count, mon.peak,
                                json.dumps({'warning': w_thr, 'alert': a_thr, 'duration': dur, 'sustained_seconds': sustained, 'trend': trend, 'movement_proxy': movement, 'recovery': rec_dur, 'area_sqm': area_sqm}),
                                snap.name,
                            ),
                        )
                    state['alertId'] = aid
                    state['severity'] = sev
                    try:
                        enqueue_notification(aid, 'detected')
                    except Exception:
                        pass
                elif mon.incident_open:
                    sev = _derive_cv_severity(count, a_thr, flow_metrics['unusual_movement'])
                    with get_db() as c:
                        c.execute(
                            "UPDATE alerts SET peak=MAX(peak,?), severity=CASE WHEN ?='critical' THEN 'critical' ELSE severity END WHERE zone=? AND source=? AND event_id=? AND resolved=0",
                            (mon.peak, sev, zid, s['source'], s['event_id']),
                        )
                        open_alert = c.execute('SELECT id FROM alerts WHERE zone=? AND source=? AND event_id=? AND resolved=0 ORDER BY activated DESC LIMIT 1', (zid, s['source'], s['event_id'])).fetchone()
                    if sev == 'critical' and open_alert:
                        try:
                            enqueue_notification(open_alert['id'], 'escalation')
                        except Exception:
                            pass
                if state['resolved']:
                    with get_db() as c:
                        open_alert = c.execute('SELECT id FROM alerts WHERE zone=? AND source=? AND event_id=? AND resolved=0 ORDER BY activated DESC LIMIT 1', (zid, s['source'], s['event_id'])).fetchone()
                        c.execute(
                            "UPDATE alerts SET resolved=1, resolved_at=?, resolution_kind='observed recovery' WHERE zone=? AND source=? AND event_id=? AND resolved=0",
                            (time.time(), zid, s['source'], s['event_id']),
                        )
                    if open_alert:
                        try:
                            enqueue_notification(open_alert['id'], 'recovery')
                        except Exception:
                            pass
                results.append({'id': zid, 'count': count, 'density_per_sqm': density_per_sqm, **state})

            fps = 1 / max(elapsed, 1e-6)
            s['last'] = time.monotonic()
            await ws.send_json({
                'type': 'result',
                'frameId': fid,
                'mediaTime': media_time,
                'width': im.shape[1],
                'height': im.shape[0],
                'boxes': boxes,
                'zones': results,
                'flow': flow_metrics,
                'data_source': 'REAL CV',
                'latency': elapsed,
                'fps': fps,
            })
    except WebSocketDisconnect:
        pass
    finally:
        if sid:
            sessions.pop(sid, None)
