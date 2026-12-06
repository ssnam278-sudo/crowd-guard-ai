import { useEffect, useState } from 'react';
import { Lock, Save, ShieldCheck, Sliders } from 'lucide-react';
import { apiFetch } from '../api';
import { OperatorRole } from '../types';

interface Props {
  role: OperatorRole;
  onChangeRole: (role: OperatorRole) => void;
}

export default function SettingsPage({ role, onChangeRole }: Props) {
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [telegram, setTelegram] = useState<{ configured: boolean; enabled: boolean; minimum_severity: string; demo_enabled: boolean; recorded_enabled: boolean; deliveries: Array<{ kind: string; status: string }> } | null>(null);
  const [testQueued, setTestQueued] = useState(false);

  useEffect(() => {
    apiFetch<Record<string, string>>('/settings').then(setSettings);
    const refresh = () => apiFetch('/notifications/status').then(setTelegram).catch(() => {});
    refresh();
    const timer = setInterval(refresh, 3000);
    return () => clearInterval(timer);
  }, []);

  const save = async () => {
    setError('');
    try {
      await apiFetch('/settings', { method: 'PUT', body: JSON.stringify(settings) });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-white">Platform Settings, Roles & Responsible AI</h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Configure demo thresholds, operator permissions, data retention, and privacy-preserving safeguards.
        </p>
      </div>
      {error && (
        <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs">{error}</div>
      )}
      <section className="rounded-xl border border-slate-800 bg-[#0d1925] p-5 text-sm text-slate-300 space-y-2">
        <h2 className="text-white font-semibold">Telegram delivery</h2>
        <p>{telegram?.configured && telegram.enabled ? 'Enabled' : 'Disabled or missing server credentials'} · Minimum severity: {telegram?.minimum_severity || 'critical'}</p>
        <p>Demo notifications: {telegram?.demo_enabled ? 'enabled' : 'disabled'} · Recorded video: {telegram?.recorded_enabled ? 'enabled' : 'disabled'}</p>
        <button className="px-3 py-2 rounded-lg bg-slate-800 border border-slate-700" onClick={async () => { try { await apiFetch('/notifications/test', { method: 'POST' }); setTestQueued(true); } catch (e: any) { setError(e.message); } }}>Send test notification</button>
        {testQueued && <p>Test delivery: {telegram?.deliveries.find((delivery) => delivery.kind === 'test')?.status || 'pending'}. Queued does not mean delivered.</p>}
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-5 space-y-4 text-xs">
          <div className="flex items-center gap-2 text-sm font-semibold text-white border-b border-slate-800 pb-2">
            <Sliders size={16} className="text-cyan-400" /> Default Zone Thresholds (Demo Only)
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Warning Count</label>
              <input
                type="number"
                value={settings.default_warning || '3'}
                onChange={(e) => setSettings({ ...settings, default_warning: e.target.value })}
                className="w-full rounded bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Alert Count</label>
              <input
                type="number"
                value={settings.default_alert || '4'}
                onChange={(e) => setSettings({ ...settings, default_alert: e.target.value })}
                className="w-full rounded bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Sustained Duration (s)</label>
              <input
                type="number"
                value={settings.default_duration || '5'}
                onChange={(e) => setSettings({ ...settings, default_duration: e.target.value })}
                className="w-full rounded bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Retention Window (hrs)</label>
              <input
                type="number"
                value={settings.retention_hours || '24'}
                onChange={(e) => setSettings({ ...settings, retention_hours: e.target.value })}
                className="w-full rounded bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
              />
            </div>
          </div>
          <button
            onClick={save}
            className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold flex items-center gap-1.5"
          >
            <Save size={14} /> {saved ? 'Saved!' : 'Save Thresholds'}
          </button>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-5 space-y-4 text-xs">
          <div className="flex items-center gap-2 text-sm font-semibold text-white border-b border-slate-800 pb-2">
            <Lock size={16} className="text-amber-400" /> Operator Role & Access Control
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Active Operator Role (Demo RBAC)</label>
            <select
              value={role}
              onChange={(e) => onChangeRole(e.target.value as OperatorRole)}
              className="w-full rounded bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100"
            >
              <option value="Admin">Admin</option>
              <option value="Control Room Operator">Control Room Operator</option>
              <option value="Event Organiser">Event Organiser</option>
              <option value="Viewer / Judge">Viewer / Judge (Read-Only Advisories)</option>
            </select>
          </div>
          <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 space-y-1.5 text-slate-300">
            <div className="flex items-center gap-1.5 text-emerald-300 font-semibold">
              <ShieldCheck size={14} /> Privacy & Responsible AI Guarantees
            </div>
            <p>• No facial recognition, demographic profiling, or cross-camera identity tracking.</p>
            <p>• Raw webcam video is never stored; only incident evidence frames are saved locally.</p>
            <p>• All public advisories require explicit human operator approval before publication.</p>
            <p>• Decision-support tool only — does not replace trained personnel or emergency services.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
