"""Persistent Telegram text delivery. No token is stored in SQLite or returned to clients."""

import asyncio
import json
import os
import time
import uuid
from datetime import datetime, timezone
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from .db import get_db


def status():
    return {
        'configured': bool(os.getenv('TELEGRAM_BOT_TOKEN') and os.getenv('TELEGRAM_CHAT_ID')),
        'enabled': os.getenv('TELEGRAM_ENABLED', 'false').lower() == 'true',
        'minimum_severity': os.getenv('TELEGRAM_MIN_SEVERITY', 'critical'),
        'demo_enabled': os.getenv('TELEGRAM_DEMO_ENABLED', 'false').lower() == 'true',
        'recorded_enabled': os.getenv('TELEGRAM_RECORDED_ENABLED', 'false').lower() == 'true',
        'cooldown_seconds': max(0, int(os.getenv('TELEGRAM_COOLDOWN_SECONDS', '60'))),
    }


def enqueue(incident_id: str, kind: str, *, force: bool = False) -> bool:
    cfg = status()
    if not cfg['configured'] or not cfg['enabled']:
        return False
    with get_db() as db:
        alert = db.execute('SELECT * FROM alerts WHERE id=?', (incident_id,)).fetchone()
        if not alert:
            return False
        if not force and (alert['data_source'] == 'DEMO DATA' and not cfg['demo_enabled']
                          or alert['source'].startswith('video:') and not cfg['recorded_enabled']):
            return False
        if not force and kind != 'recovery' and cfg['minimum_severity'] == 'critical' and alert['severity'] != 'critical':
            return False
        if not force and kind == 'recovery':
            prior = db.execute("SELECT 1 FROM notification_outbox WHERE incident_id=? AND kind IN ('detected','escalation') LIMIT 1", (incident_id,)).fetchone()
            if not prior:
                return False
        if not force and kind == 'detected':
            recent = db.execute('''SELECT 1 FROM notification_outbox n JOIN alerts a ON a.id=n.incident_id
                WHERE a.event_id=? AND a.zone=? AND n.kind='detected' AND n.created>? LIMIT 1''',
                (alert['event_id'], alert['zone'], time.time() - cfg['cooldown_seconds'])).fetchone()
            if recent:
                return False
        event = db.execute('SELECT name FROM events WHERE id=?', (alert['event_id'],)).fetchone()
        config = json.loads(alert['config'] or '{}')
        label = 'DEMO DATA' if alert['data_source'] == 'DEMO DATA' else 'RECORDED VIDEO' if alert['source'].startswith('video:') else 'LIVE CAMERA'
        when = datetime.fromtimestamp(time.time(), timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')
        message = (f'CrowdGuard AI — {kind.title()} / {alert["severity"].title()}\n'
                   f'Event: {event["name"] if event else "Unknown event"}\nZone: {alert["zone_name"]}\n'
                   f'Source: {label}\nDetected people: {alert["occupancy"]}\n'
                   f'Configured limit: {config.get("alert", "unknown")}\nSustained duration: {config.get("sustained_seconds", "unknown")} seconds\n'
                   f'Reason: {alert["explanation"]}\nOperator action: {alert["recommended_action"]}\n'
                   f'Time: {when}\nIncident: {incident_id}')
        key = f'{incident_id}:{kind}'
        try:
            db.execute('INSERT INTO notification_outbox(id,dedupe_key,incident_id,event_id,kind,message,next_attempt,created) VALUES(?,?,?,?,?,?,?,?)',
                       (uuid.uuid4().hex, key, incident_id, alert['event_id'], kind, message, time.time(), time.time()))
        except Exception as exc:
            if 'UNIQUE constraint failed' in str(exc):
                return False
            raise
    return True


def _send_text(message: str):
    token, chat_id = os.getenv('TELEGRAM_BOT_TOKEN'), os.getenv('TELEGRAM_CHAT_ID')
    if not token or not chat_id:
        raise RuntimeError('Telegram credentials are missing')
    req = Request(f'https://api.telegram.org/bot{token}/sendMessage',
                  data=urlencode({'chat_id': chat_id, 'text': message}).encode(), method='POST')
    with urlopen(req, timeout=8) as response:
        data = json.load(response)
    if not data.get('ok'):
        raise RuntimeError('Telegram rejected the notification')


async def worker():
    while True:
        try:
            with get_db() as db:
                row = db.execute("SELECT * FROM notification_outbox WHERE status='pending' AND next_attempt<=? ORDER BY created LIMIT 1", (time.time(),)).fetchone()
            if row:
                try:
                    await asyncio.to_thread(_send_text, row['message'])
                    with get_db() as db:
                        db.execute("UPDATE notification_outbox SET status='sent',sent_at=?,attempts=attempts+1,last_error=NULL WHERE id=?", (time.time(), row['id']))
                except Exception as exc:
                    attempts = row['attempts'] + 1
                    with get_db() as db:
                        db.execute('UPDATE notification_outbox SET status=?,attempts=?,next_attempt=?,last_error=? WHERE id=?',
                                   ('failed' if attempts >= 3 else 'pending', attempts, time.time() + min(60, 2 ** attempts), type(exc).__name__, row['id']))
        except Exception:
            pass  # Delivery must never interrupt inference.
        await asyncio.sleep(2)
