"""Ready-to-run Demo Scenario Simulator (explicitly tagged DEMO DATA)."""
import math
import time
import uuid
from typing import Any, Dict, List


SCENARIO_META = {
    'normal': {
        'id': 'normal',
        'label': 'Scenario 1: Normal Gathering',
        'event_id': 'evt-delhi-station',
        'event_name': 'New Delhi Rail Concourse Holiday Surge',
        'city': 'New Delhi',
        'description': 'Moderate crowd density, smooth directional movement, low risk, no critical alerts.',
        'base_load': 0.35,
        'flow_speed': 0.42,
        'turbulence': 0.12,
    },
    'rising': {
        'id': 'rising',
        'label': 'Scenario 2: Rising Crowd Congestion',
        'event_id': 'evt-lucknow-concert',
        'event_name': 'Gomti Riverfront Mega Music Concert',
        'city': 'Lucknow',
        'description': 'Increasing attendance; Main Entrance becomes congested, warning generated, preventive suggestions shown.',
        'base_load': 0.72,
        'flow_speed': 0.58,
        'turbulence': 0.38,
    },
    'critical': {
        'id': 'critical',
        'label': 'Scenario 3: Critical Crowd Pressure',
        'event_id': 'evt-varanasi-ghat',
        'event_name': 'Dev Deepawali Ghat Congregation',
        'city': 'Varanasi',
        'description': 'Simulated high-density condition with unusual movement indicators, critical operator alert, and map highlight.',
        'base_load': 0.96,
        'flow_speed': 0.84,
        'turbulence': 0.79,
    },
}

DEMO_ZONES = [
    {'id': 'demo-gate-a', 'name': 'Main Entrance Gate A', 'warning': 18, 'alert': 26, 'capacity': 32},
    {'id': 'demo-stage-front', 'name': 'Stage / Front Concourse', 'warning': 24, 'alert': 34, 'capacity': 40},
    {'id': 'demo-passage-b', 'name': 'Narrow Passage B', 'warning': 12, 'alert': 18, 'capacity': 22},
    {'id': 'demo-exit-c', 'name': 'South Exit Corridor', 'warning': 16, 'alert': 24, 'capacity': 30},
]


class DemoSimulator:
    def __init__(self) -> None:
        self.active_scenario: str = 'normal'
        self.tick_count: int = 0
        self.started_at: float = time.time()

    def set_scenario(self, name: str) -> Dict[str, Any]:
        if name not in SCENARIO_META:
            name = 'normal'
        self.active_scenario = name
        self.tick_count = 0
        self.started_at = time.time()
        return self.step()

    def step(self) -> Dict[str, Any]:
        self.tick_count += 1
        meta = SCENARIO_META[self.active_scenario]
        t = self.tick_count
        wave = 0.5 + 0.5 * math.sin(t * 0.45)

        zones_out: List[Dict[str, Any]] = []
        total_people = 0
        alerts_triggered: List[Dict[str, Any]] = []

        for idx, z in enumerate(DEMO_ZONES):
            if self.active_scenario == 'normal':
                ratio = 0.28 + 0.14 * math.sin(t * 0.3 + idx)
            elif self.active_scenario == 'rising':
                # Zone 0 (Main Entrance) & Zone 2 (Narrow Passage) ramp up
                ramp = min(0.95, 0.55 + t * 0.04) if idx in (0, 2) else 0.48 + 0.1 * wave
                ratio = ramp
            else:
                # Critical pressure across multiple zones
                ratio = min(1.15, 0.86 + 0.18 * math.sin(t * 0.6 + idx)) if idx in (0, 1, 2) else 0.72 + 0.1 * wave

            count = max(2, int(round(z['capacity'] * ratio)))
            total_people += count

            if count >= z['alert']:
                state = 'alert'
            elif count >= z['warning']:
                state = 'warning'
            else:
                state = 'below'

            flow_mag = round(meta['flow_speed'] + 0.08 * math.cos(t * 0.5 + idx), 2)
            turbulence = round(min(1.0, meta['turbulence'] + (0.12 if state == 'alert' else 0.0)), 2)

            zones_out.append({
                'id': z['id'],
                'name': z['name'],
                'count': count,
                'warning': z['warning'],
                'alert': z['alert'],
                'capacity': z['capacity'],
                'density_pct': min(120, int(round((count / z['capacity']) * 100))),
                'state': state,
                'flow_speed': flow_mag,
                'turbulence': turbulence,
                'unusual_movement': turbulence >= 0.65,
            })

            if state in ('warning', 'alert') and (self.active_scenario != 'normal'):
                sev = 'critical' if (self.active_scenario == 'critical' and state == 'alert') else 'warning'
                alerts_triggered.append({
                    'id': f"demo-{self.active_scenario}-{z['id']}",
                    'zone': z['id'],
                    'zone_name': z['name'],
                    'severity': sev,
                    'occupancy': count,
                    'explanation': (
                        f"Simulated {sev} condition in {z['name']}: {count} people "
                        f"({'unusual movement turbulence ' + str(turbulence) if turbulence >= 0.65 else 'rising density'})."
                    ),
                    'recommended_action': (
                        'Review zone feed, deploy trained stewards to pace entry, and prepare operator-approved public advisory.'
                        if sev == 'critical'
                        else 'Monitor approach flow and open auxiliary queuing lanes if density continues rising.'
                    ),
                })

        return {
            'scenario': meta,
            'tick': t,
            'timestamp': time.time(),
            'data_source': 'DEMO DATA',
            'confidence': 0.92,
            'total_people': total_people,
            'flow_speed': round(meta['flow_speed'], 2),
            'turbulence': round(meta['turbulence'], 2),
            'unusual_movement': meta['turbulence'] >= 0.65,
            'zones': zones_out,
            'alerts': alerts_triggered,
            'disclaimer': 'DEMO DATA — Simulated crowd conditions for hackathon demonstration; not real camera detections.',
        }


simulator = DemoSimulator()
