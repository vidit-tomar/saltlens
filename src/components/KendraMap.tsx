import L from 'leaflet';
import {
  Loader2,
  LocateFixed,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Search,
} from 'lucide-react';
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
    html: `<div style="background:#1B5E53;color:#FAF5EB;width:28px;height:28px;border-radius:9999px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;border:2px solid #FAF5EB;box-shadow:0 3px 10px rgba(36,31,25,0.28);">${index + 1}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function createUserLocationIcon(): L.DivIcon {
  return L.divIcon({
    className: 'saltlens-user-pin',
    html: '<div style="background:#3B5F85;width:16px;height:16px;border-radius:9999px;border:3px solid #FAF5EB;box-shadow:0 0 0 4px rgba(59,95,133,0.28);"></div>',
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function KendraMap({ items, onNearestChange }: KendraMapProps) {
  const { t } = useI18n();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const markerMapRef = useRef<Map<string, L.Marker>>(new Map());
  const onNearestChangeRef = useRef(onNearestChange);
  onNearestChangeRef.current = onNearestChange;

  const [pinInput, setPinInput] = useState('122001');
  const [kendras, setKendras] = useState<KendraWithDistance[]>([]);
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [userCoords, setUserCoords] = useState<[number, number] | null>(null);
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
        setSelectedCode(res.kendras[0]?.kendra_code ?? null);
        onNearestChangeRef.current(res.kendras[0] ?? null);
        if (res.usedFallback || !res.shardFound || res.kendras.length === 0) {
          setNotice(t.kendra.demoFallbackBanner);
        }
      })
      .catch(() => {
        // Ignore initial preload errors cleanly.
      });
    return () => {
      cancelled = true;
    };
    // Run once on mount; onNearestChange is read via ref to avoid resetting searched PINs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mount & sync Leaflet map when kendras or user coordinates change.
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

    const layer = markersLayerRef.current;
    if (!layer) return;

    layer.clearLayers();
    markerMapRef.current.clear();
    const bounds: L.LatLngExpression[] = [];

    if (userCoords) {
      bounds.push(userCoords);
      L.marker(userCoords, { icon: createUserLocationIcon() })
        .bindPopup('<strong>Your location</strong>')
        .addTo(layer);
    }

    kendras.forEach((k, idx) => {
      bounds.push([k.lat, k.lng]);
      const marker = L.marker([k.lat, k.lng], { icon: createPinIcon(idx) })
        .bindPopup(
          `<strong>${escapeHtml(k.name)}</strong><br/>${escapeHtml(k.kendra_code)}<br/>PIN: ${escapeHtml(k.pin)}`,
        )
        .addTo(layer);
      marker.on('click', () => setSelectedCode(k.kendra_code));
      markerMapRef.current.set(k.kendra_code, marker);
    });

    const syncViewport = () => {
      if (!mapInstanceRef.current) return;
      mapInstanceRef.current.invalidateSize();
      if (bounds.length > 0) {
        mapInstanceRef.current.fitBounds(L.latLngBounds(bounds), {
          padding: [36, 36],
          maxZoom: 14,
        });
      }
    };

    syncViewport();
    const rafId = window.requestAnimationFrame(syncViewport);
    const timerId = window.setTimeout(() => {
      mapInstanceRef.current?.invalidateSize();
    }, 200);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
    };
  }, [kendras, userCoords]);

  useEffect(() => {
    return () => {
      mapInstanceRef.current?.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
      markerMapRef.current.clear();
    };
  }, []);

  const handleFocusKendra = (k: KendraWithDistance) => {
    setSelectedCode(k.kendra_code);
    const map = mapInstanceRef.current;
    const marker = markerMapRef.current.get(k.kendra_code);
    if (map) {
      map.setView([k.lat, k.lng], Math.max(map.getZoom(), 14), { animate: true });
      marker?.openPopup();
    }
  };

  const handlePinSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pinInput.trim();
    if (!/^\d{6}$/.test(cleaned)) {
      setNotice(t.kendra.pinError);
      return;
    }

    setNotice(null);
    setUserCoords(null);
    setLocating(true);
    try {
      const res = await findNearestKendrasByPin(cleaned, 3);
      setKendras(res.kendras);
      setSelectedCode(res.kendras[0]?.kendra_code ?? null);
      onNearestChangeRef.current(res.kendras[0] ?? null);
      if (res.usedFallback || !res.shardFound || res.kendras.length === 0) {
        setNotice(t.kendra.demoFallbackBanner);
      }
    } catch {
      setNotice(t.kendra.pinError);
    } finally {
      setLocating(false);
    }
  };

  const handleUseGps = () => {
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setNotice(t.kendra.gpsInsecure);
      return;
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator) || !navigator.geolocation) {
      setNotice(t.kendra.gpsError);
      return;
    }

    setNotice(null);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          // Coordinates stay strictly in browser RAM; never transmitted to /api/*.
          const coords: [number, number] = [pos.coords.latitude, pos.coords.longitude];
          setUserCoords(coords);
          const res = await findNearestKendrasByCoords(coords[0], coords[1], 3);
          setKendras(res.kendras);
          setSelectedCode(res.kendras[0]?.kendra_code ?? null);
          onNearestChangeRef.current(res.kendras[0] ?? null);
          const furthestDistance = res.kendras[0]?.distanceKm ?? 0;
          if (res.usedFallback || !res.shardFound || res.kendras.length === 0 || furthestDistance > 60) {
            setNotice(t.kendra.demoFallbackBanner);
          }
        } catch {
          setNotice(t.kendra.gpsError);
        } finally {
          setLocating(false);
        }
      },
      (err) => {
        setLocating(false);
        setUserCoords(null);
        if (err.code === 1) {
          setNotice(t.kendra.gpsDenied);
        } else if (err.code === 3) {
          setNotice(t.kendra.gpsTimeout);
        } else {
          setNotice(t.kendra.gpsError);
        }
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  };

  return (
    <section
      id="kendra-map-section"
      className="rounded-2xl border border-[#DDD0BA] bg-[#FAF5EB] p-4 shadow-[0_1px_3px_rgba(36,31,25,0.05)] sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-extrabold tracking-[-0.02em] text-[#241F19]">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#E3ECE6] text-[#1B5E53] ring-1 ring-[#B8CCC0]">
              <MapPin className="h-4 w-4" />
            </span>
            <span>{t.kendra.title}</span>
          </h2>
          <p className="mt-1 text-xs text-[#5A5144]">{t.kendra.privacyNote}</p>
        </div>
      </div>

      <form onSubmit={handlePinSearch} className="mt-3.5 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-[#857968]" />
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
            placeholder={t.kendra.pinPlaceholder}
            aria-label={t.kendra.pinPlaceholder}
            className="w-full rounded-xl border border-[#D4C5AC] bg-[#F1E8D7] py-2.5 pr-3 pl-9 font-mono text-sm text-[#241F19] transition placeholder:text-[#857968] focus:border-[#1B5E53] focus:bg-[#FAF5EB] focus:ring-2 focus:ring-[#1B5E53]/15 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={locating}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1B5E53] px-4 py-2.5 text-xs font-semibold text-[#FAF5EB] shadow-xs transition hover:bg-[#144940] active:scale-[0.98] disabled:bg-[#D8CBB6] disabled:text-[#6E6354]"
        >
          <span>{t.kendra.searchPin}</span>
        </button>
        <button
          type="button"
          disabled={locating}
          onClick={handleUseGps}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DDD0BA] bg-[#F1E8D7] px-4 py-2.5 text-xs font-semibold text-[#241F19] shadow-2xs transition hover:border-[#CBBBA0] hover:bg-[#E6DAC4] active:scale-[0.98] disabled:opacity-60"
        >
          {locating ? (
            <Loader2 className="h-4 w-4 animate-spin text-[#1B5E53]" />
          ) : (
            <LocateFixed className="h-4 w-4 text-[#1B5E53]" />
          )}
          <span>{locating ? t.kendra.locating : t.kendra.useGps}</span>
        </button>
      </form>

      {notice && (
        <div
          role="status"
          className="mt-3 rounded-xl border border-[#D9BE8E] bg-[#F3E7CE] px-3.5 py-2 text-xs font-medium text-[#6A460A]"
        >
          {notice}
        </div>
      )}

      {/* Split Desktop Workbench: Interactive Map Left (7 cols), Selectable Kendra Cards Right (5 cols) */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <div
            ref={mapContainerRef}
            className="h-64 w-full overflow-hidden rounded-2xl border border-[#DDD0BA] bg-[#E6DAC4] lg:h-[428px]"
          />
          {kendras.length > 0 && (
            <p className="mt-1.5 hidden text-[11px] text-[#857968] lg:block">
              {t.kendra.tapToFocus}
            </p>
          )}
        </div>

        <div className="space-y-3 lg:col-span-5">
          {kendras.map((k, idx) => {
            const isSelected = selectedCode === k.kendra_code;
            return (
              <div
                key={k.kendra_code}
                role="button"
                tabIndex={0}
                onClick={() => handleFocusKendra(k)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleFocusKendra(k);
                  }
                }}
                className={`cursor-pointer rounded-xl border p-3.5 transition ${
                  isSelected
                    ? 'border-[#1B5E53]/65 bg-[#E3ECE6] ring-1 ring-[#1B5E53]/25'
                    : 'border-[#DDD0BA] bg-[#F1E8D7]/80 hover:border-[#CBBBA0] hover:bg-[#FAF5EB]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#1B5E53] text-[11px] font-bold text-[#FAF5EB]">
                        {idx + 1}
                      </span>
                      <span className="text-sm leading-snug font-bold text-[#241F19]">{k.name}</span>
                    </div>
                    <p className="mt-1 font-mono text-[11px] font-semibold text-[#1B5E53]">
                      {k.kendra_code} · PIN {k.pin}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-xs text-[#5A5144]">{k.address}</p>
                  </div>
                  <span className="shrink-0 tabular-nums rounded-full bg-[#FAF5EB] px-2.5 py-0.5 text-[11px] font-semibold text-[#241F19] ring-1 ring-[#DDD0BA]">
                    {k.distanceKm.toFixed(1)} {t.kendra.distanceKm}
                  </span>
                </div>

                <div
                  className="mt-3 space-y-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="grid grid-cols-2 gap-1.5">
                    <a
                      href={buildTelUrl(k.phone)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#DDD0BA] bg-[#FAF5EB] px-2.5 py-1.5 text-[11px] font-semibold text-[#241F19] transition hover:bg-[#E6DAC4]/70"
                    >
                      <Phone className="h-3 w-3 text-[#1B5E53]" />
                      <span>{t.kendra.call}</span>
                    </a>
                    <a
                      href={buildGoogleMapsUrl(k.lat, k.lng)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#DDD0BA] bg-[#FAF5EB] px-2.5 py-1.5 text-[11px] font-semibold text-[#241F19] transition hover:bg-[#E6DAC4]/70"
                    >
                      <Navigation className="h-3 w-3 text-[#1B5E53]" />
                      <span>{t.kendra.directions}</span>
                    </a>
                  </div>
                  <a
                    href={buildWhatsAppStockUrl(
                      k.phone,
                      primaryPmbi?.drugCode ?? '',
                      primaryGenericLabel,
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#256B52] px-3 py-1.5 text-[11px] font-semibold text-[#FAF5EB] transition hover:bg-[#1C5440]"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>{t.kendra.whatsapp}</span>
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
