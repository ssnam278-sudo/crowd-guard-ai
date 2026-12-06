import asyncio
import sqlite3
import time
from fastapi.testclient import TestClient

from crowdshield import notifications
from crowdshield.main import app


def test_outbox_deduplicates_and_worker_handles_delivery_failure(tmp_path, monkeypatch):
    path = tmp_path / 'notify.sqlite3'

    def db():
        connection = sqlite3.connect(path)
        connection.row_factory = sqlite3.Row
        return connection

    with db() as conn:
        conn.executescript('''
            CREATE TABLE events(id TEXT PRIMARY KEY, name TEXT);
            CREATE TABLE alerts(id TEXT PRIMARY KEY, event_id TEXT, zone TEXT, zone_name TEXT,
                source TEXT, data_source TEXT, severity TEXT, occupancy INTEGER, config TEXT,
                explanation TEXT, recommended_action TEXT);
            CREATE TABLE notification_outbox(id TEXT PRIMARY KEY, dedupe_key TEXT UNIQUE,
                incident_id TEXT, event_id TEXT, kind TEXT, message TEXT, status TEXT DEFAULT 'pending',
                attempts INTEGER DEFAULT 0, next_attempt REAL, created REAL, sent_at REAL, last_error TEXT);
            INSERT INTO events VALUES('event-1','Test event');
            INSERT INTO alerts VALUES('incident-1','event-1','zone-1','Gate','camera:default',
                'REAL CV','critical',27,'{"alert":20}','27 detected for 8 seconds','Review the feed');
        ''')
    monkeypatch.setattr(notifications, 'get_db', db)
    monkeypatch.setenv('TELEGRAM_ENABLED', 'true')
    monkeypatch.setenv('TELEGRAM_BOT_TOKEN', 'test-token')
    monkeypatch.setenv('TELEGRAM_CHAT_ID', 'test-chat')
    assert notifications.enqueue('incident-1', 'detected')
    assert not notifications.enqueue('incident-1', 'detected')
    with db() as conn:
        row = conn.execute('SELECT * FROM notification_outbox').fetchone()
    assert 'Detected people: 27' in row['message']
    assert 'test-token' not in row['message']

    def fail(_message):
        raise OSError('mock network failure')

    monkeypatch.setattr(notifications, '_send_text', fail)

    async def one_cycle():
        task = asyncio.create_task(notifications.worker())
        await asyncio.sleep(0.1)
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass

    asyncio.run(one_cycle())
    with db() as conn:
        failed_attempt = conn.execute('SELECT status,attempts,last_error FROM notification_outbox').fetchone()
    assert failed_attempt['status'] == 'pending'
    assert failed_attempt['attempts'] == 1
    assert failed_attempt['last_error'] == 'OSError'
    with db() as conn:
        conn.execute('UPDATE notification_outbox SET next_attempt=?', (time.time() - 1,))
    delivered = []
    monkeypatch.setattr(notifications, '_send_text', lambda message: delivered.append(message))
    asyncio.run(one_cycle())
    with db() as conn:
        sent = conn.execute('SELECT status,attempts FROM notification_outbox').fetchone()
    assert sent['status'] == 'sent' and sent['attempts'] == 2
    assert len(delivered) == 1


def test_demo_notification_off_by_default(tmp_path, monkeypatch):
    path = tmp_path / 'demo.sqlite3'

    def db():
        conn = sqlite3.connect(path)
        conn.row_factory = sqlite3.Row
        return conn

    with db() as conn:
        conn.executescript('''CREATE TABLE alerts(id TEXT, data_source TEXT, source TEXT, severity TEXT);
            CREATE TABLE notification_outbox(id TEXT); INSERT INTO alerts VALUES('demo-1','DEMO DATA','demo:critical','critical');''')
    monkeypatch.setattr(notifications, 'get_db', db)
    monkeypatch.setenv('TELEGRAM_ENABLED', 'true')
    monkeypatch.setenv('TELEGRAM_BOT_TOKEN', 'test-token')
    monkeypatch.setenv('TELEGRAM_CHAT_ID', 'test-chat')
    monkeypatch.delenv('TELEGRAM_DEMO_ENABLED', raising=False)
    assert not notifications.enqueue('demo-1', 'detected')


def test_notification_status_never_exposes_credentials(monkeypatch):
    monkeypatch.setenv('TELEGRAM_BOT_TOKEN', 'private-test-token')
    monkeypatch.setenv('TELEGRAM_CHAT_ID', 'private-test-chat')
    with TestClient(app) as client:
        response = client.get('/api/notifications/status')
        assert response.status_code == 200
        assert response.json()['configured'] is True
        assert 'private-test-token' not in response.text
        assert 'private-test-chat' not in response.text
