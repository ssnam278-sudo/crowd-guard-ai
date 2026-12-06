import { useEffect, useState } from 'react';
import { CheckCircle2, Download, FileBarChart } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiFetch } from '../api';
import { CrowdEvent } from '../types';

export default function EventReports() {
  const [events, setEvents] = useState<CrowdEvent[]>([]);
  const [eventId, setEventId] = useState('');
  const [report, setReport] = useState<any>(null);

  useEffect(() => {
    apiFetch<CrowdEvent[]>('/events').then((evs) => {
      setEvents(evs);
      const completed = evs.find((e) => e.id === localStorage.getItem('crowdguard.selectedEventId')) || evs.find((e) => e.status === 'completed') || evs[0];
      if (completed) setEventId(completed.id);
    });
  }, []);

  useEffect(() => {
    if (!eventId) return;
    apiFetch(`/reports/${eventId}`).then(setReport);
  }, [eventId]);

  const chartData = (report?.density_trends || []).map((h: any) => ({
    t: new Date(h.timestamp * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    occupancy: h.occupancy,
    zone: h.zone_name,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Post-Event Intelligence & Reports</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Stage 3 (After Event): Crowd-density trends, congested locations, alert response timelines, and future planning learnings.
          </p>
        </div>
        <div className="flex gap-2">
          <select
            value={eventId}
            onChange={(e) => { setEventId(e.target.value); localStorage.setItem('crowdguard.selectedEventId', e.target.value); }}
            className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-slate-100"
          >
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>{ev.name}</option>
            ))}
          </select>
          <button
            onClick={() => (location.href = '/api/alerts.csv')}
            className="px-3.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white flex items-center gap-1.5"
          >
            <Download size={14} /> Export CSV
          </button>
        </div>
      </div>

      {report && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-4">
              <div className="text-xs text-slate-400">Peak Observed Zone Occupancy</div>
              <div className="text-2xl font-mono font-bold text-white mt-1">{report.summary.peak_observed_occupancy}</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-4">
              <div className="text-xs text-slate-400">Average Zone Occupancy</div>
              <div className="text-2xl font-mono font-bold text-cyan-300 mt-1">{report.summary.average_zone_occupancy}</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-4">
              <div className="text-xs text-slate-400">Alerts Acknowledged</div>
              <div className="text-2xl font-mono font-bold text-emerald-300 mt-1">
                {report.summary.acknowledged_alerts} / {report.summary.total_alerts}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-4">
              <div className="text-xs text-slate-400">Congested Zones Flagged</div>
              <div className="text-sm font-semibold text-amber-300 mt-2">
                {report.summary.congested_zones.length ? report.summary.congested_zones.join(', ') : 'None'}
              </div>
            </div>
          </div>

          <section className="rounded-xl border border-slate-800 bg-[#0d1925] p-5">
            <h2 className="text-sm font-semibold text-white mb-3">Incident response timeline</h2>
            {report.alerts.length === 0 ? <p className="text-xs text-slate-400">No incidents recorded for this event</p> : report.alerts.map((incident: any) => (
              <div key={incident.id} className="border-t border-slate-800 py-3 text-xs text-slate-300">
                <strong>{incident.zone_name}</strong> · {incident.data_source} · {incident.severity}
                <div className="mt-1 text-slate-400">Detected {new Date(incident.activated * 1000).toLocaleString()} → {incident.acknowledged_at ? `Acknowledged after ${incident.seconds_to_acknowledge}s` : 'Awaiting acknowledgement'} → {incident.resolved_at ? `${incident.resolution_kind || 'Resolved'} at ${new Date(incident.resolved_at * 1000).toLocaleTimeString()}` : 'Open'}</div>
                <div className="mt-1 text-slate-400">Telegram: {incident.notification_status}{incident.operator_note ? ` · Note: ${incident.operator_note}` : ''}</div>
              </div>
            ))}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#0d1925] p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-white mb-3">
                <FileBarChart size={16} className="text-cyan-400" /> Post-Event Crowd Density Trend ({report.event.data_source})
              </div>
              {chartData.length === 0 ? (
                <div className="h-64 flex flex-col items-center justify-center text-center border border-dashed border-slate-800 rounded-lg p-4">
                  <FileBarChart size={28} className="text-slate-600 mb-2" />
                  <div className="text-xs font-semibold text-slate-300">No telemetry recorded for this event yet</div>
                  <p className="text-[11px] text-slate-500 mt-1 max-w-sm">
                    Density trends appear only after live or simulated monitoring observations are logged for this specific event.
                  </p>
                </div>
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData}>
                      <CartesianGrid stroke="#1b2a38" vertical={false} />
                      <XAxis dataKey="t" tick={{ fill: '#687b8c', fontSize: 10 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: '#687b8c', fontSize: 10 }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={{ background: '#0d1925', border: '1px solid #334155', fontSize: 11 }} />
                      <Area type="monotone" dataKey="occupancy" stroke="#22d3ee" fill="#22d3ee33" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0d1925] p-5 space-y-3">
              <h3 className="text-sm font-semibold text-white">Anonymised Learnings for Future Events</h3>
              <ul className="space-y-2.5">
                {(report.learnings || []).map((item: string, i: number) => (
                  <li key={i} className="p-3 rounded-lg bg-slate-900/60 border border-slate-800 text-xs text-slate-300 flex items-start gap-2">
                    <CheckCircle2 size={14} className="text-emerald-400 mt-0.5 shrink-0" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
