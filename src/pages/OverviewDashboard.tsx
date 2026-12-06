import { useEffect, useState } from 'react';
import { ArrowRight, MapPin } from 'lucide-react';
import { apiFetch } from '../api';
import { AuditLog, PageId } from '../types';

interface Props {
  onNavigate: (page: PageId) => void;
  activeScenario: string;
  onActivateScenario: (scenario: 'normal' | 'rising' | 'critical') => void;
}

interface OverviewEvent {
  id: string;
  name: string;
  venue: string;
  city: string;
  event_date: string;
  risk_score: number;
  risk_category: string;
  enhanced_monitoring: boolean;
  data_source: string;
}

interface OverviewData {
  total_events: number;
  enhanced_monitoring_events: number;
  high_readiness_events: number;
  active_monitoring_zones: number;
  active_radar_watches: number;
  active_alerts: number;
  pending_advisories: number;
  top_events: OverviewEvent[];
  recent_activity: AuditLog[];
}

const scenarios = [
  { id: 'normal', title: 'Normal gathering', detail: 'Steady occupancy' },
  { id: 'rising', title: 'Rising congestion', detail: 'Pressure building' },
  { id: 'critical', title: 'Critical pressure', detail: 'Immediate review' },
] as const;

export default function OverviewDashboard({ onNavigate, activeScenario, onActivateScenario }: Props) {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    const load = () => apiFetch<OverviewData>('/overview')
      .then((result) => { if (mounted) setData(result); })
      .catch(() => { if (mounted) setData(null); })
      .finally(() => { if (mounted) setLoading(false); });
    load();
    const timer = setInterval(load, 4000);
    return () => { mounted = false; clearInterval(timer); };
  }, [activeScenario]);

  const value = (n?: number) => loading ? '—' : (n ?? 0).toLocaleString();
  const events = data?.top_events ?? [];
  const activity = data?.recent_activity ?? [];

  return (
    <div className="cg-overview">
      <section className="cg-overview-heading">
        <div>
          <div className="cg-kicker"><span className="cg-live-mark" /> Control room / Overview</div>
          <h1>Crowd safety overview</h1>
          <p>Event readiness, live monitoring, and operator decisions in one view</p>
        </div>
        <div className="cg-heading-actions">
          <button className="cg-button cg-button-secondary" onClick={() => onNavigate('live')}>Open live monitor</button>
          <button className="cg-button cg-button-primary" onClick={() => onNavigate('events')}>Register event <ArrowRight size={16} /></button>
        </div>
      </section>

      <section className="cg-metrics" aria-label="Current operations">
        <div className="cg-metric"><span>Registered events</span><strong>{value(data?.total_events)}</strong><small>{value(data?.enhanced_monitoring_events)} under enhanced monitoring</small></div>
        <div className="cg-metric"><span>High readiness</span><strong>{value(data?.high_readiness_events)}</strong><small>Risk index 60 or above</small></div>
        <div className="cg-metric"><span>Monitoring zones</span><strong>{value(data?.active_monitoring_zones)}</strong><small>{value(data?.active_radar_watches)} regional watches</small></div>
        <div className="cg-metric cg-metric-alert"><span>Active alerts</span><strong>{value(data?.active_alerts)}</strong><small>{value(data?.pending_advisories)} advisories awaiting approval</small></div>
      </section>

      <div className="cg-overview-grid">
        <section className="cg-risk-panel">
          <div className="cg-panel-heading">
            <div><div className="cg-section-index">01 / Before the event</div><h2>Readiness by event</h2><p>Highest risk first · threshold at 60</p></div>
            <button className="cg-text-button" onClick={() => onNavigate('radar')}>Regional radar <MapPin size={15} /></button>
          </div>
          <div className="cg-risk-head"><span>Event / location</span><span>Risk index</span><span>Status</span></div>
          {events.length === 0 ? <div className="cg-empty">No registered events yet. Register an event to see its readiness index here.</div> : events.map((event) => {
            const score = Math.max(0, Math.min(100, Number(event.risk_score) || 0));
            const elevated = score >= 60;
            return <div className="cg-risk-row" key={event.id}>
              <div className="cg-event-name"><strong>{event.name}</strong><span>{event.venue}, {event.city} · {event.event_date}</span></div>
              <div className="cg-risk-value"><strong className={elevated ? 'is-elevated' : ''}>{score}<small> / 100</small></strong><div className="cg-risk-track" aria-label={`Risk index ${score} out of 100; threshold 60`}><span style={{ width: `${score}%` }} className={elevated ? 'is-elevated' : ''} /><i /></div></div>
              <div className="cg-event-status"><span className={elevated ? 'is-elevated' : ''}>{event.risk_category}</span>{event.enhanced_monitoring && <small>Watch active</small>}</div>
            </div>;
          })}
          <div className="cg-risk-foot"><span className="cg-threshold-key" /> 60 marks elevated readiness · scores support operator decisions</div>
        </section>

        <aside className="cg-activity-panel">
          <div className="cg-panel-heading"><div><div className="cg-section-index">02 / Accountability</div><h2>Operator activity</h2><p>Recent decisions and actions</p></div></div>
          <div className="cg-activity-list">{activity.length === 0 ? <div className="cg-empty">No operator actions recorded yet.</div> : activity.map((entry) => <div className="cg-activity-row" key={entry.id}><div><strong>{entry.action}</strong><time>{new Date(entry.timestamp * 1000).toLocaleTimeString()}</time></div><p>{entry.actor} · {entry.target}</p></div>)}</div>
          <div className="cg-activity-foot">Public advisories require operator approval. No facial recognition or demographic profiling.</div>
        </aside>
      </div>

      <section className="cg-scenario-panel">
        <div><div className="cg-section-index">03 / Simulation</div><h2>Explore crowd conditions</h2><p>Demo data · select a scenario to open the live monitor</p></div>
        <div className="cg-scenario-list">{scenarios.map((scenario, index) => <button key={scenario.id} className={`cg-scenario ${activeScenario === scenario.id ? 'is-selected' : ''}`} onClick={() => { onActivateScenario(scenario.id); onNavigate('live'); }}><span>0{index + 1}</span><strong>{scenario.title}</strong><small>{scenario.detail}</small><ArrowRight size={15} /></button>)}</div>
      </section>
    </div>
  );
}
