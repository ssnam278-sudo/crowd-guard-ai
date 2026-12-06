import { Suspense, lazy, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CalendarPlus,
  FileBarChart,
  LayoutDashboard,
  Menu,
  Radar,
  Settings,
  Shield,
  ShieldAlert,
  Sliders,
  X,
} from 'lucide-react';
import { apiFetch, setOperatorContext } from './api';
import { OperatorRole, PageId } from './types';

const OverviewDashboard = lazy(() => import('./pages/OverviewDashboard'));
const EventManagement = lazy(() => import('./pages/EventManagement'));
const RegionalRiskRadar = lazy(() => import('./pages/RegionalRiskRadar'));
const LiveCrowdMonitoring = lazy(() => import('./pages/LiveCrowdMonitoring'));
const AlertManagement = lazy(() => import('./pages/AlertManagement'));
const PreventionRecommendations = lazy(() => import('./pages/PreventionRecommendations'));
const WhatIfSimulator = lazy(() => import('./pages/WhatIfSimulator'));
const EventReports = lazy(() => import('./pages/EventReports'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));

const NAV_ITEMS: Array<{ id: PageId; label: string; stage: string; icon: any }> = [
  { id: 'overview', label: 'Overview Dashboard', stage: 'COMMAND', icon: LayoutDashboard },
  { id: 'events', label: 'Event Management', stage: 'BEFORE', icon: CalendarPlus },
  { id: 'radar', label: 'Regional Risk Radar', stage: 'BEFORE', icon: Radar },
  { id: 'simulator', label: 'What-If Simulator', stage: 'BEFORE', icon: Sliders },
  { id: 'live', label: 'Live Crowd Monitor', stage: 'DURING', icon: Activity },
  { id: 'alerts', label: 'Alert Management', stage: 'DURING', icon: AlertTriangle },
  { id: 'prevention', label: 'Prevention & Advisories', stage: 'DURING', icon: ShieldAlert },
  { id: 'reports', label: 'Event Reports', stage: 'AFTER', icon: FileBarChart },
  { id: 'settings', label: 'Settings & Privacy', stage: 'SYSTEM', icon: Settings },
];

export default function App() {
  const [page, setPage] = useState<PageId>('overview');
  const [role, setRole] = useState<OperatorRole>('Control Room Operator');
  const [modelStatus, setModelStatus] = useState<'loading' | 'ready' | 'error' | 'offline'>('loading');
  const [activeScenario, setActiveScenario] = useState<'normal' | 'rising' | 'critical'>('normal');
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setOperatorContext('Aarav Sharma', role);
  }, [role]);

  useEffect(() => {
    const check = () =>
      apiFetch<{ model: 'loading' | 'ready' | 'error' }>('/status')
        .then((d) => setModelStatus(d.model))
        .catch(() => setModelStatus('offline'));
    check();
    const t = setInterval(check, 5000);
    return () => clearInterval(t);
  }, []);

  const activateScenario = async (sc: 'normal' | 'rising' | 'critical') => {
    setActiveScenario(sc);
    try {
      await apiFetch(`/demo/scenario/${sc}`, { method: 'POST' });
    } catch {
      // ignore if offline
    }
  };

  const renderPage = () => {
    switch (page) {
      case 'overview':
        return <OverviewDashboard onNavigate={setPage} activeScenario={activeScenario} onActivateScenario={activateScenario} />;
      case 'events':
        return <EventManagement />;
      case 'radar':
        return <RegionalRiskRadar />;
      case 'live':
        return <LiveCrowdMonitoring activeScenario={activeScenario} onActivateScenario={activateScenario} />;
      case 'alerts':
        return <AlertManagement />;
      case 'prevention':
        return <PreventionRecommendations />;
      case 'simulator':
        return <WhatIfSimulator />;
      case 'reports':
        return <EventReports />;
      case 'settings':
        return <SettingsPage role={role} onChangeRole={setRole} />;
    }
  };

  return (
    <div className="min-h-screen bg-[#060d16] text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="h-16 border-b border-slate-800 bg-[#09131f]/95 backdrop-blur sticky top-0 z-30 px-4 lg:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setMobileOpen(!mobileOpen)}
            className="lg:hidden p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-300"
          >
            {mobileOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
          <div className="w-9 h-9 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-cyan-400 grid place-items-center">
            <Shield size={20} />
          </div>
          <div>
            <div className="font-bold text-base tracking-tight text-white">
              Crowd<span className="text-cyan-400">Guard</span> AI
            </div>
            <div className="text-[9px] font-mono tracking-widest text-slate-400">
              PREDICT BEFORE · PREVENT EARLY · PROTECT EVERYONE
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900 border border-slate-800 font-mono text-[11px]">
            <span
              className={`w-2 h-2 rounded-full ${
                modelStatus === 'ready'
                  ? 'bg-emerald-400'
                  : modelStatus === 'loading'
                  ? 'bg-amber-400'
                  : 'bg-rose-400'
              }`}
            />
            CV Engine: {modelStatus.toUpperCase()}
          </div>

          <select
            value={role}
            onChange={(e) => setRole(e.target.value as OperatorRole)}
            className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200"
            title="Switch Operator Role"
          >
            <option value="Admin">Role: Admin</option>
            <option value="Control Room Operator">Role: Control Room Operator</option>
            <option value="Event Organiser">Role: Event Organiser</option>
            <option value="Viewer / Judge">Role: Viewer / Judge</option>
          </select>
        </div>
      </header>

      <div className="flex flex-1">
        {/* Sidebar */}
        <aside
          className={`${
            mobileOpen ? 'fixed inset-y-16 left-0 z-20 block' : 'hidden'
          } lg:block w-64 shrink-0 border-r border-slate-800 bg-[#08111c] p-3 space-y-1`}
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = page === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setPage(item.id);
                  setMobileOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-medium transition ${
                  active
                    ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/40'
                    : 'text-slate-300 hover:bg-slate-900 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon size={16} className={active ? 'text-cyan-400' : 'text-slate-400'} />
                  {item.label}
                </span>
                <span className="text-[9px] font-mono text-slate-500">{item.stage}</span>
              </button>
            );
          })}
        </aside>

        {/* Main Content */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto overflow-x-hidden">
          <Suspense
            fallback={
              <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-8 text-center text-xs text-slate-400">
                Loading module...
              </div>
            }
          >
            {renderPage()}
          </Suspense>
        </main>
      </div>
    </div>
  );
}
