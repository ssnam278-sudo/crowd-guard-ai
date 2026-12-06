import base64
import cv2
import numpy as np
from fastapi.testclient import TestClient

from crowdshield.advisory_engine import generate_bilingual_advisory
from crowdshield.logic import compute_optical_flow_metrics
from crowdshield.main import _derive_cv_severity, app
from crowdshield.risk_engine import evaluate_event_risk
from crowdshield.simulator import simulator


def test_risk_engine_overcrowding_scaling():
    r200 = evaluate_event_risk({
        'event_type': 'concert',
        'expected_attendance': 20000,
        'safe_capacity': 10000,
        'entry_gates': 6,
        'exit_gates': 6,
        'trained_staff': 200,
        'weather': 'favourable',
        'traffic': 'low',
    })
    r300 = evaluate_event_risk({
        'event_type': 'concert',
        'expected_attendance': 30000,
        'safe_capacity': 10000,
        'entry_gates': 6,
        'exit_gates': 6,
        'trained_staff': 200,
        'weather': 'favourable',
        'traffic': 'low',
    })
    assert r200['score'] >= 80
    assert r200['category'] == 'Critical Readiness Required'
    assert r300['score'] > r200['score']
    assert r300['category'] == 'Critical Readiness Required'


def test_risk_engine_zero_exit_gates_not_defaulted():
    res = evaluate_event_risk({
        'event_type': 'exhibition',
        'expected_attendance': 5000,
        'safe_capacity': 10000,
        'entry_gates': 4,
        'exit_gates': 0,
        'trained_staff': 50,
        'weather': 'favourable',
        'traffic': 'low',
    })
    assert 'exit_gates' not in res['missing_fields']
    assert res['score'] >= 60
    assert res['category'] in ('High Risk', 'Critical Readiness Required')
    assert any('0 entry or exit gates' in r for r in res['recommendations'])

    sparse = evaluate_event_risk({'event_type': 'exhibition'})
    assert 'expected_attendance' in sparse['missing_fields']
    assert 'exit_gates' in sparse['missing_fields']
    assert sparse['confidence'] < 0.85


def test_bilingual_advisory_generation():
    adv = generate_bilingual_advisory('Lucknow Concert', 'Main Gate', 'warning')
    assert 'Lucknow Concert' in adv['message_en']
    assert 'Main Gate' in adv['message_hi']
    assert 'run' not in adv['message_en'].lower()


def test_demo_simulator_scenarios():
    res_norm = simulator.set_scenario('normal')
    assert res_norm['data_source'] == 'DEMO DATA'
    assert len(res_norm['alerts']) == 0

    res_crit = simulator.set_scenario('critical')
    assert res_crit['data_source'] == 'DEMO DATA'
    assert res_crit['unusual_movement'] is True
    assert len(res_crit['alerts']) > 0


def test_optical_flow_two_way_corridor_not_unusual():
    # Create synthetic two-way corridor flow: top half moves right, bottom half moves left
    f1 = np.zeros((180, 320), dtype=np.uint8)
    for x in range(20, 300, 30):
        cv2.circle(f1, (x, 45), 6, 255, -1)
        cv2.circle(f1, (x, 135), 6, 255, -1)
    f2 = np.zeros((180, 320), dtype=np.uint8)
    for x in range(20, 300, 30):
        cv2.circle(f2, (x + 4, 45), 6, 255, -1)
        cv2.circle(f2, (x - 4, 135), 6, 255, -1)
    metrics = compute_optical_flow_metrics(f1, f2)
    assert metrics['turbulence'] < 0.45
    assert metrics['unusual_movement'] is False


def test_cv_severity_graduation():
    assert _derive_cv_severity(4, 4, False) == 'warning'
    assert _derive_cv_severity(6, 4, False) == 'critical'
    assert _derive_cv_severity(4, 4, True) == 'critical'


