"""SQLite persistence layer for CrowdGuard AI (structured for future PostgreSQL migration)."""
import json
import os
import sqlite3
import time
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = Path(os.getenv('CROWDSHIELD_DATA_DIR', str(ROOT / 'data'))).resolve()
DATA.mkdir(parents=True, exist_ok=True)
DB_PATH = DATA / 'crowdshield.sqlite3'
SNAP_DIR = DATA / 'snapshots'
SNAP_DIR.mkdir(exist_ok=True)


def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with get_db() as c:
        c.executescript('''
        CREATE TABLE IF NOT EXISTS zones (
            id TEXT PRIMARY KEY,
            source TEXT,
            name TEXT,
            polygon TEXT,
            warning INTEGER,
            alert INTEGER,
            duration REAL,
            recovery REAL,
            area_sqm REAL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS alerts (
            id TEXT PRIMARY KEY,
            event_id TEXT DEFAULT '',
            zone TEXT,
            zone_name TEXT,
            source TEXT,
            data_source TEXT DEFAULT 'REAL CV',
            confidence REAL DEFAULT 0.85,
            severity TEXT DEFAULT 'warning',
            explanation TEXT DEFAULT '',
            recommended_action TEXT DEFAULT '',
            activated REAL,
            media_time REAL,
            occupancy INTEGER,
            peak INTEGER,
            config TEXT,
            snapshot TEXT,
            acknowledged INTEGER DEFAULT 0,
            acknowledged_by TEXT,
            acknowledged_at REAL,
            resolved INTEGER DEFAULT 0,
            resolved_by TEXT,
            resolved_at REAL,
            resolution_kind TEXT,
            operator_note TEXT
        );
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT
        );
        CREATE TABLE IF NOT EXISTS sessions (
            id TEXT PRIMARY KEY,
            source TEXT,
            started REAL
        );
        CREATE TABLE IF NOT EXISTS notification_outbox (
            id TEXT PRIMARY KEY,
            dedupe_key TEXT NOT NULL UNIQUE,
            incident_id TEXT,
            event_id TEXT,
            kind TEXT NOT NULL,
            message TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            attempts INTEGER NOT NULL DEFAULT 0,
            next_attempt REAL NOT NULL,
            created REAL NOT NULL,
            sent_at REAL,
            last_error TEXT
        );
        CREATE TABLE IF NOT EXISTS events (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            event_type TEXT NOT NULL,
            city TEXT NOT NULL,
            venue TEXT NOT NULL,
            lat REAL NOT NULL,
            lng REAL NOT NULL,
            event_date TEXT NOT NULL,
            duration_hours REAL DEFAULT 4.0,
            expected_attendance INTEGER,
            safe_capacity INTEGER,
            entry_gates INTEGER,
            exit_gates INTEGER,
            narrow_passages INTEGER DEFAULT 2,
            trained_staff INTEGER,
            medical_facilities INTEGER DEFAULT 2,
            emergency_services_nearby INTEGER DEFAULT 1,
            weather TEXT DEFAULT 'moderate',
            traffic TEXT DEFAULT 'moderate',
            simultaneous_events INTEGER DEFAULT 0,
            historical_incidents INTEGER DEFAULT 0,
            risk_score REAL DEFAULT 0.0,
            risk_category TEXT DEFAULT 'Moderate Risk',
            data_confidence REAL DEFAULT 0.85,
            risk_breakdown TEXT DEFAULT '{}',
            recommendations TEXT DEFAULT '[]',
            missing_fields TEXT DEFAULT '[]',
            enhanced_monitoring INTEGER DEFAULT 0,
            status TEXT DEFAULT 'upcoming',
            data_source TEXT DEFAULT 'SYNTHETIC DEMO',
            created_at REAL
        );
        CREATE TABLE IF NOT EXISTS radar_watches (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            city TEXT NOT NULL,
            lat REAL NOT NULL,
            lng REAL NOT NULL,
            radius_km REAL DEFAULT 3.0,
            start_window TEXT NOT NULL,
            end_window TEXT NOT NULL,
            reason TEXT DEFAULT '',
            active INTEGER DEFAULT 1,
            created_by TEXT DEFAULT 'Control Room Operator',
            created_at REAL
        );
        CREATE TABLE IF NOT EXISTS advisories (
            id TEXT PRIMARY KEY,
            event_id TEXT,
            event_name TEXT,
            zone_name TEXT,
            severity TEXT DEFAULT 'info',
            message_en TEXT NOT NULL,
            message_hi TEXT NOT NULL,
            status TEXT DEFAULT 'draft',
            created_by TEXT DEFAULT 'AI Advisory Engine',
            approved_by TEXT,
            approved_at REAL,
            published_at REAL,
            created_at REAL
        );
        CREATE TABLE IF NOT EXISTS audit_logs (
            id TEXT PRIMARY KEY,
            actor TEXT NOT NULL,
            role TEXT NOT NULL,
            action TEXT NOT NULL,
            target TEXT DEFAULT '',
            details TEXT DEFAULT '',
            timestamp REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS density_history (
            id TEXT PRIMARY KEY,
            event_id TEXT,
            source TEXT,
            zone_name TEXT,
            occupancy INTEGER,
            density_ratio REAL,
            flow_score REAL,
            data_source TEXT DEFAULT 'DEMO DATA',
            timestamp REAL
        );
        ''')

        # Migrate older alerts & zones tables if columns are missing
        cols = {row['name'] for row in c.execute('PRAGMA table_info(alerts)').fetchall()}
        migrations = [
            ('event_id', "ALTER TABLE alerts ADD COLUMN event_id TEXT DEFAULT ''"),
            ('data_source', "ALTER TABLE alerts ADD COLUMN data_source TEXT DEFAULT 'REAL CV'"),
            ('confidence', 'ALTER TABLE alerts ADD COLUMN confidence REAL DEFAULT 0.85'),
            ('severity', "ALTER TABLE alerts ADD COLUMN severity TEXT DEFAULT 'warning'"),
            ('explanation', "ALTER TABLE alerts ADD COLUMN explanation TEXT DEFAULT ''"),
            ('recommended_action', "ALTER TABLE alerts ADD COLUMN recommended_action TEXT DEFAULT ''"),
            ('media_time', 'ALTER TABLE alerts ADD COLUMN media_time REAL'),
            ('acknowledged_by', 'ALTER TABLE alerts ADD COLUMN acknowledged_by TEXT'),
            ('resolved_by', 'ALTER TABLE alerts ADD COLUMN resolved_by TEXT'),
            ('resolution_kind', 'ALTER TABLE alerts ADD COLUMN resolution_kind TEXT'),
            ('operator_note', 'ALTER TABLE alerts ADD COLUMN operator_note TEXT'),
        ]
        for col, sql in migrations:
            if col not in cols:
                c.execute(sql)

        zcols = {row['name'] for row in c.execute('PRAGMA table_info(zones)').fetchall()}
        if 'area_sqm' not in zcols:
            c.execute('ALTER TABLE zones ADD COLUMN area_sqm REAL DEFAULT 0')

        _seed_defaults(c)


