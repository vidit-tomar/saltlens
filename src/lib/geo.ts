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
  isExactPinMatch?: boolean;
}

export interface CentroidRecord {
  lat: number;
  lng: number;
  count: number;
  state: string;
  isDemo?: boolean;
}

export type CentroidsMap = Record<string, CentroidRecord>;
export type PinCoordsMap = Record<string, [number, number]>;
export type KendraSearchMode = 'pin' | 'gps';

export interface KendraLookupResult {
  kendras: KendraWithDistance[];
  shardFound: boolean;
  usedFallback: boolean;
  exactCount?: number;
  neighborCount?: number;
  radiusKm?: number;
}

export const DEFAULT_NEIGHBOR_RADIUS_KM = 15;

type FetchLike = typeof fetch;

let cachedCentroids: CentroidsMap | null = null;
const shardCache = new Map<string, KendraRecord[]>();
const pinCoordsCache = new Map<string, PinCoordsMap>();

// Approximate regional centers by 1-digit / 2-digit Indian PIN prefix for graceful fallback.
const PIN2_APPROX_COORDS: Record<string, [number, number]> = {
  '11': [28.6139, 77.209], // Delhi
  '12': [28.4595, 77.0266], // Haryana / Gurugram
  '13': [30.3782, 76.7767], // Ambala / Chandigarh belt
  '14': [30.901, 75.8573], // Punjab
  '16': [30.7333, 76.7794], // Chandigarh
  '17': [31.1048, 77.1734], // Himachal Pradesh
  '18': [32.7266, 74.857], // Jammu
  '19': [34.0837, 74.7973], // Kashmir
  '20': [28.5355, 77.391], // Noida / Western UP
  '22': [26.8467, 80.9462], // Lucknow
  '24': [29.9457, 78.1642], // Uttarakhand / Bareilly
  '28': [27.1767, 78.0081], // Agra
  '30': [26.9124, 75.7873], // Jaipur
  '31': [24.5854, 73.7125], // Udaipur
  '32': [25.2138, 75.8648], // Kota
  '34': [26.2389, 73.0243], // Jodhpur
  '36': [22.3039, 70.8022], // Rajkot
  '38': [23.0225, 72.5714], // Ahmedabad
  '39': [21.1702, 72.8311], // Surat
  '40': [19.076, 72.8777], // Mumbai
  '41': [18.5204, 73.8567], // Pune
  '44': [21.1458, 79.0882], // Nagpur
  '45': [22.7196, 75.8577], // Indore
  '46': [23.2599, 77.4126], // Bhopal
  '49': [21.2514, 81.6296], // Raipur
  '50': [17.385, 78.4867], // Hyderabad
  '52': [16.5062, 80.648], // Vijayawada
  '53': [17.6868, 83.2185], // Visakhapatnam
  '56': [12.9716, 77.5946], // Bengaluru
  '57': [12.2958, 76.6394], // Mysuru / Mangaluru
  '58': [15.3647, 75.124], // Hubballi
  '60': [13.0827, 80.2707], // Chennai
  '62': [9.9252, 78.1198], // Madurai
  '64': [11.0168, 76.9558], // Coimbatore
  '67': [11.2588, 75.7804], // Kozhikode
  '68': [9.9312, 76.2673], // Kochi / Ernakulam
  '69': [8.5241, 76.9366], // Thiruvananthapuram
  '70': [22.5726, 88.3639], // Kolkata
  '73': [26.7271, 88.3953], // Siliguri / Sikkim
  '75': [20.2961, 85.8245], // Bhubaneswar
  '78': [26.1445, 91.7362], // Guwahati / Assam
  '79': [25.5788, 91.8933], // Northeast
  '80': [25.5941, 85.1376], // Patna
  '83': [23.3441, 85.3096], // Ranchi
};

const PIN1_APPROX_COORDS: Record<string, [number, number]> = {
  '1': [28.6139, 77.209],
  '2': [26.8467, 80.9462],
  '3': [24.5, 73.5],
  '4': [19.9, 75.3],
  '5': [15.8, 78.0],
  '6': [11.5, 78.0],
  '7': [22.6, 88.3],
  '8': [24.8, 85.2],
};

function estimateCoordsForPin(pin: string): [number, number] {
  const pin2 = pin.slice(0, 2);
  if (pin2 in PIN2_APPROX_COORDS) {
    return PIN2_APPROX_COORDS[pin2];
  }
  return PIN1_APPROX_COORDS[pin[0]] ?? [22.5, 78.9];
}

export function resetGeoCache(): void {
  cachedCentroids = null;
  shardCache.clear();
  pinCoordsCache.clear();
}

