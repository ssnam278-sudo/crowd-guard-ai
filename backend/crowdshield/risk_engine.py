"""Explainable, configurable weighted pre-event risk assessment engine.

IMPORTANT: This module provides a transparent decision-support indicator for
pre-event readiness planning. It is NOT a trained predictive ML model and does
NOT scientifically predict stampedes or guarantee crowd safety.
"""
from typing import Any, Dict, List, Optional


WEATHER_WEIGHTS = {
    'favourable': 0.15,
    'moderate': 0.45,
    'unfavourable': 0.80,
    'severe': 1.00,
}

TRAFFIC_WEIGHTS = {
    'low': 0.15,
    'moderate': 0.45,
    'heavy': 0.80,
    'gridlock': 1.00,
}

EVENT_TYPE_BASE = {
    'exhibition': 0.25,
    'sports': 0.45,
    'transit': 0.55,
    'concert': 0.70,
    'rally': 0.75,
    'religious': 0.80,
}


def classify_risk(score: float) -> str:
    if score >= 80:
        return 'Critical Readiness Required'
    if score >= 60:
        return 'High Risk'
    if score >= 35:
        return 'Moderate Risk'
    return 'Low Risk'


def _opt_int(payload: Dict[str, Any], key: str, minimum: int = 0) -> Optional[int]:
    val = payload.get(key)
    if val is None or val == '':
        return None
    if isinstance(val, bool):
        raise ValueError(f'{key} must be an integer, not boolean.')
    try:
        parsed = int(val)
    except (TypeError, ValueError) as exc:
        raise ValueError(f'{key} must be a valid integer.') from exc
    if parsed < minimum:
        raise ValueError(f'{key} must be >= {minimum}.')
    return parsed


