import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  Download,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
  Video,
  Waves,
} from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiFetch } from '../api';
import { AlertItem, Box, CrowdEvent, DemoTick, Zone } from '../types';
import { alarm } from '../alarm';

interface Props {
  activeScenario: 'normal' | 'rising' | 'critical';
  onActivateScenario: (s: 'normal' | 'rising' | 'critical') => void;
}

interface AnalyzedFrame {
  time: number;
  boxes: Box[];
  zones: Record<string, any>;
  flow: { flow_speed: number; turbulence: number; unusual_movement: boolean };
}

export default function LiveCrowdMonitoring({ activeScenario, onActivateScenario }: Props) {
  const [mode, setMode] = useState<'simulation' | 'cv' | 'rtsp'>('simulation');
  const [events, setEvents] = useState<CrowdEvent[]>([]);
  const [selectedEventId, setSelectedEventId] = useState('');
  const [telegramReady, setTelegramReady] = useState(false);
  const [demoTick, setDemoTick] = useState<DemoTick | null>(null);
  const [demoChart, setDemoChart] = useState<Array<{ t: string; count: number }>>([]);

  // Real CV state (Webcam + Uploaded Video)
  const videoRef = useRef<HTMLVideoElement>(null);
  const videoContainerRef = useRef<HTMLDivElement>(null);
  const [videoAspect, setVideoAspect] = useState(16 / 9);
  const [containerSize, setContainerSize] = useState({ width: 1000, height: 400 });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const sourceEpochRef = useRef(0);
  const mountedRef = useRef(true);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const fidRef = useRef(0);
  const pendingRef = useRef(false);
  const zonesRef = useRef<Zone[]>([]);
  const frameCacheRef = useRef<AnalyzedFrame[]>([]);
  const sentMediaTimesRef = useRef<Map<number, number>>(new Map());

  const [source, setSource] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [videoDuration, setVideoDuration] = useState(0);
  const [playbackTime, setPlaybackTime] = useState(0);
  const [processingTime, setProcessingTime] = useState(0);
  const [connected, setConnected] = useState(false);
  const [running, setRunning] = useState(false);
  const [analysisPaused, setAnalysisPaused] = useState(false);
  const [uploadedReady, setUploadedReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [modelStatus, setModelStatus] = useState('loading');
  const [error, setError] = useState('');

  const [zones, setZones] = useState<Zone[]>([]);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [zoneResults, setZoneResults] = useState<Record<string, any>>({});
  const [flowMetrics, setFlowMetrics] = useState({ flow_speed: 0, turbulence: 0, unusual_movement: false });
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [fps, setFps] = useState(0);
  const [latency, setLatency] = useState(0);
  const [confidence, setConfidence] = useState(0.20);
  const [drawing, setDrawing] = useState(false);
  const [vertices, setVertices] = useState<number[][]>([]);
  const [zoneName, setZoneName] = useState('Entrance Gate');
  const [zoneAreaSqm, setZoneAreaSqm] = useState<number>(0);
  const [cvChart, setCvChart] = useState<Array<{ t: string; count: number }>>([]);
  const [rtspUrl, setRtspUrl] = useState('rtsp://127.0.0.1:8554/gate-1');

  zonesRef.current = zones;

  useEffect(() => {
    if (!videoContainerRef.current) return;
    const observer = new ResizeObserver(([entry]) => setContainerSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(videoContainerRef.current);
    return () => observer.disconnect();
  }, [mode]);

  useEffect(() => {
    apiFetch<CrowdEvent[]>('/events').then((list) => {
      setEvents(list);
      setSelectedEventId((current) => current || list.find((event) => event.id === localStorage.getItem('crowdguard.selectedEventId'))?.id || list[0]?.id || '');
    }).catch((e) => setError(`Events unavailable: ${e.message}`));
    apiFetch<{ configured: boolean; enabled: boolean }>('/notifications/status')
      .then((status) => setTelegramReady(status.configured && status.enabled)).catch(() => setTelegramReady(false));
  }, []);

  // Poll demo simulation when in simulation mode
  useEffect(() => {
    if (mode !== 'simulation') return;
    let mounted = true;
    const step = async () => {
      try {
        const d = await apiFetch<DemoTick>('/demo/tick');
        if (!mounted) return;
        setDemoTick(d);
        setDemoChart((prev) => [
          ...prev.slice(-29),
          { t: new Date().toLocaleTimeString(), count: d.total_people },
        ]);
      } catch {
        // ignore
      }
    };
    step();
    const id = setInterval(step, 1800);
    return () => {
      mounted = false;
      clearInterval(id);
    };
  }, [mode, activeScenario]);

  const refreshAlerts = useCallback(async () => {
    try {
      const a = await apiFetch<AlertItem[]>('/alerts');
      const scoped = a.filter((item) => item.event_id === selectedEventId);
      setAlerts(scoped);
      alarm.update(scoped);
    } catch {
      // ignore
    }
  }, [selectedEventId]);

  useEffect(() => {
    apiFetch('/status')
      .then((d) => setModelStatus(d.model))
      .catch(() => setModelStatus('offline'));
    refreshAlerts();
    const t = setInterval(refreshAlerts, 3000);
    return () => clearInterval(t);
  }, [refreshAlerts]);

  useEffect(() => {
    if (!source) return;
    apiFetch<Zone[]>(`/zones?source=${encodeURIComponent(source)}`)
      .then(setZones)
      .catch(() => setZones([]));
  }, [source]);

  const startConnection = useCallback(
    (src: string) => {
      setError('');
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const socket = new WebSocket(`${proto}://${location.host}/ws/frames`);
      let started = false;
      wsRef.current = socket;
      const startTimeout = window.setTimeout(() => {
        if (wsRef.current === socket && !started) {
          setError('Monitoring did not start. Check the server and model status.');
          socket.close();
        }
      }, 10000);
      socket.onopen = () => {
        setConnected(true);
        socket.send(JSON.stringify({ type: 'start', source: src, eventId: selectedEventId }));
      };
      socket.onmessage = (e) => {
        if (wsRef.current !== socket) return;
        const d = JSON.parse(e.data);
        if (d.type === 'error') {
          setError(d.message);
          pendingRef.current = false;
          if (!started) socket.close();
          return;
        }
        if (d.type === 'started') {
          started = true;
          window.clearTimeout(startTimeout);
          setRunning(true);
          setAnalysisPaused(false);
          return;
        }
        if (d.type === 'result') {
          if (d.frameId !== fidRef.current) return;
          pendingRef.current = false;
          const zr = Object.fromEntries(d.zones.map((z: any) => [z.id, z]));
          setBoxes(d.boxes);
          setZoneResults(zr);
          if (d.flow) setFlowMetrics(d.flow);
          setFps(d.fps);
          setLatency(d.latency);
          const sentT = sentMediaTimesRef.current.get(d.frameId);
          sentMediaTimesRef.current.delete(d.frameId);
          const mediaT = typeof d.mediaTime === 'number' ? d.mediaTime : (sentT ?? (videoRef.current?.currentTime || 0));
          if (src.startsWith('video:')) {
            setProcessingTime((prev) => Math.max(prev, mediaT));
            frameCacheRef.current.push({
              time: mediaT,
              boxes: d.boxes,
              zones: zr,
              flow: d.flow || { flow_speed: 0, turbulence: 0, unusual_movement: false },
            });
            frameCacheRef.current.sort((a, b) => a.time - b.time);
          }
          setCvChart((c) => [
            ...c.slice(-39),
            { t: src.startsWith('video:') ? `${mediaT.toFixed(1)}s` : new Date().toLocaleTimeString(), count: d.boxes.length },
          ]);
          refreshAlerts();
        }
      };
      socket.onerror = () => setError('WebSocket connection failed. Ensure FastAPI backend is running on port 8001.');
      socket.onclose = () => {
        window.clearTimeout(startTimeout);
        if (wsRef.current !== socket) return;
        setError((current) => current || 'Monitoring connection closed. Reconnect the source to continue.');
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        videoRef.current?.pause();
        setConnected(false);
        setRunning(false);
        pendingRef.current = false;
      };
    },
    [refreshAlerts, selectedEventId]
  );

  const stopAll = () => {
    sourceEpochRef.current += 1;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    videoRef.current?.pause();
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'stop' }));
    }
    wsRef.current?.close();
    wsRef.current = null;
    setRunning(false);
    setPlaying(false);
    setConnected(false);
    setAnalysisPaused(false);
    setBoxes([]);
    setZoneResults({});
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      wsRef.current?.close();
      pendingRef.current = false;
      sentMediaTimesRef.current.clear();
    };
  }, []);

  const startWebcam = async () => {
    setMode('cv');
    setError('');
    try {
      stopAll();
      const epoch = sourceEpochRef.current;
      setUploadedReady(false);
      const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      if (!mountedRef.current || epoch !== sourceEpochRef.current) { s.getTracks().forEach((track) => track.stop()); return; }
      streamRef.current = s;
      if (videoRef.current) {
        videoRef.current.srcObject = s;
        await videoRef.current.play();
      }
      const src = 'camera:default';
      setSource(src);
      setSourceName('Live Webcam');
      startConnection(src);
      setPlaying(true);
    } catch (e: any) {
      setError(`Camera unavailable: ${e.message || e}`);
    }
  };

  const handleUpload = async (file: File) => {
    setMode('cv');
    setError('');
    try {
      stopAll();
      const epoch = sourceEpochRef.current;
      frameCacheRef.current = [];
      setProcessingTime(0);
      setPlaybackTime(0);
      const fd = new FormData();
      fd.append('file', file);
      const d = await apiFetch<{ id: string; url: string; duration: number }>('/upload', {
        method: 'POST',
        body: fd,
      });
      if (!mountedRef.current || epoch !== sourceEpochRef.current) return;
      const src = `video:${d.id}`;
      setSource(src);
      setSourceName(file.name);
      setVideoDuration(d.duration || 0);
      setUploadedReady(true);
      if (videoRef.current) {
        videoRef.current.srcObject = null;
        videoRef.current.src = d.url;
        videoRef.current.load();
        videoRef.current.onloadedmetadata = () => {
          if (videoRef.current?.duration) setVideoDuration(videoRef.current.duration);
        };
      }
    } catch (e: any) {
      setError(e.message);
    }
  };

  const startUploadedAnalysis = async () => {
    if (!source.startsWith('video:') || !videoRef.current) return;
    frameCacheRef.current = [];
    setProcessingTime(0);
    videoRef.current.currentTime = 0;
    try {
      await videoRef.current.play();
      if (mountedRef.current) startConnection(source);
    } catch (e: any) {
      setError(`Video playback failed: ${e.message}`);
    }
  };

  const restartUploadedAnalysis = () => {
    stopAll();
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
      setPlaybackTime(0);
    }
    startUploadedAnalysis();
  };

  const sendFrame = useCallback(() => {
    if (!running || analysisPaused || !connected || pendingRef.current || !videoRef.current) return;
    const el = videoRef.current;
    if (el.readyState < 2 || el.paused) return;
    const c = canvasRef.current!;
    c.width = el.videoWidth;
    c.height = el.videoHeight;
    if (!c.width) return;
    c.getContext('2d')!.drawImage(el, 0, 0);
    const id = ++fidRef.current;
    const mediaTime = source.startsWith('video:') ? el.currentTime : null;
    if (mediaTime !== null) sentMediaTimesRef.current.set(id, mediaTime);
    pendingRef.current = true;
    wsRef.current?.send(
      JSON.stringify({
        type: 'frame',
        frameId: id,
        image: c.toDataURL('image/jpeg', 0.75),
        confidence,
        mediaTime,
        zones: zonesRef.current,
      })
    );
  }, [running, analysisPaused, connected, confidence, source]);

  useEffect(() => {
    const t = setInterval(sendFrame, 120);
    return () => clearInterval(t);
  }, [sendFrame]);

  // Synchronize overlay when seeking/clicking an incident on uploaded video
  const syncOverlayForTime = (t: number) => {
    setPlaybackTime(t);
    if (!source.startsWith('video:')) return;
    if (frameCacheRef.current.length === 0) {
      setBoxes([]);
      setZoneResults({});
      return;
    }
    let best = frameCacheRef.current[0];
    let bestDiff = Math.abs(best.time - t);
    for (const f of frameCacheRef.current) {
      const diff = Math.abs(f.time - t);
      if (diff < bestDiff) {
        best = f;
        bestDiff = diff;
      }
    }
    if (bestDiff <= 0.45) {
      setBoxes(best.boxes);
      setZoneResults(best.zones);
      setFlowMetrics(best.flow);
    } else if (!running || analysisPaused) {
      setBoxes([]);
      setZoneResults({});
    }
  };

  const jumpToIncident = (a: AlertItem) => {
    if (a.media_time != null && videoRef.current && source.startsWith('video:')) {
      videoRef.current.pause();
      videoRef.current.currentTime = a.media_time;
      syncOverlayForTime(a.media_time);
    }
  };

  const saveZones = async (next: Zone[]) => {
    setError('');
    try {
      if (source) {
        await apiFetch('/zones', { method: 'PUT', body: JSON.stringify({ source, zones: next }) });
      }
      setZones(next);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const videoPoint = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!drawing || !videoRef.current) return;
    const r = videoRef.current.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    if (x < 0 || y < 0 || x > 1 || y > 1) return;
    setVertices((v) => [...v, [x, y]]);
  };

  const finishZone = () => {
    if (vertices.length < 3) {
      setError('A zone polygon requires at least 3 points.');
      return;
    }
    const next: Zone[] = [
      ...zones,
      {
        id: crypto.randomUUID(),
        name: zoneName || 'Zone',
        polygon: vertices,
        warning: 3,
        alert: 4,
        duration: 5,
        recovery: 5,
        area_sqm: zoneAreaSqm > 0 ? zoneAreaSqm : 0,
      },
    ];
    saveZones(next);
    setDrawing(false);
    setVertices([]);
  };

  const fmtTime = (s: number) => {
    const mins = Math.floor(s / 60);
    const secs = (s % 60).toFixed(1).padStart(4, '0');
    return `${String(mins).padStart(2, '0')}:${secs}`;
  };
  const imageWidth = Math.min(containerSize.width, containerSize.height * videoAspect);
  const imageHeight = imageWidth / videoAspect;

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Live Crowd Density & Flow Monitoring</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Stage 2 (During Event): Real-time YOLO11n + ByteTrack + Optical Flow or clearly labelled DEMO DATA simulation.
          </p>
        </div>

        {/* Mode Switcher */}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => { stopAll(); setMode('simulation'); }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
              mode === 'simulation'
                ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                : 'bg-slate-900 border-slate-700 text-slate-300'
            }`}
          >
            Simulation Mode (DEMO DATA)
          </button>
          <button
            onClick={() => { stopAll(); setMode('cv'); }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
              mode === 'cv'
                ? 'bg-cyan-600/25 border-cyan-400 text-cyan-200'
                : 'bg-slate-900 border-slate-700 text-slate-300'
            }`}
          >
            Real CV (Webcam / Video)
          </button>
        </div>
      </div>

      <label className="flex items-center gap-3 text-sm text-slate-300">
        Event
        <select className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white" value={selectedEventId} onChange={(e) => { stopAll(); setSelectedEventId(e.target.value); localStorage.setItem('crowdguard.selectedEventId', e.target.value); }}>
          {events.length === 0 && <option value="">Select an event</option>}
          {events.map((event) => <option key={event.id} value={event.id}>{event.name}</option>)}
        </select>
      </label>
      <div className="text-xs text-slate-400">Source: {mode === 'simulation' ? 'DEMO DATA' : !source ? 'No source selected' : source.startsWith('video:') ? 'RECORDED VIDEO' : 'REAL CAMERA'} · Sound: {alarm.enabled ? alarm.muted ? 'Muted' : 'Enabled' : 'Disabled'} · Telegram: {telegramReady ? 'Configured' : 'Disabled or unavailable'}</div>
      {mode === 'simulation' && <button className="text-xs text-slate-400 underline w-fit" onClick={async () => { try { await apiFetch('/demo/reset', { method: 'POST' }); setDemoTick(null); setDemoChart([]); refreshAlerts(); } catch (e: any) { setError(e.message); } }}>Reset demo data</button>}

      {/* SIMULATION MODE */}
      {mode === 'simulation' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="text-xs text-amber-200 flex items-center gap-2">
              <AlertTriangle size={15} className="shrink-0" />
              <span>
                <b>DEMO DATA ACTIVE:</b> {demoTick?.disclaimer || 'Simulated crowd telemetry for hackathon demonstration.'}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {(['normal', 'rising', 'critical'] as const).map((sc) => (
                <button
                  key={sc}
                  onClick={() => onActivateScenario(sc)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                    activeScenario === sc
                      ? 'bg-cyan-600 border-cyan-400 text-white'
                      : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
                >
                  {sc === 'normal' ? 'Normal Gathering' : sc === 'rising' ? 'Rising Congestion' : 'Critical Pressure'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-4">
              <div className="text-[11px] text-slate-400">Estimated Total People (DEMO)</div>
              <div className="text-2xl font-mono font-bold text-white mt-1">{demoTick?.total_people ?? '—'}</div>
              <div className="text-[10px] font-mono text-amber-300 mt-1">Confidence: {Math.round((demoTick?.confidence || 0.92) * 100)}%</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-4">
              <div className="text-[11px] text-slate-400">Crowd Flow Speed</div>
              <div className="text-2xl font-mono font-bold text-cyan-300 mt-1">{demoTick?.flow_speed ?? '—'}</div>
              <div className="text-[10px] text-slate-400 mt-1">Optical-flow proxy index</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-4">
              <div className="text-[11px] text-slate-400">Movement Turbulence</div>
              <div className={`text-2xl font-mono font-bold mt-1 ${demoTick?.unusual_movement ? 'text-rose-400' : 'text-emerald-300'}`}>
                {demoTick?.turbulence ?? '—'}
              </div>
              <div className="text-[10px] text-slate-400 mt-1">
                {demoTick?.unusual_movement ? 'UNUSUAL MOVEMENT FLAGGED' : 'Normal directional flow'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-4">
              <div className="text-[11px] text-slate-400">Active Scenario Alerts</div>
              <div className="text-2xl font-mono font-bold text-rose-300 mt-1">{demoTick?.alerts.length ?? 0}</div>
              <div className="text-[10px] text-slate-400 mt-1">{demoTick?.scenario.event_name}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(demoTick?.zones || []).map((z) => (
                <div
                  key={z.id}
                  className={`rounded-xl border p-4 bg-[#0d1925] ${
                    z.state === 'alert'
                      ? 'border-rose-500/60'
                      : z.state === 'warning'
                      ? 'border-amber-500/50'
                      : 'border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <b className="text-sm text-white">{z.name}</b>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-amber-300">
                      DEMO DATA
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between mt-3">
                    <span className="text-2xl font-mono font-bold text-white">{z.count}</span>
                    <span className="text-xs text-slate-400">
                      {z.density_pct}% of demo limit ({z.capacity})
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden mt-2">
                    <div
                      className={`h-full rounded-full ${
                        z.state === 'alert' ? 'bg-rose-500' : z.state === 'warning' ? 'bg-amber-400' : 'bg-cyan-400'
                      }`}
                      style={{ width: `${Math.min(100, z.density_pct)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-400 mt-2">
                    <span>Flow: {z.flow_speed}</span>
                    <span>Turbulence: {z.turbulence}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0d1925] p-4">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-sm font-semibold text-white">Simulated Density Trend</h3>
                  <p className="text-[11px] text-slate-400">DEMO DATA · Live rolling window</p>
                </div>
                <Activity size={16} className="text-cyan-400" />
              </div>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={demoChart}>
                    <CartesianGrid stroke="#1b2a38" vertical={false} />
                    <XAxis dataKey="t" tick={{ fill: '#687b8c', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: '#687b8c', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ background: '#0d1925', border: '1px solid #334155', fontSize: 11 }} />
                    <Area type="monotone" dataKey="count" stroke="#22d3ee" fill="#22d3ee33" isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* REAL CV MODE (LIVE WEBCAM & UPLOADED VIDEO) */}
      {mode === 'cv' && (
        <div className="space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs">{error}</div>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-8 rounded-xl border border-slate-800 bg-[#0d1925] overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Video size={16} className="text-cyan-400" />
                  <b className="text-sm text-white">{sourceName || 'Select Live Webcam or Upload Video'}</b>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                    YOLO11n + ByteTrack ({modelStatus})
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={startWebcam}
                    className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white flex items-center gap-1.5"
                  >
                    <Camera size={14} /> Live Webcam
                  </button>
                  <button
                    onClick={() => fileRef.current?.click()}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-semibold text-white flex items-center gap-1.5"
                  >
                    <Upload size={14} /> Upload Video
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="video/*"
                    hidden
                    onChange={(e) => e.target.files?.[0] && handleUpload(e.target.files[0])}
                  />
                </div>
              </div>

              {/* Video Canvas + Synchronized Overlay */}
              <div ref={videoContainerRef} className="relative bg-black h-[480px] flex items-center justify-center">
                <div className="relative" style={{ width: imageWidth, height: imageHeight }} onClick={videoPoint}>
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  onLoadedMetadata={() => { if (videoRef.current?.videoWidth && videoRef.current.videoHeight) setVideoAspect(videoRef.current.videoWidth / videoRef.current.videoHeight); }}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onSeeked={() => videoRef.current && syncOverlayForTime(videoRef.current.currentTime)}
                  onTimeUpdate={() => videoRef.current && syncOverlayForTime(videoRef.current.currentTime)}
                  className="w-full h-full object-fill"
                />
                <canvas ref={canvasRef} className="hidden" />
                <div className="absolute inset-0 pointer-events-none">
                  <svg viewBox="0 0 1000 562.5" preserveAspectRatio="none" className="w-full h-full">
                    {zones.map((z) => (
                      <polygon
                        key={z.id}
                        points={z.polygon.map(([x, y]) => `${x * 1000},${y * 562.5}`).join(' ')}
                        className={`zone-poly ${
                          zoneResults[z.id]?.state === 'alert'
                            ? 'zone-alert'
                            : zoneResults[z.id]?.state === 'warning'
                            ? 'zone-warning'
                            : ''
                        }`}
                      />
                    ))}
                    {drawing && vertices.length > 0 && (
                      <polygon
                        points={vertices.map(([x, y]) => `${x * 1000},${y * 562.5}`).join(' ')}
                        className="zone-draw"
                      />
                    )}
                    {boxes.map((b) => (
                      <g key={b.id}>
                        <rect
                          x={(b.box[0] / (videoRef.current?.videoWidth || 1)) * 1000}
                          y={(b.box[1] / (videoRef.current?.videoHeight || 1)) * 562.5}
                          width={((b.box[2] - b.box[0]) / (videoRef.current?.videoWidth || 1)) * 1000}
                          height={((b.box[3] - b.box[1]) / (videoRef.current?.videoHeight || 1)) * 562.5}
                          className="detection-box"
                        />
                        <text
                          x={(b.box[0] / (videoRef.current?.videoWidth || 1)) * 1000 + 4}
                          y={(b.box[1] / (videoRef.current?.videoHeight || 1)) * 562.5 + 15}
                          className="det-label"
                        >
                          Person #{b.id} · {Math.round(b.confidence * 100)}%
                        </text>
                      </g>
                    ))}
                  </svg>
                </div>
                </div>
                {!source && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6">
                    <Video size={34} className="text-cyan-400 mb-2" />
                    <div className="text-sm font-semibold text-white">Ready for Real Computer Vision Inference</div>
                    <p className="text-xs text-slate-400 mt-1 max-w-md">
                      Start Live Webcam or Upload Video to run YOLO11n person detection, temporary ByteTrack IDs, optical-flow movement analysis, and zone alerts.
                    </p>
                  </div>
                )}
              </div>

              {/* Uploaded Video Preview & Incremental Analysis Controls */}
              {source.startsWith('video:') && (
                <div className="p-3 bg-slate-900/80 border-t border-slate-800 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {!running && uploadedReady && (
                        <button
                          onClick={startUploadedAnalysis}
                          className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1"
                        >
                          <Play size={13} /> Start Analysis
                        </button>
                      )}
                      {running && (
                        <button
                          onClick={() => {
                            const next = !analysisPaused;
                            setAnalysisPaused(next);
                            if (next) videoRef.current?.pause();
                            else videoRef.current?.play();
                          }}
                          className="px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-white font-semibold flex items-center gap-1"
                        >
                          {analysisPaused ? <Play size={13} /> : <Pause size={13} />}
                          {analysisPaused ? 'Resume' : 'Pause'}
                        </button>
                      )}
                      <button
                        onClick={restartUploadedAnalysis}
                        className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold flex items-center gap-1"
                      >
                        <RefreshCw size={13} /> Restart
                      </button>
                      <button
                        onClick={stopAll}
                        className="px-3 py-1.5 rounded bg-rose-900/60 hover:bg-rose-800 text-rose-200 font-semibold flex items-center gap-1"
                      >
                        <Square size={12} /> Stop
                      </button>
                    </div>
                    <div className="font-mono text-slate-300">
                      Duration: {fmtTime(videoDuration)}
                    </div>
                  </div>

                  {/* Separate AI Processing Progress vs Playback Progress */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <div className="flex justify-between text-[11px] text-cyan-300 mb-1">
                        <span>AI Processing Progress</span>
                        <span className="font-mono">{fmtTime(processingTime)} / {fmtTime(videoDuration)}</span>
                      </div>
                      <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-cyan-400"
                          style={{ width: `${videoDuration ? Math.min(100, (processingTime / videoDuration) * 100) : 0}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] text-emerald-300 mb-1">
                        <span>Video Playback Progress</span>
                        <span className="font-mono">{fmtTime(playbackTime)} / {fmtTime(videoDuration)}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={videoDuration || 1}
                        step={0.1}
                        value={playbackTime}
                        onChange={(e) => {
                          const t = Number(e.target.value);
                          if (videoRef.current) videoRef.current.currentTime = t;
                          syncOverlayForTime(t);
                        }}
                        className="w-full accent-emerald-400"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Metrics Footer */}
              <div className="px-4 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap gap-5 font-mono">
                  <div><span className="text-slate-400">VISIBLE PEOPLE: </span><b className="text-white">{boxes.length}</b></div>
                  <div><span className="text-slate-400">FPS: </span><b className="text-cyan-300">{connected ? fps.toFixed(1) : '—'}</b></div>
                  <div><span className="text-slate-400">LATENCY: </span><b className="text-cyan-300">{connected ? `${Math.round(latency * 1000)} ms` : '—'}</b></div>
                  <div className="flex items-center gap-1">
                    <Waves size={13} className="text-cyan-400" />
                    <span className="text-slate-400">FLOW: </span>
                    <b className={flowMetrics.unusual_movement ? 'text-rose-400' : 'text-emerald-300'}>
                      {flowMetrics.flow_speed} ({flowMetrics.unusual_movement ? 'UNUSUAL' : 'NORMAL'})
                    </b>
                  </div>
                </div>
                <button
                  onClick={() => (location.href = '/api/alerts.csv')}
                  className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1"
                >
                  <Download size={13} /> Export CSV
                </button>
              </div>
            </div>

            {/* Right Sidebar: Zone Drawing, Occupancy & Timestamped Incidents */}
            <div className="xl:col-span-4 space-y-4">
              <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <b className="text-sm text-white">Monitoring Zones ({zones.length})</b>
                  <button
                    onClick={() => {
                      setVertices([]);
                      setDrawing(true);
                      setZoneName(`Zone ${zones.length + 1}`);
                    }}
                    disabled={!source}
                    className="px-2.5 py-1 rounded bg-cyan-600 disabled:opacity-40 text-xs font-semibold text-white flex items-center gap-1"
                  >
                    <Plus size={13} /> Draw Zone
                  </button>
                </div>

                {drawing && (
                  <div className="p-2.5 rounded bg-cyan-950/40 border border-cyan-500/40 space-y-2 text-xs">
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        value={zoneName}
                        onChange={(e) => setZoneName(e.target.value)}
                        className="col-span-2 rounded bg-slate-900 border border-slate-700 px-2 py-1 text-white"
                        placeholder="Zone name"
                      />
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={zoneAreaSqm}
                        onChange={(e) => setZoneAreaSqm(Math.max(0, Number(e.target.value)))}
                        className="rounded bg-slate-900 border border-slate-700 px-2 py-1 text-white"
                        placeholder="Area m²"
                        title="Optional calibrated area in m² for people/m² density"
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-cyan-300">{vertices.length} points clicked on video</span>
                      <div className="flex gap-1.5">
                        <button onClick={() => setDrawing(false)} className="px-2 py-1 rounded bg-slate-800 text-slate-300">Cancel</button>
                        <button onClick={finishZone} className="px-2 py-1 rounded bg-cyan-600 text-white">Finish</button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {zones.map((z) => {
                    const r = zoneResults[z.id];
                    const density = r?.density_per_sqm ?? (z.area_sqm && z.area_sqm > 0 && typeof r?.count === 'number' ? Number((r.count / z.area_sqm).toFixed(2)) : null);
                    return (
                      <div key={z.id} className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800 flex items-center justify-between text-xs">
                        <div>
                          <b className="text-slate-100">{z.name}</b>
                          <div className="text-[11px] text-slate-400">
                            Warn {z.warning} · Alert {z.alert} · State: {r?.state || 'idle'}
                            {density !== null ? ` · ${density} ppl/m²` : z.area_sqm ? ` · ${z.area_sqm} m²` : ' · uncalibrated'}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-base font-bold text-cyan-300">{r?.count ?? '—'}</span>
                          <button
                            onClick={() => saveZones(zones.filter((x) => x.id !== z.id))}
                            className="text-slate-500 hover:text-rose-400"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="text-[11px] text-slate-400 bg-slate-900/60 p-2 rounded border border-slate-800 flex items-start gap-2">
                  <ShieldCheck size={14} className="text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    Track IDs (Person #1, Person #2) are temporary session identifiers only — no facial recognition or identity tracking. Total track IDs is not a guaranteed unique-person count.
                  </span>
                </div>
              </div>

              {/* Timestamped Incident List (clickable to seek video & show overlay) */}
              <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-4 space-y-2">
                <b className="text-sm text-white">Timestamped Incidents ({alerts.length})</b>
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {alerts.slice(0, 12).map((a) => (
                    <button
                      key={a.id}
                      onClick={() => jumpToIncident(a)}
                      className="w-full text-left p-2.5 rounded-lg bg-slate-900/70 hover:bg-slate-800 border border-slate-800 text-xs"
                    >
                      <div className="flex justify-between font-semibold text-slate-100">
                        <span>{a.zone_name}</span>
                        <span className="font-mono text-amber-300">Peak {a.peak}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {a.media_time != null ? `Video @ ${fmtTime(a.media_time)}` : new Date(a.activated * 1000).toLocaleTimeString()} · {a.data_source}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* CV Trend Chart */}
          <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-4">
            <div className="flex items-center justify-between mb-2">
              <b className="text-sm text-white">Real CV Occupancy Trend</b>
              <label className="text-xs text-slate-400 flex items-center gap-2">
                Confidence {Math.round(confidence * 100)}%
                <input type="range" min={0.1} max={0.9} step={0.05} value={confidence} onChange={(e) => setConfidence(Number(e.target.value))} />
              </label>
            </div>
            <div className="h-40">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={cvChart}>
                  <CartesianGrid stroke="#1b2a38" vertical={false} />
                  <XAxis dataKey="t" tick={{ fill: '#687b8c', fontSize: 10 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: '#687b8c', fontSize: 10 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ background: '#0d1925', border: '1px solid #334155', fontSize: 11 }} />
                  <Area type="monotone" dataKey="count" stroke="#10b981" fill="#10b98133" isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* FUTURE-READY RTSP / CCTV ARCHITECTURE */}
      {mode === 'rtsp' && (
        <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-6 space-y-4">
          <div className="flex items-center gap-2 text-cyan-300 font-semibold text-sm">
            <Radio size={17} /> Future-Ready RTSP / ONVIF CCTV Ingestion Architecture
          </div>
          <p className="text-xs text-slate-300 max-w-3xl">
            CrowdGuard AI uses a modular OpenCV frame-ingestion interface. External IP cameras (RTSP/H.264) connect to the exact same YOLO11n + ByteTrack + Optical Flow pipeline used by Live Webcam and Uploaded Video. No external CCTV stream is connected in this local hackathon demo.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">Configured RTSP Stream URI (Architecture Preview)</label>
              <input
                value={rtspUrl}
                onChange={(e) => setRtspUrl(e.target.value)}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-slate-100 font-mono"
              />
            </div>
            <div className="rounded-lg bg-slate-900/70 border border-slate-800 p-3 text-slate-400">
              <b className="text-slate-200 block mb-1">Privacy-Preserving Edge Pipeline</b>
              Frames are decoded in-memory, processed locally for aggregate zone counts &amp; optical flow, and discarded immediately without raw video retention.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