export function formatKendraDistanceLabel(
  kendra: Pick<KendraWithDistance, 'pin' | 'distanceKm' | 'isExactPinMatch'>,
  mode: KendraSearchMode,
  searchedPin?: string,
  lang: 'en' | 'hi' = 'en',
): string {
  const formattedKm = kendra.distanceKm.toFixed(1);
  if (mode === 'gps') {
    return lang === 'hi' ? `~${formattedKm} किमी दूर` : `~${formattedKm} km away`;
  }
  const targetPin = searchedPin?.trim() || kendra.pin;
  const isExact = kendra.isExactPinMatch ?? kendra.pin === targetPin;
  if (isExact) {
    return lang === 'hi' ? `पिन ${targetPin} में` : `In PIN ${targetPin}`;
  }
  return lang === 'hi'
    ? `पिन ${targetPin} से ~${formattedKm} किमी`
    : `~${formattedKm} km from PIN ${targetPin}`;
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

async function safeFetchJson<T>(url: string, fetcher: FetchLike): Promise<T | null> {
  try {
    const res = await fetcher(url);
    if (!res.ok) {
      return null;
    }
    // Guard against Vite / Cloudflare Pages SPA index.html fallbacks returning 200 text/html.
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return null;
    }
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function loadCentroids(fetcher: FetchLike = fetch): Promise<CentroidsMap> {
  if (cachedCentroids) {
    return cachedCentroids;
  }
  const data = await safeFetchJson<CentroidsMap>('/data/kendras/centroids.json', fetcher);
  if (!data) {
    throw new Error('Could not load Kendra centroids.');
  }
  cachedCentroids = data;
  return cachedCentroids;
}

export async function loadPinShard(
  pin2: string,
  fetcher: FetchLike = fetch,
): Promise<KendraRecord[]> {
  if (shardCache.has(pin2)) {
    return shardCache.get(pin2)!;
  }
  const data = await safeFetchJson<KendraRecord[]>(`/data/kendras/${pin2}.json`, fetcher);
  if (!Array.isArray(data)) {
    return [];
  }
  shardCache.set(pin2, data);
  return data;
}

export async function loadPinCoordsShard(
  pin2: string,
  fetcher: FetchLike = fetch,
): Promise<PinCoordsMap | null> {
  if (pinCoordsCache.has(pin2)) {
    return pinCoordsCache.get(pin2)!;
  }
  const data = await safeFetchJson<PinCoordsMap>(`/data/kendras/pins/${pin2}.json`, fetcher);
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return null;
  }
  pinCoordsCache.set(pin2, data);
  return data;
}

function deduplicateAndMeasure(
  records: readonly KendraRecord[],
  refLat: number,
  refLng: number,
  exactPin?: string,
): KendraWithDistance[] {
  const seen = new Set<string>();
  const measured: KendraWithDistance[] = [];
  for (const rec of records) {
    const codeKey = rec.kendra_code.trim().toUpperCase();
    if (!codeKey || seen.has(codeKey)) continue;
    seen.add(codeKey);
    measured.push({
      ...rec,
      distanceKm: haversineKm(refLat, refLng, rec.lat, rec.lng),
      isExactPinMatch: exactPin ? rec.pin === exactPin : false,
    });
  }
  return measured;
}

function rankKendras(
  records: readonly KendraRecord[],
  refLat: number,
  refLng: number,
  limit: number,
): KendraWithDistance[] {
  return deduplicateAndMeasure(records, refLat, refLng)
    .sort((a, b) => a.distanceKm - b.distanceKm || a.kendra_code.localeCompare(b.kendra_code))
    .slice(0, limit);
}

function resolvePinReferenceCoords(
  pin: string,
  pinCoordsMap: PinCoordsMap | null,
  primaryShard: readonly KendraRecord[],
): [number, number] {
  const exactCoord = pinCoordsMap?.[pin];
  if (Array.isArray(exactCoord) && exactCoord.length === 2) {
    return [exactCoord[0], exactCoord[1]];
  }

  const exactKendras = primaryShard.filter((k) => k.pin === pin);
  if (exactKendras.length > 0) {
    const refLat = exactKendras.reduce((acc, k) => acc + k.lat, 0) / exactKendras.length;
    const refLng = exactKendras.reduce((acc, k) => acc + k.lng, 0) / exactKendras.length;
    return [refLat, refLng];
  }

  if (pinCoordsMap) {
    for (const prefixLen of [5, 4, 3]) {
      const prefix = pin.slice(0, prefixLen);
      const matches = Object.entries(pinCoordsMap)
        .filter(([k, coords]) => k.startsWith(prefix) && Array.isArray(coords) && coords.length === 2)
        .map(([, coords]) => coords);
      if (matches.length > 0) {
        const refLat = matches.reduce((acc, c) => acc + c[0], 0) / matches.length;
        const refLng = matches.reduce((acc, c) => acc + c[1], 0) / matches.length;
        return [refLat, refLng];
      }
    }
  }

  return estimateCoordsForPin(pin);
}

export async function findNearestKendrasByCoords(
  lat: number,
  lng: number,
  limit = 10,
  fetcher: FetchLike = fetch,
): Promise<KendraLookupResult> {
  const centroids = await loadCentroids(fetcher);
  const sortedPrefixes = Object.entries(centroids)
    .filter(([pin2, c]) => /^\d{2}$/.test(pin2) && c && typeof c.lat === 'number' && typeof c.lng === 'number')
    .map(([pin2, c]) => ({
      pin2,
      dist: haversineKm(lat, lng, c.lat, c.lng),
    }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 3);

  const shardArrays = await Promise.all(
    sortedPrefixes.map((item) => loadPinShard(item.pin2, fetcher)),
  );
  const combined = shardArrays.flat();
  if (combined.length === 0) {
    throw new Error('Could not load Kendra shards.');
  }
  const kendras = rankKendras(combined, lat, lng, limit);

  return {
    kendras,
    shardFound: true,
    usedFallback: false,
    exactCount: 0,
    neighborCount: kendras.length,
  };
}

export async function findNearestKendrasByPin(
  pin: string,
  radiusKm = DEFAULT_NEIGHBOR_RADIUS_KM,
  fetcher: FetchLike = fetch,
): Promise<KendraLookupResult> {
  const cleaned = pin.trim();
  if (!/^[1-9]\d{5}$/.test(cleaned)) {
    throw new Error('Invalid 6-digit PIN code.');
  }
  const pin2 = cleaned.slice(0, 2);
  const [centroids, primaryShard, pinCoordsMap] = await Promise.all([
    loadCentroids(fetcher),
    loadPinShard(pin2, fetcher),
    loadPinCoordsShard(pin2, fetcher),
  ]);

  const [refLat, refLng] = resolvePinReferenceCoords(cleaned, pinCoordsMap, primaryShard);

  const nearbyCentroidKeys = Object.entries(centroids)
    .filter(
      ([key, c]) =>
        key !== pin2 &&
        /^\d{2}$/.test(key) &&
        c &&
        typeof c.lat === 'number' &&
        typeof c.lng === 'number',
    )
    .map(([key, c]) => ({ key, dist: haversineKm(refLat, refLng, c.lat, c.lng) }))
    .sort((a, b) => a.dist - b.dist);

  // Pull nearby border shards (within 200 km, max 4) or nearest 2 shards when primary is absent.
  const neighborShardKeys =
    primaryShard.length > 0
      ? nearbyCentroidKeys.filter((item) => item.dist <= 200).slice(0, 4).map((item) => item.key)
      : nearbyCentroidKeys.slice(0, 2).map((item) => item.key);

  const neighborShards = await Promise.all(neighborShardKeys.map((key) => loadPinShard(key, fetcher)));
  const pool = primaryShard.concat(neighborShards.flat());

  if (pool.length === 0) {
    throw new Error('Could not load Kendra shards.');
  }

  const measured = deduplicateAndMeasure(pool, refLat, refLng, cleaned);
  const exactMatches = measured
    .filter((k) => k.isExactPinMatch)
    .sort((a, b) => a.distanceKm - b.distanceKm || a.kendra_code.localeCompare(b.kendra_code));
  const nearbyNeighbors = measured
    .filter((k) => !k.isExactPinMatch && k.distanceKm <= radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm || a.kendra_code.localeCompare(b.kendra_code));

  const combined = [...exactMatches, ...nearbyNeighbors];
  const shardFound = primaryShard.length > 0;

  if (combined.length > 0) {
    return {
      kendras: combined,
      shardFound,
      usedFallback: !shardFound,
      exactCount: exactMatches.length,
      neighborCount: nearbyNeighbors.length,
      radiusKm,
    };
  }

  // Sparse rural PIN fallback: nothing matched exact PIN or 15 km radius -> show nearest 3.
  const nearestFallback = measured
    .sort((a, b) => a.distanceKm - b.distanceKm || a.kendra_code.localeCompare(b.kendra_code))
    .slice(0, 3);

  return {
    kendras: nearestFallback,
    shardFound,
    usedFallback: !shardFound,
    exactCount: 0,
    neighborCount: nearestFallback.length,
    radiusKm,
  };
}
