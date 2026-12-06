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
  { id: 'overview', label: 'Overview', stage: 'OPERATIONS', icon: LayoutDashboard },
  { id: 'simulator', label: 'Planning', stage: 'OPERATIONS', icon: Sliders },
  { id: 'live', label: 'Live Monitoring', stage: 'OPERATIONS', icon: Activity },
  { id: 'alerts', label: 'Incidents', stage: 'OPERATIONS', icon: AlertTriangle },
  { id: 'reports', label: 'Reports', stage: 'OPERATIONS', icon: FileBarChart },
  { id: 'settings', label: 'Settings', stage: 'OPERATIONS', icon: Settings },
  { id: 'events', label: 'Event Management', stage: 'MORE TOOLS', icon: CalendarPlus },
  { id: 'radar', label: 'Regional Risk Radar', stage: 'MORE TOOLS', icon: Radar },
  { id: 'prevention', label: 'Prevention & Advisories', stage: 'MORE TOOLS', icon: ShieldAlert },
];

export default function App() {
  const [page, setPage] = useState<PageId>('overview');
  const [role, setRole] = useState<OperatorRole>('Control Room Operator');
  const [modelStatus, setModelStatus] = useState<'loading' | 'ready' | 'error' | 'offline'>('loading');
  const [activeScenario, setActiveScenario] = useState<'normal' | 'rising' | 'critical'>('normal');
  const [scenarioError, setScenarioError] = useState('');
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
    setScenarioError('');
    try {
      const eventId = localStorage.getItem('crowdguard.selectedEventId') || '';
      await apiFetch(`/demo/scenario/${sc}?eventId=${encodeURIComponent(eventId)}`, { method: 'POST' });
      setActiveScenario(sc);
    } catch (error: any) {
      setScenarioError(`Demo scenario did not start: ${error.message || error}`);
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
    <div className="cg-shell min-h-screen flex flex-col">
      {/* Top Bar */}
      <header className="cg-header sticky top-0 z-30 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setMobileOpen(!mobileOpen)}
            className="lg:hidden p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-300"
          >
            {mobileOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
          <div className="cg-mark grid place-items-center">
            <Shield size={19} strokeWidth={1.7} />
          </div>
          <div>
            <div className="cg-wordmark">
              CrowdGuard <span>AI</span>
            </div>
            <div className="cg-tagline">
              Crowd safety operations
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <div className="cg-engine hidden md:flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                modelStatus === 'ready'
                  ? 'bg-emerald-400'
                  : modelStatus === 'loading'
                  ? 'bg-amber-400'
                  : 'bg-rose-400'
              }`}
            />
            Vision engine: {modelStatus}
          </div>

          <span className="hidden md:inline text-xs text-slate-400">Demo role</span>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as OperatorRole)}
            className="cg-role"
            title="Demo role switcher; not production authentication"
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
          } lg:block cg-sidebar shrink-0`}
        >
          {NAV_ITEMS.map((item, index) => {
            const Icon = item.icon;
            const active = page === item.id;
            return (
              <div key={item.id}>
              {(index === 0 || NAV_ITEMS[index - 1].stage !== item.stage) && <div className="cg-nav-section">{item.stage.toLowerCase()}</div>}
              <button
                onClick={() => {
                  setPage(item.id);
                  setMobileOpen(false);
                }}
                className={`cg-nav-item w-full flex items-center ${active ? 'is-active' : ''}`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon size={17} strokeWidth={1.6} />
                  {item.label}
                </span>
              </button>
              </div>
            );
          })}
        </aside>

        {/* Main Content */}
        <main className="cg-main flex-1 w-full overflow-x-hidden">
          {scenarioError && <div className="mb-4 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-200">{scenarioError}</div>}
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
