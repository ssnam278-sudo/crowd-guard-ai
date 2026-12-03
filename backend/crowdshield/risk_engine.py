"""Explainable, configurable weighted pre-event risk assessment engine.

IMPORTANT: This module provides a transparent decision-support indicator for
pre-event readiness planning. It is NOT a trained predictive ML model and does
NOT scientifically predict stampedes or guarantee crowd safety.
"""
from typing import Any, Dict, List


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


def evaluate_event_risk(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Compute an explainable 0-100 Pre-Event Readiness Risk Index."""
    missing_fields: List[str] = []
    assumptions: List[str] = [
        'Weighted heuristic scoring model (decision-support only; not a validated stampede probability).',
        'Assumes uniform arrival distribution unless gate/passage bottlenecks are specified.',
    ]

    attendance = payload.get('expected_attendance')
    capacity = payload.get('safe_capacity')
    if not attendance or attendance <= 0:
        attendance = 10000
        missing_fields.append('expected_attendance')
        assumptions.append('Missing expected attendance defaulted to 10,000 for baseline estimation.')
    if not capacity or capacity <= 0:
        capacity = attendance
        missing_fields.append('safe_capacity')
        assumptions.append('Missing verified safe capacity assumed equal to expected attendance.')

    entry_gates = payload.get('entry_gates')
    exit_gates = payload.get('exit_gates')
    if not entry_gates or entry_gates <= 0:
        entry_gates = 4
        missing_fields.append('entry_gates')
    if not exit_gates or exit_gates <= 0:
        exit_gates = 4
        missing_fields.append('exit_gates')

    narrow_passages = int(payload.get('narrow_passages') or 0)
    trained_staff = payload.get('trained_staff')
    if trained_staff is None or trained_staff < 0:
        trained_staff = max(20, int(attendance / 400))
        missing_fields.append('trained_staff')
        assumptions.append('Missing trained staff count estimated at 1 per 400 attendees.')

    medical = int(payload.get('medical_facilities') or 0)
    emergency_nearby = int(payload.get('emergency_services_nearby') if payload.get('emergency_services_nearby') is not None else 1)
    weather = str(payload.get('weather') or 'moderate').lower()
    traffic = str(payload.get('traffic') or 'moderate').lower()
    event_type = str(payload.get('event_type') or 'concert').lower()
    simultaneous = int(payload.get('simultaneous_events') or 0)
    historical = int(payload.get('historical_incidents') or 0)

    # 1. Capacity utilisation (weight: 30)
    cap_ratio = attendance / max(capacity, 1)
    cap_norm = min(1.0, max(0.0, (cap_ratio - 0.35) / 0.95))
    cap_points = round(cap_norm * 30, 1)

    # 2. Gate & bottleneck infrastructure (weight: 22)
    total_gates = max(entry_gates + exit_gates, 1)
    attendees_per_gate = attendance / total_gates
    gate_pressure = min(1.0, attendees_per_gate / 12000.0)
    passage_pressure = min(1.0, narrow_passages / 8.0)
    infra_norm = 0.65 * gate_pressure + 0.35 * passage_pressure
    infra_points = round(infra_norm * 22, 1)

    # 3. Weather & external traffic/simultaneous load (weight: 20)
    w_norm = WEATHER_WEIGHTS.get(weather, 0.5)
    t_norm = TRAFFIC_WEIGHTS.get(traffic, 0.5)
    sim_norm = min(1.0, simultaneous / 3.0)
    env_norm = 0.40 * w_norm + 0.40 * t_norm + 0.20 * sim_norm
    env_points = round(env_norm * 20, 1)

    # 4. Staffing & emergency readiness deficit (weight: 16)
    recommended_staff = max(25, attendance / 250.0)
    staff_deficit = max(0.0, min(1.0, 1.0 - (trained_staff / recommended_staff)))
    med_deficit = max(0.0, min(1.0, 1.0 - (medical / max(2, attendance / 25000.0))))
    emerg_penalty = 0.0 if emergency_nearby else 0.4
    readiness_norm = min(1.0, 0.55 * staff_deficit + 0.30 * med_deficit + 0.15 * emerg_penalty)
    readiness_points = round(readiness_norm * 16, 1)

    # 5. Event profile & historical incident context (weight: 12)
    type_norm = EVENT_TYPE_BASE.get(event_type, 0.5)
    hist_norm = min(1.0, historical / 2.0)
    profile_norm = 0.65 * type_norm + 0.35 * hist_norm
    profile_points = round(profile_norm * 12, 1)

    total_score = round(min(100.0, cap_points + infra_points + env_points + readiness_points + profile_points), 1)
    category = classify_risk(total_score)

    # Confidence decreases if critical fields were missing
    confidence = round(max(0.45, 0.94 - len(missing_fields) * 0.11), 2)

    factors = [
        {
            'key': 'capacity_utilisation',
            'label': 'Capacity Utilisation',
            'points': cap_points,
            'max_points': 30,
            'level': 'High' if cap_ratio >= 0.95 else 'Moderate' if cap_ratio >= 0.70 else 'Low',
            'summary': f'{attendance:,} expected vs {capacity:,} verified capacity ({round(cap_ratio * 100)}%).',
        },
        {
            'key': 'entry_exit_infrastructure',
            'label': 'Entry/Exit & Bottlenecks',
            'points': infra_points,
            'max_points': 22,
            'level': 'High' if infra_norm >= 0.65 else 'Moderate' if infra_norm >= 0.35 else 'Low',
            'summary': f'{entry_gates} entry / {exit_gates} exit gates ({int(attendees_per_gate):,} people/gate), {narrow_passages} narrow passages.',
        },
        {
            'key': 'weather_and_traffic',
            'label': 'Weather, Traffic & Simultaneous Events',
            'points': env_points,
            'max_points': 20,
            'level': 'High' if env_norm >= 0.65 else 'Moderate' if env_norm >= 0.35 else 'Low',
            'summary': f'Weather: {weather.title()}, Traffic: {traffic.title()}, Nearby simultaneous events: {simultaneous}.',
        },
        {
            'key': 'staffing_emergency_readiness',
            'label': 'Staffing & Medical Readiness',
            'points': readiness_points,
            'max_points': 16,
            'level': 'High' if readiness_norm >= 0.60 else 'Moderate' if readiness_norm >= 0.30 else 'Low',
            'summary': f'{trained_staff} trained staff (target ~{int(recommended_staff)}), {medical} medical posts.',
        },
        {
            'key': 'event_profile_history',
            'label': 'Event Type & Historical Context',
            'points': profile_points,
            'max_points': 12,
            'level': 'High' if profile_norm >= 0.65 else 'Moderate' if profile_norm >= 0.35 else 'Low',
            'summary': f'{event_type.title()} gathering; {historical} prior recorded crowd-safety incident(s).',
        },
    ]

    recommendations: List[str] = []
    if cap_ratio >= 0.85:
        recommendations.append('Review entry pacing and consider staggered arrival windows to avoid exceeding verified safe capacity.')
    if infra_norm >= 0.45:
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
