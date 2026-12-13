import L from 'leaflet';
import { LocateFixed, MapPin, MessageCircle, Navigation, Phone, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { LookupItemResult } from '../../shared/types.ts';
import { useI18n } from '../i18n/useI18n.ts';
import {
  buildGoogleMapsUrl,
  buildTelUrl,
  buildWhatsAppStockUrl,
  findNearestKendrasByCoords,
  findNearestKendrasByPin,
  type KendraWithDistance,
} from '../lib/geo.ts';

interface KendraMapProps {
  items: readonly LookupItemResult[];
  onNearestChange: (nearest: KendraWithDistance | null) => void;
}

function createPinIcon(index: number): L.DivIcon {
  return L.divIcon({
    className: 'saltlens-map-pin',
    html: `<div style="background:#0F766E;color:#fff;width:28px;height:28px;border-radius:9999px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);">${index + 1}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

export function KendraMap({ items, onNearestChange }: KendraMapProps) {
  const { t } = useI18n();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);

  const [pinInput, setPinInput] = useState('122001');
  const [kendras, setKendras] = useState<KendraWithDistance[]>([]);
  const [locating, setLocating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const primaryPmbi = items.find((i) => i.pmbiMatch !== null)?.pmbiMatch ?? null;
  const primaryGenericLabel = primaryPmbi
    ? primaryPmbi.genericName
    : items[0]?.normalized.salts.map((s) => `${s.canonicalSalt} ${s.strength}`).join(' + ') ?? '';

  // Load initial Gurugram sample shard so the map has an immediate helpful preview.
  useEffect(() => {
    let cancelled = false;
    findNearestKendrasByPin('122001', 3)
      .then((res) => {
        if (cancelled) return;
        setKendras(res.kendras);
        onNearestChange(res.kendras[0] ?? null);
      })
      .catch(() => {
        // Ignore initial preload errors cleanly.
      });
    return () => {
      cancelled = true;
    };
  }, [onNearestChange]);

  // Mount & sync Leaflet map when kendras change.
  useEffect(() => {
    if (!mapContainerRef.current) return;

    if (!mapInstanceRef.current) {
      const map = L.map(mapContainerRef.current, {
        center: [28.4694, 77.0125],
        zoom: 12,
        scrollWheelZoom: false,
      });
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);
      markersLayerRef.current = L.layerGroup().addTo(map);
      mapInstanceRef.current = map;
    }

    const map = mapInstanceRef.current;
    const layer = markersLayerRef.current;
    if (!layer) return;

    layer.clearLayers();
    if (kendras.length > 0) {
      const bounds: L.LatLngExpression[] = [];
      kendras.forEach((k, idx) => {
        bounds.push([k.lat, k.lng]);
        L.marker([k.lat, k.lng], { icon: createPinIcon(idx) })
          .bindPopup(`<strong>${k.name}</strong><br/>${k.kendra_code}<br/>PIN: ${k.pin}`)
          .addTo(layer);
      });
      map.fitBounds(L.latLngBounds(bounds), { padding: [36, 36], maxZoom: 14 });
    }
  }, [kendras]);

  useEffect(() => {
    return () => {
      mapInstanceRef.current?.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  const handlePinSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pinInput.trim();
    if (!/^\d{6}$/.test(cleaned)) {
      setNotice(t.kendra.pinError);
      return;
    }

    setNotice(null);
    setLocating(true);
    try {
      const res = await findNearestKendrasByPin(cleaned, 3);
      setKendras(res.kendras);
      onNearestChange(res.kendras[0] ?? null);
      if (!res.shardFound || res.kendras.length === 0) {
        setNotice(t.kendra.noShard);
      }
    } catch {
      setNotice(t.kendra.pinError);
    } finally {
      setLocating(false);
    }
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setNotice(t.kendra.gpsError);
      return;
    }
    setNotice(null);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          // Coordinates stay strictly in browser RAM; never transmitted to /api/*.
          const res = await findNearestKendrasByCoords(
            pos.coords.latitude,
            pos.coords.longitude,
            3,
          );
          setKendras(res.kendras);
          onNearestChange(res.kendras[0] ?? null);
          if (!res.shardFound || res.kendras.length === 0) {
            setNotice(t.kendra.noShard);
          }
        } catch {
          setNotice(t.kendra.gpsError);
        } finally {
          setLocating(false);
        }
      },
      () => {
        setLocating(false);
        setNotice(t.kendra.gpsError);
      },
      { enableHighAccuracy: false, timeout: 8000 },
    );
  };

  return (
    <section
      id="kendra-map-section"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <MapPin className="h-5 w-5 text-[#0F766E]" />
            <span>{t.kendra.title}</span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">{t.kendra.privacyNote}</p>
        </div>
      </div>

      <form onSubmit={handlePinSearch} className="mt-3 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
            placeholder={t.kendra.pinPlaceholder}
            aria-label={t.kendra.pinPlaceholder}
            className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3 pl-9 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={locating}
          className="rounded-xl bg-[#0F766E] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0D655E] disabled:bg-slate-300"
        >
          {t.kendra.searchPin}
        </button>
        <button
          type="button"
          disabled={locating}
          onClick={handleUseGps}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
        >
          <LocateFixed className="h-4 w-4 text-[#0F766E]" />
          <span>{locating ? t.kendra.locating : t.kendra.useGps}</span>
        </button>
      </form>

      {notice && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {notice}
        </div>
      )}

      <div
        ref={mapContainerRef}
        className="mt-3 h-60 w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
      />

      <div className="mt-4 space-y-3">
        {kendras.map((k, idx) => (
          <div
            key={k.kendra_code}
            className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#0F766E] text-[11px] font-bold text-white">
                    {idx + 1}
                  </span>
                  <span className="text-sm font-bold text-slate-900">{k.name}</span>
                </div>
                <p className="mt-1 text-xs font-semibold text-[#0F766E]">
                  {k.kendra_code} · PIN {k.pin}
                </p>
                <p className="mt-0.5 text-xs text-slate-600">{k.address}</p>
              </div>
              <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
                {k.distanceKm.toFixed(1)} {t.kendra.distanceKm}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              <a
                href={buildTelUrl(k.phone)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Phone className="h-3.5 w-3.5 text-[#0F766E]" />
                <span>{t.kendra.call}</span>
              </a>
              <a
                href={buildWhatsAppStockUrl(
                  k.phone,
                  primaryPmbi?.drugCode ?? '',
                  primaryGenericLabel,
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                <span>{t.kendra.whatsapp}</span>
              </a>
              <a
                href={buildGoogleMapsUrl(k.lat, k.lng)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Navigation className="h-3.5 w-3.5 text-[#0F766E]" />
                <span>{t.kendra.directions}</span>
              </a>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
