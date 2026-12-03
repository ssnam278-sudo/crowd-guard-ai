import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  MapPin,
  Radar,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { apiFetch } from '../api';
import { AuditLog, PageId } from '../types';

interface Props {
  onNavigate: (page: PageId) => void;
  activeScenario: string;
  onActivateScenario: (scenario: 'normal' | 'rising' | 'critical') => void;
}

export default function OverviewDashboard({ onNavigate, activeScenario, onActivateScenario }: Props) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    const load = () =>
      apiFetch('/overview')
        .then((d) => mounted && setData(d))
        .finally(() => mounted && setLoading(false));
    load();
    const t = setInterval(load, 4000);
    return () => {
      mounted = false;
      clearInterval(t);
    };
  }, [activeScenario]);

  const badgeColor = (cat: string) => {
    if (cat.includes('Critical')) return 'bg-rose-500/15 text-rose-300 border-rose-500/40';
    if (cat.includes('High')) return 'bg-amber-500/15 text-amber-300 border-amber-500/40';
    if (cat.includes('Moderate')) return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40';
    return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40';
  };

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="rounded-xl border border-cyan-500/25 bg-gradient-to-r from-[#0d1e2e] via-[#0e2436] to-[#0c1a27] p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-widest text-cyan-300">
            <Sparkles size={14} /> Proactive Crowd-Safety Command Platform
          </div>
          <h1 className="text-2xl font-bold text-white mt-1">
            CrowdGuard AI — Predict Before. Prevent Early. Protect Everyone.
          </h1>
          <p className="text-xs text-slate-300 mt-1 max-w-2xl">
            Combining explainable pre-event readiness intelligence with real-time computer vision (YOLO11n + ByteTrack + Optical Flow) and responsible human-in-the-loop advisories.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => onNavigate('events')}
            className="px-3.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white flex items-center gap-1.5"
          >
            Register Event <ArrowRight size={14} />
          </button>
          <button
            onClick={() => onNavigate('live')}
            className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-semibold text-slate-100 flex items-center gap-1.5"
          >
            Open Live Monitor <Activity size={14} />
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-4">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Total Registered Events</span>
            <CalendarClock size={16} className="text-cyan-400" />
          </div>
          <div className="text-3xl font-mono font-bold text-white mt-2">
            {loading ? '—' : data?.total_events ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            {data?.enhanced_monitoring_events ?? 0} with enhanced monitoring active
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-4">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>High Readiness Required</span>
            <ShieldAlert size={16} className="text-amber-400" />
          </div>
          <div className="text-3xl font-mono font-bold text-amber-300 mt-2">
            {loading ? '—' : data?.high_readiness_events ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Pre-event risk index &ge; 60 (decision-support)
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-4">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Active Monitoring Zones</span>
            <Radar size={16} className="text-emerald-400" />
          </div>
          <div className="text-3xl font-mono font-bold text-emerald-300 mt-2">
            {loading ? '—' : data?.active_monitoring_zones ?? 4}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            {data?.active_radar_watches ?? 0} regional radar watch(es) active
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-4">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Current Active Alerts</span>
            <AlertTriangle size={16} className="text-rose-400" />
          </div>
          <div className="text-3xl font-mono font-bold text-rose-300 mt-2">
            {loading ? '—' : data?.active_alerts ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            {data?.pending_advisories ?? 0} advisory draft(s) awaiting operator approval
          </div>
        </div>
      </div>

      {/* 3-Scenario Judge Demo Bar */}
      <div className="rounded-xl border border-amber-500/25 bg-[#121c27] p-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-amber-300 flex items-center gap-2">
              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-[10px] font-mono">DEMO MODE</span>
              One-Click Hackathon Judge Scenarios
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Switch between simulated crowd conditions without external CCTV. All simulated metrics are clearly labelled DEMO DATA.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(['normal', 'rising', 'critical'] as const).map((sc) => (
              <button
                key={sc}
                onClick={() => {
                  onActivateScenario(sc);
                  onNavigate('live');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                  activeScenario === sc
                    ? 'bg-cyan-600/25 border-cyan-400 text-cyan-200'
                    : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {sc === 'normal' ? '1. Normal Gathering' : sc === 'rising' ? '2. Rising Congestion' : '3. Critical Pressure'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Regional Risk Overview */}
        <div className="lg:col-span-2 rounded-xl border border-slate-800 bg-[#0d1925] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">Regional Pre-Event Readiness Overview</h2>
              <p className="text-[11px] text-slate-400">Sorted by explainable pre-event risk index</p>
            </div>
            <button
              onClick={() => onNavigate('radar')}
              className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
            >
              Open Risk Radar <MapPin size={13} />
            </button>
          </div>
          <div className="divide-y divide-slate-800/80">
            {(data?.top_events || []).map((ev: any) => (
              <div key={ev.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-900/40">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-slate-100">{ev.name}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                      {ev.data_source}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {ev.venue}, {ev.city} · {ev.event_date}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${badgeColor(ev.risk_category)}`}>
                    {ev.risk_score}/100 · {ev.risk_category}
                  </span>
                  {ev.enhanced_monitoring && (
                    <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 text-[10px] font-mono">
                      WATCH ON
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Activity & Responsible AI */}
        <div className="rounded-xl border border-slate-800 bg-[#0d1925] overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">Operator Audit Trail</h2>
              <p className="text-[11px] text-slate-400">Human-in-the-loop accountability</p>
            </div>
            <ShieldCheck size={16} className="text-emerald-400" />
          </div>
          <div className="divide-y divide-slate-800/80 flex-1 max-h-80 overflow-y-auto">
            {(data?.recent_activity || []).map((log: AuditLog) => (
              <div key={log.id} className="px-4 py-2.5 text-xs">
                <div className="flex items-center justify-between text-slate-300 font-medium">
                  <span>{log.action}</span>
                  <span className="text-[10px] font-mono text-slate-500">
                    {new Date(log.timestamp * 1000).toLocaleTimeString()}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 truncate">
                  {log.actor} ({log.role}) · {log.target}
                </div>
              </div>
            ))}
          </div>
          <div className="p-3 border-t border-slate-800 bg-slate-900/50 text-[11px] text-slate-400">
            Decision-support only: no facial recognition, no demographic profiling, and all public advisories require human operator approval.
          </div>
        </div>
      </div>
    </div>
  );
}