def test_api_rbac_validation_reports_cors_and_ws():
    with TestClient(app) as client:
        # 1. Overview reports real zone count (0 when none configured)
        ov = client.get('/api/overview')
        assert ov.status_code == 200
        assert ov.json()['active_monitoring_zones'] == 0

        # 2. Bad input returns 422 cleanly, not 500
        bad = client.post('/api/events', json={
            'name': 'Bad Input Event',
            'city': 'Delhi',
            'venue': 'Hall',
            'expected_attendance': 'not-a-number',
        })
        assert bad.status_code == 422

        # 3. Server-side RBAC blocks Viewer / Judge from mutating actions
        viewer_headers = {'X-Operator-Name': 'Judge', 'X-Operator-Role': 'Viewer / Judge'}
        assert client.post('/api/events', headers=viewer_headers, json={
            'name': 'Blocked Event', 'city': 'Delhi', 'venue': 'Hall',
        }).status_code == 403
        assert client.put('/api/settings', headers=viewer_headers, json={'default_alert': '5'}).status_code == 403

        # 4. Event creation as Organiser succeeds, and new event report is strictly scoped
        org_headers = {'X-Operator-Name': 'Maya', 'X-Operator-Role': 'Event Organiser'}
        ev = client.post('/api/events', headers=org_headers, json={
            'name': 'Test University Fest',
            'event_type': 'concert',
            'city': 'New Delhi',
            'venue': 'DTU Open Ground',
            'expected_attendance': 25000,
            'safe_capacity': 20000,
            'entry_gates': 4,
            'exit_gates': 4,
            'trained_staff': 60,
            'weather': 'moderate',
            'traffic': 'heavy',
        })
        assert ev.status_code == 200
        eid = ev.json()['id']

        rep = client.get(f'/api/reports/{eid}')
        assert rep.status_code == 200
        rep_json = rep.json()
        assert rep_json['has_telemetry'] is False
        assert rep_json['density_trends'] == []
        assert rep_json['alerts'] == []
        assert 'No live or simulated monitoring telemetry' in rep_json['learnings'][0]

        # 5. Advisory generation allowed for Organiser, but approval/publish blocked for Organiser & Viewer
        adv = client.post('/api/advisories/generate', headers=org_headers, json={
            'event_id': eid,
            'event_name': 'Test University Fest',
            'zone_name': 'Gate 1',
            'severity': 'warning',
        })
        assert adv.status_code == 200
        aid = adv.json()['id']

        assert client.post(f'/api/advisories/{aid}/approve', headers=viewer_headers).status_code == 403
        assert client.post(f'/api/advisories/{aid}/approve', headers=org_headers).status_code == 403
        assert client.post(f'/api/advisories/{aid}/publish', headers=viewer_headers).status_code == 403

        op_headers = {'X-Operator-Name': 'Aarav', 'X-Operator-Role': 'Control Room Operator'}
        assert client.post(f'/api/advisories/{aid}/publish', headers=op_headers).status_code == 400
        assert client.post(f'/api/advisories/{aid}/approve', headers=op_headers).status_code == 200
        assert client.post(f'/api/advisories/{aid}/publish', headers=op_headers).status_code == 200

        # Organiser cannot delete event; Operator/Admin can
        assert client.delete(f'/api/events/{eid}', headers=org_headers).status_code == 403
        assert client.delete(f'/api/events/{eid}', headers=op_headers).status_code == 200

        # 6. Restricted CORS rejects unknown origins
        cors_resp = client.options(
            '/api/overview',
            headers={'Origin': 'https://evil.example.com', 'Access-Control-Request-Method': 'GET'},
        )
        assert cors_resp.headers.get('access-control-allow-origin') != '*'
        assert cors_resp.headers.get('access-control-allow-origin') != 'https://evil.example.com'

        # 7. WebSocket skips malformed zone missing id instead of crashing
        img = np.zeros((120, 160, 3), dtype=np.uint8)
        _, buf = cv2.imencode('.jpg', img)
        b64 = 'data:image/jpeg;base64,' + base64.b64encode(buf.tobytes()).decode('ascii')
        with client.websocket_connect('/ws/frames') as ws:
            ws.send_json({'type': 'start', 'source': 'camera:test', 'eventId': client.get('/api/events').json()[0]['id']})
            started = ws.receive_json()
            assert started['type'] == 'started'
            ws.send_json({
                'type': 'frame',
                'frameId': 1,
                'mediaTime': 1.25,
                'image': b64,
                'zones': [{'name': 'Missing ID Zone', 'polygon': [[0, 0], [1, 0], [1, 1], [0, 1]]}],
            })
            res = ws.receive_json()
            assert res['type'] == 'result'
            assert res['mediaTime'] == 1.25
            assert res['zones'] == []
            ws.send_json({'type': 'stop'})
            assert ws.receive_json()['type'] == 'stopped'


