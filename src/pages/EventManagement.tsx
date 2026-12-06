import { FormEvent, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { apiFetch } from '../api';
import { CrowdEvent } from '../types';

const CITY_PRESETS: Record<string, { lat: number; lng: number }> = {
  Lucknow: { lat: 26.8467, lng: 80.9462 },
  Varanasi: { lat: 25.3069, lng: 83.0104 },
  'New Delhi': { lat: 28.6429, lng: 77.2191 },
  Mumbai: { lat: 18.9389, lng: 72.8258 },
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Jaipur: { lat: 26.9124, lng: 75.7873 },
};

export default function EventManagement() {
  const [events, setEvents] = useState<CrowdEvent[]>([]);
  const [selected, setSelected] = useState<CrowdEvent | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    name: '',
    event_type: 'concert',
    city: 'Lucknow',
    venue: '',
    event_date: '2026-12-20 18:00',
    duration_hours: 4,
    expected_attendance: 45000,
    safe_capacity: 40000,
    entry_gates: 5,
    exit_gates: 5,
    narrow_passages: 3,
    trained_staff: 120,
    medical_facilities: 2,
    weather: 'moderate',
    traffic: 'heavy',
    simultaneous_events: 1,
    historical_incidents: 0,
  });

  const loadEvents = async () => {
    const list = await apiFetch<CrowdEvent[]>('/events');
    setEvents(list);
    if (!selected && list.length > 0) setSelected(list[0]);
  };

  useEffect(() => {
    loadEvents().catch((e) => setError(e.message));
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const coords = CITY_PRESETS[form.city] || { lat: 26.8467, lng: 80.9462 };
      const created = await apiFetch<CrowdEvent>('/events', {
        method: 'POST',
        body: JSON.stringify({ ...form, ...coords }),
      });
      setEvents((prev) => [created, ...prev]);
      setSelected(created);
      setForm((f) => ({ ...f, name: '', venue: '' }));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const toggleMonitor = async (ev: CrowdEvent) => {
    setError('');
    try {
      const next = !ev.enhanced_monitoring;
      await apiFetch(`/events/${ev.id}/monitor`, {
        method: 'POST',
        body: JSON.stringify({ enabled: next }),
      });
      setEvents((prev) => prev.map((x) => (x.id === ev.id ? { ...x, enhanced_monitoring: next } : x)));
      if (selected?.id === ev.id) setSelected({ ...ev, enhanced_monitoring: next });
    } catch (err: any) {
      setError(err.message);
    }
  };

  const removeEvent = async (id: string) => {
    setError('');
    try {
      await apiFetch(`/events/${id}`, { method: 'DELETE' });
      const next = events.filter((x) => x.id !== id);
      setEvents(next);
      if (selected?.id === id) setSelected(next[0] || null);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Pre-Event Registration & Explainable Risk Assessment</h1>
        <p className="text-xs text-slate-400 mt-1">
          Stage 1 (Before Event): Register upcoming gatherings, evaluate infrastructure & environmental factors, and activate enhanced monitoring.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs flex items-center gap-2">
          <AlertCircle size={15} /> {error}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Registration Form */}
        <form onSubmit={handleSubmit} className="xl:col-span-5 rounded-xl border border-slate-800 bg-[#0d1925] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 className="text-sm font-semibold text-white">Register Upcoming Event</h2>
            <span className="text-[10px] font-mono text-cyan-400">EXPLAINABLE MODEL</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="sm:col-span-2">
              <label className="block text-slate-400 mb-1">Event Name *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g., Lucknow Cultural Festival"
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1">Event Type</label>
              <select
                value={form.event_type}
                onChange={(e) => setForm({ ...form, event_type: e.target.value })}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              >
                <option value="concert">Concert / Music Festival</option>
                <option value="religious">Religious / Pilgrimage</option>
                <option value="sports">Stadium / Sports</option>
                <option value="rally">Political Rally</option>
                <option value="transit">Railway / Transit Surge</option>
                <option value="exhibition">Public Exhibition</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-400 mb-1">City *</label>
              <select
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              >
                {Object.keys(CITY_PRESETS).map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-slate-400 mb-1">Venue *</label>
              <input
                required
                value={form.venue}
                onChange={(e) => setForm({ ...form, venue: e.target.value })}
                placeholder="e.g., Janeshwar Mishra Park"
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1">Expected Attendance</label>
              <input
                type="number"
                min={100}
                value={form.expected_attendance}
                onChange={(e) => setForm({ ...form, expected_attendance: Number(e.target.value) })}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1">Verified Safe Capacity</label>
              <input
                type="number"
                min={100}
                value={form.safe_capacity}
                onChange={(e) => setForm({ ...form, safe_capacity: Number(e.target.value) })}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1">Entry Gates</label>
              <input
                type="number"
                min={1}
                value={form.entry_gates}
                onChange={(e) => setForm({ ...form, entry_gates: Number(e.target.value) })}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1">Exit Gates</label>
              <input
                type="number"
                min={1}
                value={form.exit_gates}
                onChange={(e) => setForm({ ...form, exit_gates: Number(e.target.value) })}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1">Narrow Passages</label>
              <input
                type="number"
                min={0}
                value={form.narrow_passages}
                onChange={(e) => setForm({ ...form, narrow_passages: Number(e.target.value) })}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1">Trained Staff</label>
              <input
                type="number"
                min={0}
                value={form.trained_staff}
                onChange={(e) => setForm({ ...form, trained_staff: Number(e.target.value) })}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1">Weather Condition</label>
              <select
                value={form.weather}
                onChange={(e) => setForm({ ...form, weather: e.target.value })}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              >
                <option value="favourable">Favourable</option>
                <option value="moderate">Moderate</option>
                <option value="unfavourable">Unfavourable</option>
                <option value="severe">Severe</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-400 mb-1">Nearby Traffic</label>
              <select
                value={form.traffic}
                onChange={(e) => setForm({ ...form, traffic: e.target.value })}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              >
                <option value="low">Low</option>
                <option value="moderate">Moderate</option>
                <option value="heavy">Heavy</option>
                <option value="gridlock">Gridlock</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white flex items-center justify-center gap-2"
          >
            <Plus size={15} /> {submitting ? 'Evaluating Risk...' : 'Register Event & Calculate Pre-Event Risk'}
          </button>
        </form>

        {/* Event List + Explainable Breakdown */}
        <div className="xl:col-span-7 space-y-4">
          <div className="rounded-xl border border-slate-800 bg-[#0d1925] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Registered Events ({events.length})</h2>
              <span className="text-[11px] text-slate-400">Click an event to inspect risk factors</span>
            </div>
            <div className="divide-y divide-slate-800 max-h-64 overflow-y-auto">
              {events.map((ev) => (
                <div
                  key={ev.id}
                  onClick={() => setSelected(ev)}
                  className={`px-4 py-3 cursor-pointer flex items-center justify-between gap-3 transition ${
                    selected?.id === ev.id ? 'bg-cyan-950/35' : 'hover:bg-slate-900/50'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-white">{ev.name}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                        {ev.data_source}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400">
                      {ev.venue}, {ev.city} · {ev.expected_attendance.toLocaleString()} expected
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-bold text-amber-300">
                      {ev.risk_score}/100
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        removeEvent(ev.id);
                      }}
                      className="p-1.5 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                      title="Delete event"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {selected && (
            <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
                <div>
                  <div className="text-[10px] font-mono uppercase text-cyan-400">Explainable Pre-Event Risk Index</div>
                  <h3 className="text-lg font-bold text-white">{selected.name}</h3>
                  <div className="text-xs text-slate-400">
                    Confidence: {Math.round(selected.data_confidence * 100)}% · Source: {selected.data_source}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="text-right mr-2">
                    <div className="text-2xl font-mono font-bold text-amber-300">{selected.risk_score}/100</div>
                    <div className="text-xs font-semibold text-amber-200">{selected.risk_category}</div>
                  </div>
                  <button
                    onClick={() => toggleMonitor(selected)}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 border ${
                      selected.enhanced_monitoring
                        ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-200'
                        : 'bg-cyan-600 border-cyan-500 text-white'
                    }`}
                  >
                    <Eye size={14} />
                    {selected.enhanced_monitoring ? 'Enhanced Watch Active' : 'Activate Enhanced Watch'}
                  </button>
                </div>
              </div>

              {/* Factor breakdown */}
              <div className="space-y-2.5">
                {(selected.risk_breakdown || []).map((f) => (
                  <div key={f.key} className="bg-slate-900/60 rounded-lg p-3 border border-slate-800/80">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-semibold text-slate-200">{f.label}</span>
                      <span className="font-mono text-cyan-300">
                        {f.points} / {f.max_points} pts ({f.level})
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden mb-1.5">
                      <div
                        className="h-full bg-cyan-400 rounded-full"
                        style={{ width: `${Math.min(100, (f.points / f.max_points) * 100)}%` }}
                      />
                    </div>
                    <div className="text-[11px] text-slate-400">{f.summary}</div>
                  </div>
                ))}
              </div>

              {/* Preventive Recommendations */}
              <div>
                <h4 className="text-xs font-semibold text-slate-200 mb-2 flex items-center gap-1.5">
                  <ShieldAlert size={14} className="text-amber-400" /> Preventive Readiness Recommendations
                </h4>
                <ul className="space-y-1.5">
                  {(selected.recommendations || []).map((rec, i) => (
                    <li key={i} className="text-xs text-slate-300 flex items-start gap-2">
                      <CheckCircle2 size={13} className="text-emerald-400 mt-0.5 shrink-0" />
                      <span>{rec}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="text-[11px] text-slate-400 bg-slate-900/70 border border-slate-800 rounded-lg p-2.5">
                Disclaimer: This pre-event risk index is a transparent decision-support indicator, not a scientifically validated probability of a stampede.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
