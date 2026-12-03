import { FormEvent, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Hospital, MapPin, Plus, Radar, Train, X } from 'lucide-react';
import { apiFetch } from '../api';
import { CrowdEvent, RadarWatch } from '../types';

export default function RegionalRiskRadar() {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  const [radarData, setRadarData] = useState<{
    events: CrowdEvent[];
    watches: RadarWatch[];
    transport_hotspots: any[];
    emergency_services: any[];
  } | null>(null);

  const [watchForm, setWatchForm] = useState({
    title: 'Lucknow Riverfront Crowd Watch',
    city: 'Lucknow',
    lat: 26.8467,
    lng: 80.9462,
    radius_km: 4,
    start_window: '2026-12-12 16:00',
    end_window: '2026-12-12 23:59',
    reason: 'High attendance concert + heavy traffic forecast',
  });

  const loadRadar = async () => {
    const d = await apiFetch('/radar');
    setRadarData(d);
  };

  useEffect(() => {
    loadRadar();
  }, []);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    const map = L.map(mapContainerRef.current, {
      center: [25.5, 80.5],
      zoom: 5,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group || !radarData) return;
    group.clearLayers();

    // Active monitoring watch circles
    radarData.watches.forEach((w) => {
      L.circle([w.lat, w.lng], {
        radius: w.radius_km * 1000,
        color: '#22d3ee',
        fillColor: '#06b6d4',
        fillOpacity: 0.16,
        weight: 2,
      })
        .bindPopup(
          `<b>WATCH ACTIVE: ${w.title}</b><br/>${w.city} (${w.radius_km} km)<br/>${w.start_window} → ${w.end_window}<br/><small>${w.reason}</small>`
        )
        .addTo(group);
    });

    // Event markers
    radarData.events.forEach((ev) => {
      const color =
        ev.risk_score >= 80
          ? '#f43f5e'
          : ev.risk_score >= 60
          ? '#f59e0b'
          : ev.risk_score >= 35
          ? '#22d3ee'
          : '#10b981';

      L.circleMarker([ev.lat, ev.lng], {
        radius: 10,
        color,
        fillColor: color,
        fillOpacity: 0.75,
        weight: 2,
      })
        .bindPopup(
          `<b>${ev.name}</b><br/>${ev.venue}, ${ev.city}<br/>Risk: <b>${ev.risk_score}/100 (${ev.risk_category})</b><br/>Expected: ${ev.expected_attendance.toLocaleString()}<br/>Source: ${ev.data_source}`
        )
        .addTo(group);
    });

    // Transport hotspots
    radarData.transport_hotspots.forEach((t) => {
      L.circleMarker([t.lat, t.lng], {
        radius: 6,
        color: '#60a5fa',
        fillColor: '#3b82f6',
        fillOpacity: 0.85,
        weight: 1.5,
      })
        .bindPopup(`<b>Transit Hotspot:</b> ${t.name}<br/>${t.city} · <i>${t.source}</i>`)
        .addTo(group);
    });

    // Emergency services
    radarData.emergency_services.forEach((em) => {
      L.circleMarker([em.lat, em.lng], {
        radius: 6,
        color: '#34d399',
        fillColor: '#10b981',
        fillOpacity: 0.85,
        weight: 1.5,
      })
        .bindPopup(`<b>Emergency / Medical:</b> ${em.name}<br/>${em.city} · <i>${em.source}</i>`)
        .addTo(group);
    });
  }, [radarData]);

  const addWatch = async (e: FormEvent) => {
    e.preventDefault();
    await apiFetch('/radar/watch', {
      method: 'POST',
      body: JSON.stringify(watchForm),
    });
    await loadRadar();
  };

  const removeWatch = async (id: string) => {
    await apiFetch(`/radar/watch/${id}`, { method: 'DELETE' });
    await loadRadar();
  };

  const focusCity = (lat: number, lng: number) => {
    mapRef.current?.setView([lat, lng], 12);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-white">Regional Crowd-Safety Radar</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Interactive OpenStreetMap view of upcoming events, high-risk venues, transport hubs, emergency services, and active monitoring watches.
          </p>
        </div>
        <div className="flex flex-wrap gap-3 text-[11px]">
          <span className="flex items-center gap-1.5 text-rose-300"><i className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" /> Critical / High Event</span>
          <span className="flex items-center gap-1.5 text-cyan-300"><i className="w-2.5 h-2.5 rounded-full bg-cyan-400 inline-block" /> Active Watch Zone</span>
          <span className="flex items-center gap-1.5 text-blue-300"><Train size={13} /> Transit Hotspot</span>
          <span className="flex items-center gap-1.5 text-emerald-300"><Hospital size={13} /> Emergency Medical</span>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-8 rounded-xl border border-slate-800 bg-[#0d1925] overflow-hidden">
          <div ref={mapContainerRef} className="w-full h-[500px] z-0" />
        </div>

        <div className="xl:col-span-4 space-y-4">
          <form onSubmit={addWatch} className="rounded-xl border border-slate-800 bg-[#0d1925] p-4 space-y-3 text-xs">
            <div className="flex items-center gap-2 font-semibold text-sm text-white border-b border-slate-800 pb-2">
              <Radar size={16} className="text-cyan-400" /> Activate Enhanced Monitoring Watch
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Watch Title</label>
              <input
                value={watchForm.title}
                onChange={(e) => setWatchForm({ ...watchForm, title: e.target.value })}
                className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-slate-400 mb-1">City</label>
                <input
                  value={watchForm.city}
                  onChange={(e) => setWatchForm({ ...watchForm, city: e.target.value })}
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Radius (km)</label>
                <input
                  type="number"
                  min={1}
                  max={25}
                  step={0.5}
                  value={watchForm.radius_km}
                  onChange={(e) => setWatchForm({ ...watchForm, radius_km: Number(e.target.value) })}
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-slate-400 mb-1">Start Window</label>
                <input
                  value={watchForm.start_window}
                  onChange={(e) => setWatchForm({ ...watchForm, start_window: e.target.value })}
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">End Window</label>
                <input
                  value={watchForm.end_window}
                  onChange={(e) => setWatchForm({ ...watchForm, end_window: e.target.value })}
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold flex items-center justify-center gap-1.5"
            >
              <Plus size={14} /> Activate Regional Watch
            </button>
          </form>

          <div className="rounded-xl border border-slate-800 bg-[#0d1925] p-4 space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Active Monitoring Watches ({radarData?.watches.length || 0})
            </h3>
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {(radarData?.watches || []).map((w) => (
                <div
                  key={w.id}
                  onClick={() => focusCity(w.lat, w.lng)}
                  className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800 hover:border-cyan-500/40 cursor-pointer flex items-start justify-between gap-2"
                >
                  <div>
                    <div className="text-xs font-semibold text-cyan-200 flex items-center gap-1">
                      <MapPin size={12} /> {w.title}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {w.city} · {w.radius_km} km · {w.start_window}
                    </div>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      removeWatch(w.id);
                    }}
                    className="text-slate-500 hover:text-rose-400"
                    title="Deactivate watch"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
