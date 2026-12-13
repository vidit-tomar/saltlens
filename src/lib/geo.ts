export interface KendraRecord {
  kendra_code: string;
  name: string;
  address: string;
  pin: string;
  lat: number;
  lng: number;
  phone: string;
  state: string;
}

export interface KendraWithDistance extends KendraRecord {
  distanceKm: number;
}

export interface CentroidRecord {
  lat: number;
  lng: number;
  count: number;
  state: string;
}

export type CentroidsMap = Record<string, CentroidRecord>;
type FetchLike = typeof fetch;

let cachedCentroids: CentroidsMap | null = null;
const shardCache = new Map<string, KendraRecord[]>();

export function resetGeoCache(): void {
  cachedCentroids = null;
  shardCache.clear();
}

/** Great-circle Haversine distance in kilometers computed purely in browser RAM. */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export async function loadCentroids(fetcher: FetchLike = fetch): Promise<CentroidsMap> {
  if (cachedCentroids) {
    return cachedCentroids;
  }
  const res = await fetcher('/data/kendras/centroids.json');
  if (!res.ok) {
    throw new Error('Could not load Kendra centroids.');
  }
  cachedCentroids = (await res.json()) as CentroidsMap;
  return cachedCentroids;
}

export async function loadPinShard(
  pin2: string,
  fetcher: FetchLike = fetch,
): Promise<KendraRecord[]> {
  if (shardCache.has(pin2)) {
    return shardCache.get(pin2)!;
  }
  const res = await fetcher(`/data/kendras/${pin2}.json`);
  if (!res.ok) {
    return [];
  }
  const data = (await res.json()) as KendraRecord[];
  shardCache.set(pin2, data);
  return data;
}

function rankKendras(
  records: readonly KendraRecord[],
  refLat: number,
  refLng: number,
  limit: number,
): KendraWithDistance[] {
  const seen = new Set<string>();
  const unique: KendraWithDistance[] = [];
  for (const rec of records) {
    if (seen.has(rec.kendra_code)) continue;
    seen.add(rec.kendra_code);
    unique.push({
      ...rec,
      distanceKm: haversineKm(refLat, refLng, rec.lat, rec.lng),
    });
  }
  return unique.sort((a, b) => a.distanceKm - b.distanceKm).slice(0, limit);
}

export async function findNearestKendrasByCoords(
  lat: number,
  lng: number,
  limit = 3,
  fetcher: FetchLike = fetch,
): Promise<{ kendras: KendraWithDistance[]; shardFound: boolean }> {
  const centroids = await loadCentroids(fetcher);
  const sortedPrefixes = Object.entries(centroids)
    .map(([pin2, c]) => ({
      pin2,
      dist: haversineKm(lat, lng, c.lat, c.lng),
    }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 2);

  const shardArrays = await Promise.all(
    sortedPrefixes.map((item) => loadPinShard(item.pin2, fetcher)),
  );
  const combined = shardArrays.flat();
  return {
    kendras: rankKendras(combined, lat, lng, limit),
    shardFound: combined.length > 0,
  };
}

export async function findNearestKendrasByPin(
  pin: string,
  limit = 3,
  fetcher: FetchLike = fetch,
): Promise<{ kendras: KendraWithDistance[]; shardFound: boolean }> {
  const cleaned = pin.trim();
  if (!/^\d{6}$/.test(cleaned)) {
    throw new Error('Invalid 6-digit PIN code.');
  }
  const pin2 = cleaned.slice(0, 2);
  const centroids = await loadCentroids(fetcher);
  const primaryShard = await loadPinShard(pin2, fetcher);

  if (primaryShard.length === 0) {
    return { kendras: [], shardFound: false };
  }

  const exactPinMatches = primaryShard.filter((k) => k.pin === cleaned);
  const anchorPool = exactPinMatches.length > 0 ? exactPinMatches : primaryShard;
  const refLat = anchorPool.reduce((acc, k) => acc + k.lat, 0) / anchorPool.length;
  const refLng = anchorPool.reduce((acc, k) => acc + k.lng, 0) / anchorPool.length;

  let pool = [...primaryShard];
  if (pool.length < limit) {
    const neighbor = Object.entries(centroids)
      .filter(([key]) => key !== pin2)
      .map(([key, c]) => ({ key, dist: haversineKm(refLat, refLng, c.lat, c.lng) }))
      .sort((a, b) => a.dist - b.dist)[0];
    if (neighbor) {
      pool = pool.concat(await loadPinShard(neighbor.key, fetcher));
    }
  }

  return {
    kendras: rankKendras(pool, refLat, refLng, limit),
    shardFound: true,
  };
}

export function buildTelUrl(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return 'tel:18001808080';
  if (digits.startsWith('1800') || digits.startsWith('1860')) {
    return `tel:${digits}`;
  }
  if (digits.length === 10) {
    return `tel:+91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `tel:+${digits}`;
  }
  return `tel:${digits}`;
}

export function buildWhatsAppStockUrl(
  phone: string,
  drugCode: string,
  genericDescription: string,
): string {
  const digits = phone.replace(/\D/g, '');
  const codePart = drugCode || 'GENERIC';
  const descPart = genericDescription || 'required medicine';
  const text = `Namaste, kya aapke Kendra par PMBI Drug Code ${codePart} (${descPart}) stock mein available hai?`;
  const encoded = encodeURIComponent(text);

  if (digits.length === 10) {
    return `https://wa.me/91${digits}?text=${encoded}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `https://wa.me/${digits}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

export function buildGoogleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}