def evaluate_event_risk(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Compute an explainable 0-100 Pre-Event Readiness Risk Index."""
    missing_fields: List[str] = []
    assumptions: List[str] = [
        'Weighted heuristic scoring model (decision-support only; not a validated stampede probability).',
        'Assumes uniform arrival distribution unless gate/passage bottlenecks are specified.',
    ]

    attendance = _opt_int(payload, 'expected_attendance', minimum=0)
    capacity = _opt_int(payload, 'safe_capacity', minimum=0)
    if attendance is None:
        attendance = 10000
        missing_fields.append('expected_attendance')
        assumptions.append('Missing expected attendance defaulted to 10,000 for baseline estimation.')
    if capacity is None or capacity == 0:
        if capacity is None:
            missing_fields.append('safe_capacity')
            assumptions.append('Missing verified safe capacity assumed equal to expected attendance.')
        capacity = max(attendance, 1)

    entry_gates = _opt_int(payload, 'entry_gates', minimum=0)
    exit_gates = _opt_int(payload, 'exit_gates', minimum=0)
    if entry_gates is None:
        entry_gates = 4
        missing_fields.append('entry_gates')
        assumptions.append('Missing entry_gates defaulted to 4 for baseline estimation.')
    if exit_gates is None:
        exit_gates = 4
        missing_fields.append('exit_gates')
        assumptions.append('Missing exit_gates defaulted to 4 for baseline estimation.')

    narrow_passages = _opt_int(payload, 'narrow_passages', minimum=0)
    if narrow_passages is None:
        narrow_passages = 0

    trained_staff = _opt_int(payload, 'trained_staff', minimum=0)
    if trained_staff is None:
        trained_staff = max(20, int(attendance / 400))
        missing_fields.append('trained_staff')
        assumptions.append('Missing trained staff count estimated at 1 per 400 attendees.')

    medical = _opt_int(payload, 'medical_facilities', minimum=0)
    if medical is None:
        medical = 0
    emergency_nearby = _opt_int(payload, 'emergency_services_nearby', minimum=0)
    if emergency_nearby is None:
        emergency_nearby = 1

    weather = str(payload.get('weather') or 'moderate').lower()
    if weather not in WEATHER_WEIGHTS:
        raise ValueError(f'Unsupported weather value: {weather}')
    traffic = str(payload.get('traffic') or 'moderate').lower()
    if traffic not in TRAFFIC_WEIGHTS:
        raise ValueError(f'Unsupported traffic value: {traffic}')
    event_type = str(payload.get('event_type') or 'concert').lower()
    if event_type not in EVENT_TYPE_BASE:
        raise ValueError(f'Unsupported event_type value: {event_type}')

    simultaneous = _opt_int(payload, 'simultaneous_events', minimum=0) or 0
    historical = _opt_int(payload, 'historical_incidents', minimum=0) or 0

    # 1. Capacity utilisation & severe overcrowding escalation (weight: 45)
    cap_ratio = attendance / max(capacity, 1)
    if cap_ratio <= 1.0:
        cap_points = round(24.0 * max(0.0, (cap_ratio - 0.35) / 0.65), 1)
    else:
        # Non-linear escalation past 100% safe capacity up to 300%
        cap_points = round(24.0 + 21.0 * min(1.0, (cap_ratio - 1.0) / 2.0), 1)

    # 2. Gate & bottleneck infrastructure (weight: 20)
    zero_gate_hazard = entry_gates == 0 or exit_gates == 0
    if zero_gate_hazard:
        gate_pressure = 1.0
        attendees_per_gate = attendance
    else:
        total_gates = entry_gates + exit_gates
        attendees_per_gate = int(attendance / total_gates)
        gate_pressure = min(1.0, attendees_per_gate / 10000.0)
    passage_pressure = min(1.0, narrow_passages / 8.0)
    infra_norm = 0.70 * gate_pressure + 0.30 * passage_pressure
    infra_points = round(infra_norm * 20, 1)

    # 3. Weather & external traffic/simultaneous load (weight: 15)
    w_norm = WEATHER_WEIGHTS[weather]
    t_norm = TRAFFIC_WEIGHTS[traffic]
    sim_norm = min(1.0, simultaneous / 3.0)
    env_norm = 0.40 * w_norm + 0.40 * t_norm + 0.20 * sim_norm
    env_points = round(env_norm * 15, 1)

    # 4. Staffing & emergency readiness deficit (weight: 12)
    recommended_staff = max(25, attendance / 250.0)
    staff_deficit = max(0.0, min(1.0, 1.0 - (trained_staff / recommended_staff)))
    med_deficit = max(0.0, min(1.0, 1.0 - (medical / max(2, attendance / 25000.0))))
    emerg_penalty = 0.0 if emergency_nearby else 0.4
    readiness_norm = min(1.0, 0.55 * staff_deficit + 0.30 * med_deficit + 0.15 * emerg_penalty)
    readiness_points = round(readiness_norm * 12, 1)

    # 5. Event profile & historical incident context (weight: 8)
    type_norm = EVENT_TYPE_BASE[event_type]
    hist_norm = min(1.0, historical / 2.0)
    profile_norm = 0.65 * type_norm + 0.35 * hist_norm
    profile_points = round(profile_norm * 8, 1)

    raw_score = cap_points + infra_points + env_points + readiness_points + profile_points

    # Guardrail floors for severe overcrowding or missing entry/exit gates
    if cap_ratio >= 2.5:
        raw_score = max(raw_score, 88.0)
        assumptions.append('Severe overcrowding (>=250% capacity) triggers Critical Readiness floor.')
    elif cap_ratio >= 1.75:
        raw_score = max(raw_score, 80.0)
        assumptions.append('Severe overcrowding (>=175% capacity) triggers Critical Readiness floor.')
    elif cap_ratio >= 1.25:
        raw_score = max(raw_score, 62.0)
        assumptions.append('Capacity exceedance (>=125%) triggers High Risk floor.')

    if zero_gate_hazard:
        raw_score = max(raw_score, 72.0)
        assumptions.append('Zero entry or exit gates explicitly configured — triggers High Risk egress/access floor.')

    total_score = round(min(100.0, raw_score), 1)
    category = classify_risk(total_score)
    confidence = round(max(0.45, 0.94 - len(missing_fields) * 0.11), 2)

    factors = [
        {
            'key': 'capacity_utilisation',
            'label': 'Capacity Utilisation',
            'points': cap_points,
            'max_points': 45,
            'level': 'High' if cap_ratio >= 1.0 else 'Moderate' if cap_ratio >= 0.70 else 'Low',
            'summary': f'{attendance:,} expected vs {capacity:,} verified capacity ({round(cap_ratio * 100)}%).',
        },
        {
            'key': 'entry_exit_infrastructure',
            'label': 'Entry/Exit & Bottlenecks',
            'points': infra_points,
            'max_points': 20,
            'level': 'High' if (zero_gate_hazard or infra_norm >= 0.65) else 'Moderate' if infra_norm >= 0.35 else 'Low',
            'summary': (
                f'CRITICAL: {entry_gates} entry / {exit_gates} exit gates configured (zero-gate hazard), {narrow_passages} narrow passages.'
                if zero_gate_hazard
                else f'{entry_gates} entry / {exit_gates} exit gates ({attendees_per_gate:,} people/gate), {narrow_passages} narrow passages.'
            ),
        },
        {
            'key': 'weather_and_traffic',
            'label': 'Weather, Traffic & Simultaneous Events',
            'points': env_points,
            'max_points': 15,
            'level': 'High' if env_norm >= 0.65 else 'Moderate' if env_norm >= 0.35 else 'Low',
            'summary': f'Weather: {weather.title()}, Traffic: {traffic.title()}, Nearby simultaneous events: {simultaneous}.',
        },
        {
            'key': 'staffing_emergency_readiness',
            'label': 'Staffing & Medical Readiness',
            'points': readiness_points,
            'max_points': 12,
            'level': 'High' if readiness_norm >= 0.60 else 'Moderate' if readiness_norm >= 0.30 else 'Low',
            'summary': f'{trained_staff} trained staff (target ~{int(recommended_staff)}), {medical} medical posts.',
        },
        {
            'key': 'event_profile_history',
            'label': 'Event Type & Historical Context',
            'points': profile_points,
            'max_points': 8,
            'level': 'High' if profile_norm >= 0.65 else 'Moderate' if profile_norm >= 0.35 else 'Low',
            'summary': f'{event_type.title()} gathering; {historical} prior recorded crowd-safety incident(s).',
        },
    ]

    recommendations: List[str] = []
    if zero_gate_hazard:
        recommendations.append('CRITICAL: Venue has 0 entry or exit gates configured — do not open without verified entry and egress gates.')
    if cap_ratio >= 1.25:
        recommendations.append(f'Attendance exceeds verified capacity ({round(cap_ratio * 100)}%) — cap ticket/entry volume or expand verified venue footprint.')
    elif cap_ratio >= 0.85:
        recommendations.append('Review entry pacing and consider staggered arrival windows to avoid exceeding verified safe capacity.')
    if infra_norm >= 0.45 and not zero_gate_hazard:
        recommendations.append('Review entry and exit gate arrangements and deploy clear queuing lanes ahead of narrow passages.')
    if readiness_norm >= 0.35:
        recommendations.append(f'Increase trained crowd-management personnel toward ~{int(recommended_staff)} and verify medical assistance points.')
    if weather in ('unfavourable', 'severe'):
        recommendations.append('Prepare weather-resilient queuing shelters and slip-prevention measures at open concourses.')
    if traffic in ('heavy', 'gridlock') or simultaneous > 0:
        recommendations.append('Coordinate with local traffic & transit authorities on approach-road bottlenecks and shuttle staging.')
    if total_score >= 60:
        recommendations.append('Activate enhanced zone-level monitoring and prepare operator-approved bilingual public advisories in advance.')
    if not recommendations:
        recommendations.append('Maintain standard baseline zone monitoring and pre-brief venue stewards before gate opening.')

    return {
        'score': total_score,
        'category': category,
        'confidence': confidence,
        'factors': factors,
        'recommendations': recommendations,
        'missing_fields': missing_fields,
        'assumptions': assumptions,
        'disclaimer': 'Decision-support indicator only — not a scientifically validated probability of a stampede.',
    }
