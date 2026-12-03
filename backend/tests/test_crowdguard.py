import numpy as np
from fastapi.testclient import TestClient

from crowdshield.advisory_engine import generate_bilingual_advisory
from crowdshield.logic import compute_optical_flow_metrics
from crowdshield.main import app
from crowdshield.risk_engine import evaluate_event_risk
from crowdshield.simulator import simulator


def test_risk_engine_scoring_and_missing_fields():
    high_risk = evaluate_event_risk({
        'event_type': 'concert',
        'expected_attendance': 80000,
        'safe_capacity': 65000,
        'entry_gates': 6,
        'exit_gates': 6,
        'narrow_passages': 4,
        'trained_staff': 150,
        'weather': 'unfavourable',
        'traffic': 'heavy',
        'simultaneous_events': 1,
        'historical_incidents': 1,
    })
    assert high_risk['score'] >= 60
    assert high_risk['category'] in ('High Risk', 'Critical Readiness Required')
    assert len(high_risk['factors']) == 5
    assert len(high_risk['recommendations']) >= 3

    sparse = evaluate_event_risk({'event_type': 'exhibition'})
    assert 'expected_attendance' in sparse['missing_fields']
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


def test_optical_flow_metrics():
    f1 = np.zeros((180, 320), dtype=np.uint8)
    f2 = np.zeros((180, 320), dtype=np.uint8)
    f2[40:80, 50:90] = 255
    metrics = compute_optical_flow_metrics(f1, f2)
    assert 'flow_speed' in metrics
    assert 'turbulence' in metrics
    assert 'unusual_movement' in metrics


def test_api_end_to_end_journey():
    with TestClient(app) as client:
        ov = client.get('/api/overview')
        assert ov.status_code == 200
        assert ov.json()['total_events'] >= 1

        ev = client.post('/api/events', json={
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
        assert ev.json()['risk_score'] > 0

        adv = client.post('/api/advisories/generate', json={
            'event_id': eid,
            'event_name': 'Test University Fest',
            'zone_name': 'Gate 1',
            'severity': 'warning',
        })
        assert adv.status_code == 200
        aid = adv.json()['id']

        # Cannot publish without human approval
        pub_fail = client.post(f'/api/advisories/{aid}/publish')
        assert pub_fail.status_code == 400

        assert client.post(f'/api/advisories/{aid}/approve').status_code == 200
        assert client.post(f'/api/advisories/{aid}/publish').status_code == 200

        # Cleanup created test event
        assert client.delete(f'/api/events/{eid}').status_code == 200
