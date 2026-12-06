export type PageId =
  | 'overview'
  | 'events'
  | 'radar'
  | 'live'
  | 'alerts'
  | 'prevention'
  | 'simulator'
  | 'reports'
  | 'settings';

export type OperatorRole =
  | 'Admin'
  | 'Control Room Operator'
  | 'Event Organiser'
  | 'Viewer / Judge';

export interface RiskFactor {
  key: string;
  label: string;
  points: number;
  max_points: number;
  level: 'Low' | 'Moderate' | 'High';
  summary: string;
}

export interface RiskAssessment {
  score: number;
  category: 'Low Risk' | 'Moderate Risk' | 'High Risk' | 'Critical Readiness Required';
  confidence: number;
  factors: RiskFactor[];
  recommendations: string[];
  missing_fields: string[];
  assumptions: string[];
  disclaimer: string;
}

export interface CrowdEvent {
  id: string;
  name: string;
  event_type: string;
  city: string;
  venue: string;
  lat: number;
  lng: number;
  event_date: string;
  duration_hours: number;
  expected_attendance: number;
  safe_capacity: number;
  entry_gates: number;
  exit_gates: number;
  narrow_passages: number;
  trained_staff: number;
  medical_facilities: number;
  emergency_services_nearby: number;
  weather: string;
  traffic: string;
  simultaneous_events: number;
  historical_incidents: number;
  risk_score: number;
  risk_category: string;
  data_confidence: number;
  risk_breakdown: RiskFactor[];
  recommendations: string[];
  missing_fields: string[];
  enhanced_monitoring: number | boolean;
  status: string;
  data_source: string;
  created_at: number;
}

export interface Zone {
  id: string;
  name: string;
  polygon: number[][];
  warning: number;
  alert: number;
  duration: number;
  recovery: number;
  area_sqm?: number;
}

export interface Box {
  box: number[];
  id: number;
  confidence: number;
}

export interface AlertItem {
  id: string;
  event_id: string;
  zone: string;
  zone_name: string;
  source: string;
  data_source: string;
  confidence: number;
  severity: 'warning' | 'critical' | string;
  explanation: string;
  recommended_action: string;
  activated: number;
  media_time?: number | null;
  occupancy: number;
  peak: number;
  acknowledged: number;
  acknowledged_by?: string;
  acknowledged_at?: number;
  resolved: number;
  resolved_by?: string;
  resolved_at?: number;
  resolution_kind?: string;
  operator_note?: string;
  snapshot?: string;
}

export interface Advisory {
  id: string;
  event_id: string;
  event_name: string;
  zone_name: string;
  severity: string;
  message_en: string;
  message_hi: string;
  status: 'draft' | 'approved' | 'published';
  created_by: string;
  approved_by?: string;
  approved_at?: number;
  published_at?: number;
  created_at: number;
}

export interface RadarWatch {
  id: string;
  title: string;
  city: string;
  lat: number;
  lng: number;
  radius_km: number;
  start_window: string;
  end_window: string;
  reason: string;
  active: number;
  created_by: string;
}

export interface DemoZoneTick {
  id: string;
  name: string;
  count: number;
  warning: number;
  alert: number;
  capacity: number;
  density_pct: number;
  state: 'below' | 'warning' | 'alert';
  flow_speed: number;
  turbulence: number;
  unusual_movement: boolean;
}

export interface DemoTick {
  scenario: {
    id: string;
    label: string;
    event_id: string;
    event_name: string;
    city: string;
    description: string;
  };
  tick: number;
  timestamp: number;
  data_source: string;
  confidence: number;
  total_people: number;
  flow_speed: number;
  turbulence: number;
  unusual_movement: boolean;
  zones: DemoZoneTick[];
  alerts: Array<{
    id: string;
    zone: string;
    zone_name: string;
    severity: string;
    occupancy: number;
    explanation: string;
    recommended_action: string;
  }>;
  disclaimer: string;
}

export interface AuditLog {
  id: string;
  actor: string;
  role: string;
  action: string;
  target: string;
  details: string;
  timestamp: number;
}
