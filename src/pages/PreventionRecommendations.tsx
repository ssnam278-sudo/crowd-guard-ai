import { FormEvent, useEffect, useState } from 'react';
import { CheckCircle2, Languages, Send, ShieldCheck, Sparkles } from 'lucide-react';
import { apiFetch } from '../api';
import { Advisory, CrowdEvent } from '../types';

export default function PreventionRecommendations() {
  const [events, setEvents] = useState<CrowdEvent[]>([]);
  const [selectedEventId, setSelectedEventId] = useState('');
  const [advisories, setAdvisories] = useState<Advisory[]>([]);
  const [zoneName, setZoneName] = useState('Main Entrance Gate A');
  const [severity, setSeverity] = useState<'normal' | 'warning' | 'critical'>('warning');
  const [error, setError] = useState('');

  const load = async () => {
    const [evs, advs] = await Promise.all([
      apiFetch<CrowdEvent[]>('/events'),
      apiFetch<Advisory[]>('/advisories'),
    ]);
    setEvents(evs);
    setAdvisories(advs);
    if (!selectedEventId && evs[0]) setSelectedEventId(evs[0].id);
  };

  useEffect(() => {
    load();
  }, []);

  const activeEvent = events.find((e) => e.id === selectedEventId);

  const generate = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    await apiFetch('/advisories/generate', {
      method: 'POST',
      body: JSON.stringify({
        event_id: activeEvent?.id || '',
        event_name: activeEvent?.name || 'Public Venue',
        zone_name: zoneName,
        severity,
      }),
    });
    load();
  };

  const approve = async (id: string) => {
    setError('');
    try {
      await apiFetch(`/advisories/${id}/approve`, { method: 'POST' });
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const publish = async (id: string) => {
    setError('');
    try {
      await apiFetch(`/advisories/${id}/publish`, { method: 'POST' });
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Prevention Checklists & Bilingual Public Advisories</h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Event-specific preventive actions and calm English + Hindi public safety messages. Operator approval is mandatory before publication.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs">{error}</div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: Event Recommendations & Checklist */}
        <div className="xl:col-span-5 rounded-xl border border-slate-800 bg-[#0d1925] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 className="text-sm font-semibold text-white">Event Readiness Checklist</h2>
            <select
              value={selectedEventId}
              onChange={(e) => setSelectedEventId(e.target.value)}
              className="rounded bg-slate-900 border border-slate-700 px-2 py-1 text-xs text-slate-200 max-w-[200px]"
            >
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>{ev.name}</option>
              ))}
            </select>
          </div>

          {activeEvent && (
            <div className="space-y-3">
              <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 text-xs">
                <div className="font-semibold text-cyan-300">{activeEvent.risk_category} ({activeEvent.risk_score}/100)</div>
                <div className="text-slate-400 mt-0.5">{activeEvent.venue}, {activeEvent.city}</div>
              </div>
              <ul className="space-y-2">
                {(activeEvent.recommendations || []).map((rec, i) => (
                  <li key={i} className="p-2.5 rounded-lg bg-slate-900/50 border border-slate-800/80 text-xs text-slate-200 flex items-start gap-2">
                    <CheckCircle2 size={14} className="text-emerald-400 mt-0.5 shrink-0" />
                    <span>{rec}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Right: Bilingual Advisory Generator & Approval Queue */}
        <div className="xl:col-span-7 space-y-4">
          <form onSubmit={generate} className="rounded-xl border border-slate-800 bg-[#0d1925] p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Languages size={16} className="text-cyan-400" /> Generate Calm Bilingual Advisory (English + Hindi)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <input
                value={zoneName}
                onChange={(e) => setZoneName(e.target.value)}
                placeholder="Affected zone"
                className="sm:col-span-2 rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              />
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as any)}
                className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              >
                <option value="normal">Routine Guidance</option>
                <option value="warning">Congestion Warning</option>
                <option value="critical">High-Density Pause</option>
              </select>
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white flex items-center gap-1.5"
            >
              <Sparkles size={14} /> Generate Draft Advisory
            </button>
          </form>

          <div className="space-y-3">
            {advisories.map((adv) => (
              <div key={adv.id} className="rounded-xl border border-slate-800 bg-[#0d1925] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <b className="text-sm text-white">{adv.event_name}</b>
                    <span className="text-xs text-slate-400 ml-2">· {adv.zone_name}</span>
                  </div>
                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded uppercase ${
                      adv.status === 'published'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : adv.status === 'approved'
                        ? 'bg-cyan-500/20 text-cyan-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {adv.status}
                  </span>
                </div>
                <div className="p-2.5 rounded bg-slate-900/70 text-xs text-slate-200">
                  <span className="text-[10px] font-mono text-cyan-400 block mb-1">ENGLISH</span>
                  {adv.message_en}
                </div>
                <div className="p-2.5 rounded bg-slate-900/70 text-xs text-slate-200">
                  <span className="text-[10px] font-mono text-amber-300 block mb-1">HINDI (हिन्दी)</span>
                  {adv.message_hi}
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-slate-500">
                    {adv.approved_by ? `Approved by ${adv.approved_by}` : 'Requires authorised human operator approval'}
                  </span>
                  <div className="flex gap-2">
                    {adv.status === 'draft' && (
                      <button
                        onClick={() => approve(adv.id)}
                        className="px-3 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white flex items-center gap-1"
                      >
                        <ShieldCheck size={13} /> Approve Draft
                      </button>
                    )}
                    {adv.status === 'approved' && (
                      <button
                        onClick={() => publish(adv.id)}
                        className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white flex items-center gap-1"
                      >
                        <Send size={13} /> Publish Advisory
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
