import { useEffect, useState } from 'react';
import { AlertTriangle, Check, CheckCheck, Download, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../api';
import { AlertItem } from '../types';

export default function AlertManagement() {
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [filter, setFilter] = useState<'all' | 'active' | 'unacknowledged'>('all');
  const [error, setError] = useState('');

  const load = async () => {
    const list = await apiFetch<AlertItem[]>('/alerts');
    setAlerts(list);
  };

  useEffect(() => {
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, []);

  const acknowledge = async (id: string) => {
    setError('');
    try {
      await apiFetch(`/alerts/${id}/acknowledge`, { method: 'POST' });
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const resolve = async (id: string) => {
    setError('');
    try {
      await apiFetch(`/alerts/${id}/resolve`, { method: 'POST' });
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
            Every alert includes its data source, confidence, plain-English explanation, and recommended preventive action.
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
                    {a.data_source} · {Math.round((a.confidence || 0.85) * 100)}% conf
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
                  <b>Why triggered:</b> {a.explanation || `Sustained occupancy reached ${a.occupancy} in ${a.zone_name}.`}
                </p>
                <p className="text-xs text-emerald-300">
                  <b>Recommended action:</b> {a.recommended_action || 'Review zone feed and deploy trained crowd-management stewards.'}
                </p>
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
