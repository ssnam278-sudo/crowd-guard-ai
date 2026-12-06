import { useEffect, useState } from 'react';
import { Sliders, TrendingDown, TrendingUp } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiFetch } from '../api';
import { CrowdEvent, RiskAssessment } from '../types';

export default function WhatIfSimulator() {
  const [events, setEvents] = useState<CrowdEvent[]>([]);
  const [baseEvent, setBaseEvent] = useState<CrowdEvent | null>(null);
  const [simParams, setSimParams] = useState({
    expected_attendance: 80000,
    safe_capacity: 65000,
    entry_gates: 6,
    exit_gates: 6,
    trained_staff: 180,
    weather: 'unfavourable',
    traffic: 'heavy',
    narrow_passages: 4,
    event_type: 'concert',
  });
  const [simResult, setSimResult] = useState<RiskAssessment | null>(null);

  useEffect(() => {
    apiFetch<CrowdEvent[]>('/events').then((evs) => {
      setEvents(evs);
      const selected = evs.find((event) => event.id === localStorage.getItem('crowdguard.selectedEventId')) || evs[0];
      if (selected) selectBase(selected);
    });
  }, []);

  const selectBase = (ev: CrowdEvent) => {
    localStorage.setItem('crowdguard.selectedEventId', ev.id);
    setBaseEvent(ev);
    setSimParams({
      expected_attendance: ev.expected_attendance,
      safe_capacity: ev.safe_capacity,
      entry_gates: ev.entry_gates,
      exit_gates: ev.exit_gates,
      trained_staff: ev.trained_staff,
      weather: ev.weather,
      traffic: ev.traffic,
      narrow_passages: ev.narrow_passages,
      event_type: ev.event_type,
    });
  };

  useEffect(() => {
    apiFetch<RiskAssessment>('/risk/simulate', {
      method: 'POST',
      body: JSON.stringify(simParams),
    }).then(setSimResult);
  }, [simParams]);

  const delta = baseEvent && simResult ? Number((simResult.score - baseEvent.risk_score).toFixed(1)) : 0;
  const changedInputs = Object.entries(simParams).filter(([key, value]) => baseEvent && baseEvent[key as keyof CrowdEvent] !== value);

  const chartData = (simResult?.factors || []).map((f, i) => ({
    name: f.label.split(' ')[0],
    Baseline: baseEvent?.risk_breakdown?.[i]?.points ?? 0,
    Simulated: f.points,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">What-If Risk Scenario Simulator</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Adjust attendance, gate infrastructure, staffing, capacity, and weather to see how pre-event readiness risk changes.
          </p>
        </div>
        <select
          value={baseEvent?.id || ''}
          onChange={(e) => {
            const ev = events.find((x) => x.id === e.target.value);
            if (ev) selectBase(ev);
          }}
          className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-slate-100"
        >
          {events.map((ev) => (
            <option key={ev.id} value={ev.id}>{ev.name}</option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-5 rounded-xl border border-slate-800 bg-[#0d1925] p-5 space-y-4 text-xs">
          <div className="flex items-center gap-2 text-sm font-semibold text-white border-b border-slate-800 pb-2">
            <Sliders size={16} className="text-cyan-400" /> Scenario Parameters
          </div>

          <div>
            <div className="flex justify-between mb-1">
              <span className="text-slate-300">Expected Attendance</span>
              <b className="font-mono text-cyan-300">{simParams.expected_attendance.toLocaleString()}</b>
            </div>
            <input
              type="range"
              min={5000}
              max={150000}
              step={2500}
              value={simParams.expected_attendance}
              onChange={(e) => setSimParams({ ...simParams, expected_attendance: Number(e.target.value) })}
              className="w-full accent-cyan-400"
            />
          </div>

          <div>
            <div className="flex justify-between mb-1">
              <span className="text-slate-300">Venue Safe Capacity</span>
              <b className="font-mono text-cyan-300">{simParams.safe_capacity.toLocaleString()}</b>
            </div>
            <input
              type="range"
              min={5000}
              max={150000}
              step={2500}
              value={simParams.safe_capacity}
              onChange={(e) => setSimParams({ ...simParams, safe_capacity: Number(e.target.value) })}
              className="w-full accent-cyan-400"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-slate-300">Entry Gates</span>
                <b className="font-mono text-cyan-300">{simParams.entry_gates}</b>
              </div>
              <input
                type="range"
                min={2}
                max={20}
                value={simParams.entry_gates}
                onChange={(e) => setSimParams({ ...simParams, entry_gates: Number(e.target.value) })}
                className="w-full accent-cyan-400"
              />
            </div>
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-slate-300">Exit Gates</span>
                <b className="font-mono text-cyan-300">{simParams.exit_gates}</b>
              </div>
              <input
                type="range"
                min={2}
                max={20}
                value={simParams.exit_gates}
                onChange={(e) => setSimParams({ ...simParams, exit_gates: Number(e.target.value) })}
                className="w-full accent-cyan-400"
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between mb-1">
              <span className="text-slate-300">Trained Staff</span>
              <b className="font-mono text-cyan-300">{simParams.trained_staff}</b>
            </div>
            <input
              type="range"
              min={20}
              max={600}
              step={10}
              value={simParams.trained_staff}
              onChange={(e) => setSimParams({ ...simParams, trained_staff: Number(e.target.value) })}
              className="w-full accent-cyan-400"
            />
          </div>

          <div>
            <label className="block text-slate-300 mb-1">Weather Condition</label>
            <select
              value={simParams.weather}
              onChange={(e) => setSimParams({ ...simParams, weather: e.target.value })}
              className="w-full rounded bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
            >
              <option value="favourable">Favourable</option>
              <option value="moderate">Moderate</option>
              <option value="unfavourable">Unfavourable</option>
              <option value="severe">Severe</option>
            </select>
          </div>
        </div>

        <div className="xl:col-span-7 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-4">
              <div className="text-xs text-slate-400">Baseline Risk</div>
              <div className="text-2xl font-mono font-bold text-slate-200 mt-1">{baseEvent?.risk_score ?? '—'}/100</div>
              <div className="text-[11px] text-slate-400">{baseEvent?.risk_category}</div>
            </div>
            <div className="rounded-xl border border-cyan-500/40 bg-[#0d1925] p-4">
              <div className="text-xs text-cyan-300">Planning estimate</div>
              <div className="text-2xl font-mono font-bold text-white mt-1">{simResult?.score ?? '—'}/100</div>
              <div className="text-[11px] text-cyan-200">{simResult?.category}</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-4">
              <div className="text-xs text-slate-400">Risk Change</div>
              <div className={`text-2xl font-mono font-bold mt-1 flex items-center gap-1 ${delta <= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {delta <= 0 ? <TrendingDown size={20} /> : <TrendingUp size={20} />}
                {delta > 0 ? `+${delta}` : delta}
              </div>
              <div className="text-[11px] text-slate-400">{delta <= 0 ? 'Readiness improved' : 'Risk increased'}</div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-4 text-xs text-slate-300">
            {changedInputs.length ? `Changed inputs: ${changedInputs.map(([key, value]) => `${key.replace(/_/g, ' ')} → ${value}`).join('; ')}` : 'Change a supported input to compare it with the selected event baseline.'}
            <div className="text-slate-400 mt-2">The score is a planning heuristic. It is separate from live observations and does not measure stampede probability.</div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-5">
            <h3 className="text-sm font-semibold text-white mb-3">Baseline vs Simulated Factor Comparison</h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid stroke="#1b2a38" vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ background: '#0d1925', border: '1px solid #334155', fontSize: 11 }} />
                  <Bar dataKey="Baseline" fill="#475569" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Simulated" fill="#22d3ee" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
