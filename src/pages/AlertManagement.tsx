import { useEffect, useState } from 'react';
import { AlertTriangle, Check, CheckCheck, Download, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../api';
import { AlertItem } from '../types';
import { alarm } from '../alarm';

export default function AlertManagement() {
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [filter, setFilter] = useState<'all' | 'active' | 'unacknowledged'>('all');
  const [error, setError] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [soundEnabled, setSoundEnabled] = useState(alarm.enabled);
  const [muted, setMuted] = useState(alarm.muted);
  const [volume, setVolume] = useState(alarm.volume);
  const [telegram, setTelegram] = useState<{ configured: boolean; enabled: boolean; deliveries: Array<{ incident_id: string; status: string }> } | null>(null);

  const load = async () => {
    const list = await apiFetch<AlertItem[]>('/alerts');
    setAlerts(list);
    alarm.update(list);
    apiFetch('/notifications/status').then(setTelegram).catch(() => {});
  };

  useEffect(() => {
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, []);

  const acknowledge = async (id: string) => {
    setError('');
    try {
      await apiFetch(`/alerts/${id}/acknowledge`, { method: 'POST', body: JSON.stringify({ note: notes[id] || '' }) });
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const resolve = async (id: string) => {
    setError('');
    try {
      await apiFetch(`/alerts/${id}/resolve`, { method: 'POST', body: JSON.stringify({ note: notes[id] || '' }) });
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const visible = alerts.filter((a) =>
    filter === 'all' ? true : filter === 'active' ? !a.resolved : !a.acknowledged
  );

  return (
    <div className="space-y-5">
      {error && (
        <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs">{error}</div>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Alert Management & Operator Response</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Review the observed trigger, acknowledge it, and record the operator response.
          </p>
        </div>
        <button
          onClick={() => (location.href = '/api/alerts.csv')}
          className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-semibold text-white flex items-center gap-1.5 w-fit"
        >
          <Download size={14} /> Export Incident CSV
        </button>
      </div>

      <div className="flex gap-2">
        <button className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs" onClick={async () => { await alarm.enable(); setSoundEnabled(alarm.enabled); setMuted(alarm.muted); if (alarm.blocked) setError('Browser blocked sound. Click Enable sound again.'); }}>{soundEnabled ? 'Sound enabled' : 'Enable sound'}</button>
        <button className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs" disabled={!soundEnabled} onClick={() => alarm.test()}>Test sound</button>
        <button className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs" disabled={!soundEnabled} onClick={() => { alarm.setMuted(!muted); setMuted(alarm.muted); }}>{muted ? 'Unmute' : 'Mute'}</button>
        <button className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs" disabled={!soundEnabled} onClick={() => alarm.snooze(5)}>Snooze 5 min</button>
        <label className="text-xs text-slate-400 flex items-center gap-1">Volume <input aria-label="Alarm volume" type="range" min="0" max="0.5" step="0.05" value={volume} onChange={(e) => { alarm.volume = Number(e.target.value); setVolume(alarm.volume); }} /></label>
      </div>
      <div className="text-xs text-slate-400">Telegram: {telegram?.configured && telegram.enabled ? 'Enabled' : 'Not configured or disabled'} · Sound: {soundEnabled ? muted ? 'Muted' : 'Ready' : 'Disabled'}</div>

      <div className="flex gap-2">
        {(['all', 'active', 'unacknowledged'] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
              filter === f
                ? 'bg-cyan-600/25 border-cyan-400 text-cyan-200'
                : 'bg-slate-900 border-slate-800 text-slate-400'
            }`}
          >
            {f === 'all' ? `All (${alerts.length})` : f === 'active' ? 'Active' : 'Unacknowledged'}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-10 text-center">
          <ShieldCheck size={32} className="text-emerald-400 mx-auto mb-2" />
          <div className="text-sm font-semibold text-white">No alerts match this filter</div>
          <p className="text-xs text-slate-400 mt-1">Activate a Rising or Critical demo scenario or run Live CV monitoring to generate alerts.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((a) => (
            <div
              key={a.id}
              className={`rounded-xl border p-4 bg-[#0d1925] flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
                a.resolved
                  ? 'border-slate-800 opacity-75'
                  : a.severity === 'critical'
                  ? 'border-rose-500/50'
                  : 'border-amber-500/40'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <AlertTriangle
                    size={15}
                    className={a.severity === 'critical' ? 'text-rose-400' : 'text-amber-400'}
                  />
                  <b className="text-sm text-white">{a.zone_name}</b>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-cyan-300">
                    {a.data_source}
                  </span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-amber-300">
                    Occupancy {a.occupancy} (Peak {a.peak})
                  </span>
                  {a.resolved ? (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">RESOLVED</span>
                  ) : a.acknowledged ? (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300">ACKNOWLEDGED</span>
                  ) : (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-rose-500/20 text-rose-300">NEEDS REVIEW</span>
                  )}
                </div>
                <p className="text-xs text-slate-300">
                  <b>Why this alert?</b> {a.explanation || `Sustained occupancy reached ${a.occupancy} in ${a.zone_name}.`}
                </p>
                {a.snapshot && <img src={`/api/snapshots/${encodeURIComponent(a.snapshot)}`} alt={`Evidence frame for ${a.zone_name}`} className="w-full max-w-sm max-h-48 object-contain bg-black rounded" />}
                <p className="text-xs text-emerald-300">
                  <b>Recommended action:</b> {a.recommended_action || 'Review zone feed and deploy trained crowd-management stewards.'}
                </p>
                <div className="text-xs text-slate-400">Detected {new Date(a.activated * 1000).toLocaleTimeString()} → {a.acknowledged_at ? `Acknowledged after ${Math.round(a.acknowledged_at - a.activated)}s` : 'Awaiting acknowledgement'} → {a.resolved_at ? `${a.resolution_kind || 'Resolved'} at ${new Date(a.resolved_at * 1000).toLocaleTimeString()}` : 'Condition still open'}</div>
                {a.operator_note && <div className="text-xs text-slate-300">Operator note: {a.operator_note}</div>}
                <div className="text-xs text-slate-400">Telegram: {telegram?.deliveries.find((delivery) => delivery.incident_id === a.id)?.status || 'Not queued'}</div>
                {!a.resolved && <input aria-label={`Operator note for ${a.zone_name}`} className="w-full rounded bg-slate-900 border border-slate-700 px-3 py-2 text-xs" placeholder="Operator note" value={notes[a.id] || ''} onChange={(e) => setNotes((current) => ({ ...current, [a.id]: e.target.value }))} />}
                <div className="text-[11px] text-slate-500 font-mono">
                  {new Date(a.activated * 1000).toLocaleString()}
                  {a.acknowledged_by ? ` · Ack by ${a.acknowledged_by}` : ''}
                  {a.resolved_by ? ` · Resolved by ${a.resolved_by}` : ''}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {!a.acknowledged && (
                  <button
                    onClick={() => acknowledge(a.id)}
                    className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white flex items-center gap-1"
                  >
                    <Check size={14} /> Acknowledge
                  </button>
                )}
                {!a.resolved && (
                  <button
                    onClick={() => resolve(a.id)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white flex items-center gap-1"
                  >
                    <CheckCheck size={14} /> Resolve
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