def log_audit(c: sqlite3.Connection, actor: str, role: str, action: str, target: str = '', details: str = '') -> None:
    c.execute(
        'INSERT INTO audit_logs (id, actor, role, action, target, details, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?)',
        (uuid.uuid4().hex, actor, role, action, target, details, time.time()),
    )


def _seed_defaults(c: sqlite3.Connection) -> None:
    default_settings = {
        'default_warning': '3',
        'default_alert': '4',
        'default_duration': '5',
        'default_recovery': '5',
        'retention_hours': '24',
        'store_raw_video': 'false',
        'require_advisory_approval': 'true',
        'privacy_mode': 'strict-anonymous',
        'rtsp_endpoint': 'rtsp://127.0.0.1:8554/gate-1',
    }
    for k, v in default_settings.items():
        c.execute('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)', (k, v))

    if c.execute('SELECT COUNT(*) FROM events').fetchone()[0] == 0:
        from .risk_engine import evaluate_event_risk
        now = time.time()
        seed_events = [
            {
                'id': 'evt-lucknow-concert',
                'name': 'Gomti Riverfront Mega Music Concert',
                'event_type': 'concert',
                'city': 'Lucknow',
                'venue': 'Ekana Cultural Grounds',
                'lat': 26.8467,
                'lng': 80.9462,
                'event_date': '2026-12-12 18:30',
                'duration_hours': 5.0,
                'expected_attendance': 80000,
                'safe_capacity': 65000,
                'entry_gates': 6,
                'exit_gates': 6,
                'narrow_passages': 4,
                'trained_staff': 180,
                'medical_facilities': 3,
                'emergency_services_nearby': 1,
                'weather': 'unfavourable',
                'traffic': 'heavy',
                'simultaneous_events': 1,
                'historical_incidents': 1,
                'enhanced_monitoring': 1,
                'status': 'upcoming',
                'data_source': 'SYNTHETIC DEMO',
            },
            {
                'id': 'evt-varanasi-ghat',
                'name': 'Dev Deepawali Ghat Congregation',
                'event_type': 'religious',
                'city': 'Varanasi',
                'venue': 'Dashashwamedh & Assi Ghats',
                'lat': 25.3069,
                'lng': 83.0104,
                'event_date': '2026-12-08 17:00',
                'duration_hours': 6.0,
                'expected_attendance': 120000,
                'safe_capacity': 90000,
                'entry_gates': 5,
                'exit_gates': 4,
                'narrow_passages': 7,
                'trained_staff': 210,
                'medical_facilities': 4,
                'emergency_services_nearby': 1,
                'weather': 'moderate',
                'traffic': 'gridlock',
                'simultaneous_events': 2,
                'historical_incidents': 1,
                'enhanced_monitoring': 1,
                'status': 'active',
                'data_source': 'SYNTHETIC DEMO',
            },
            {
                'id': 'evt-delhi-station',
                'name': 'New Delhi Rail Concourse Holiday Surge',
                'event_type': 'transit',
                'city': 'New Delhi',
                'venue': 'NDLS Ajmeri Gate Forecourt',
                'lat': 28.6429,
                'lng': 77.2191,
                'event_date': '2026-12-05 16:00',
                'duration_hours': 8.0,
                'expected_attendance': 55000,
                'safe_capacity': 60000,
                'entry_gates': 8,
                'exit_gates': 8,
                'narrow_passages': 3,
                'trained_staff': 260,
                'medical_facilities': 4,
                'emergency_services_nearby': 1,
                'weather': 'favourable',
                'traffic': 'heavy',
                'simultaneous_events': 0,
                'historical_incidents': 0,
                'enhanced_monitoring': 0,
                'status': 'upcoming',
                'data_source': 'SYNTHETIC DEMO',
            },
            {
                'id': 'evt-mumbai-stadium',
                'name': 'Wankhede T20 Night Fixture',
                'event_type': 'sports',
                'city': 'Mumbai',
                'venue': 'Wankhede Stadium',
                'lat': 18.9389,
                'lng': 72.8258,
                'event_date': '2026-11-28 19:30',
                'duration_hours': 4.5,
                'expected_attendance': 33000,
                'safe_capacity': 33500,
                'entry_gates': 10,
                'exit_gates': 10,
                'narrow_passages': 2,
                'trained_staff': 320,
                'medical_facilities': 5,
                'emergency_services_nearby': 1,
                'weather': 'favourable',
                'traffic': 'moderate',
                'simultaneous_events': 0,
                'historical_incidents': 0,
                'enhanced_monitoring': 0,
                'status': 'completed',
                'data_source': 'SYNTHETIC DEMO',
            },
        ]
        for ev in seed_events:
            assessment = evaluate_event_risk(ev)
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
                    ev['id'], ev['name'], ev['event_type'], ev['city'], ev['venue'],
                    ev['lat'], ev['lng'], ev['event_date'], ev['duration_hours'],
                    ev['expected_attendance'], ev['safe_capacity'], ev['entry_gates'],
                    ev['exit_gates'], ev['narrow_passages'], ev['trained_staff'],
                    ev['medical_facilities'], ev['emergency_services_nearby'], ev['weather'],
                    ev['traffic'], ev['simultaneous_events'], ev['historical_incidents'],
                    assessment['score'], assessment['category'], assessment['confidence'],
                    json.dumps(assessment['factors']), json.dumps(assessment['recommendations']),
                    json.dumps(assessment['missing_fields']), ev['enhanced_monitoring'],
                    ev['status'], ev['data_source'], now,
                ),
            )

    if c.execute('SELECT COUNT(*) FROM radar_watches').fetchone()[0] == 0:
        now = time.time()
        c.execute(
            'INSERT INTO radar_watches VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
            (
                'watch-lucknow-01',
                'Lucknow Riverfront Pre-Event Watch',
                'Lucknow',
                26.8467,
                80.9462,
                4.5,
                '2026-12-12 15:00',
                '2026-12-13 00:30',
                'High capacity utilisation + unfavourable weather forecast + heavy approach traffic.',
                1,
                'Control Room Operator',
                now,
            ),
        )

    if c.execute('SELECT COUNT(*) FROM advisories').fetchone()[0] == 0:
        now = time.time()
        c.execute(
            'INSERT INTO advisories VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
            (
                'adv-seed-01',
                'evt-lucknow-concert',
                'Gomti Riverfront Mega Music Concert',
                'Main Entrance & Gate B',
                'warning',
                'Please use designated entry gates A through F and follow guidance from authorised venue staff. Avoid pausing in narrow connecting walkways.',
                'कृपया निर्धारित प्रवेश द्वार A से F का उपयोग करें और अधिकृत स्थल कर्मियों के निर्देशों का पालन करें। संकरे रास्तों पर अनावश्यक भीड़ न लगाएं।',
                'draft',
                'AI Advisory Engine',
                None,
                None,
                None,
                now,
            ),
        )

    if c.execute('SELECT COUNT(*) FROM density_history').fetchone()[0] == 0:
        now = time.time()
        zones = ['Main Entrance', 'Stage Front', 'Exit Corridor', 'Food & Plaza']
        pattern = [22, 34, 48, 63, 78, 84, 72, 58, 41, 29]
        for idx, pct in enumerate(pattern):
            for z_idx, zname in enumerate(zones):
                occ = max(4, int((pct + z_idx * 5) * 0.45))
                c.execute(
                    'INSERT INTO density_history VALUES (?,?,?,?,?,?,?,?,?)',
                    (
                        f'hist-{idx}-{z_idx}',
                        'evt-mumbai-stadium',
                        'demo:completed',
                        zname,
                        occ,
                        round(min(1.0, (pct + z_idx * 4) / 100.0), 2),
                        round(0.2 + (pct / 150.0), 2),
                        'SYNTHETIC DEMO',
                        now - (len(pattern) - idx) * 600,
                    ),
                )

    if c.execute('SELECT COUNT(*) FROM audit_logs').fetchone()[0] == 0:
        log_audit(
            c,
            'System Initializer',
            'Admin',
            'SEED_SYNTHETIC_DEMO',
            'CrowdGuard AI',
            'Initialized synthetic demo events, regional watch, and advisory draft for hackathon demonstration.',
        )