def test_real_monitoring_incident_stays_with_selected_event(monkeypatch):
    import crowdshield.main as main_module

    async def four_people(_image, _confidence):
        return [{'box': [10 + i * 20, 10, 20 + i * 20, 50], 'confidence': 0.8, 'id': i + 1} for i in range(4)]

    monkeypatch.setattr(main_module, 'load_model', lambda: object())
    monkeypatch.setattr(main_module, 'infer', four_people)
    monkeypatch.setenv('TELEGRAM_ENABLED', 'false')
    with TestClient(app) as client:
        ids = []
        for name in ('Monitor A', 'Monitor B'):
            response = client.post('/api/events', json={'name': name, 'city': 'Delhi', 'venue': 'Test venue'})
            assert response.status_code == 200
            ids.append(response.json()['id'])
        image = np.zeros((100, 100, 3), dtype=np.uint8)
        _, encoded = cv2.imencode('.jpg', image)
        jpg = 'data:image/jpeg;base64,' + base64.b64encode(encoded.tobytes()).decode('ascii')
        zone = {'id': 'gate', 'name': 'Gate', 'polygon': [[0, 0], [1, 0], [1, 1], [0, 1]], 'warning': 3, 'alert': 4, 'duration': 5, 'recovery': 5}
        with client.websocket_connect('/ws/frames') as ws:
            ws.send_json({'type': 'start', 'source': 'camera:test-event-scope', 'eventId': ids[0]})
            assert ws.receive_json()['type'] == 'started'
            for index, at in enumerate((0, 4.9, 5.0), 1):
                ws.send_json({'type': 'frame', 'frameId': index, 'mediaTime': at, 'image': jpg, 'zones': [zone]})
                result = ws.receive_json()
                assert result['type'] == 'result'
            report_a = client.get(f'/api/reports/{ids[0]}').json()
            report_b = client.get(f'/api/reports/{ids[1]}').json()
            assert len(report_a['alerts']) == 1
            assert report_b['alerts'] == []
            incident = report_a['alerts'][0]
            assert 'configured limit of 4' in incident['explanation']
            assert client.post(f'/api/alerts/{incident["id"]}/acknowledge', json={'note': 'Checking gate'}).status_code == 200
            after_ack = client.get(f'/api/reports/{ids[0]}').json()['alerts'][0]
            assert after_ack['acknowledged'] == 1 and after_ack['resolved'] == 0
            assert client.post(f'/api/alerts/{incident["id"]}/resolve', json={'note': 'Manual review complete'}).status_code == 200
            after_manual = client.get(f'/api/reports/{ids[0]}').json()['alerts'][0]
            assert after_manual['resolution_kind'] == 'manual'
            assert after_manual['seconds_to_acknowledge'] is not None
            ws.send_json({'type': 'stop'})
            assert ws.receive_json()['type'] == 'stopped'
        for event_id in ids:
            client.delete(f'/api/events/{event_id}')
        from crowdshield.db import get_db
        with get_db() as db:
            db.executemany('DELETE FROM alerts WHERE event_id=?', [(event_id,) for event_id in ids])
            db.executemany('DELETE FROM density_history WHERE event_id=?', [(event_id,) for event_id in ids])
