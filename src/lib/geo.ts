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

export interface KendraLookupResult {
  kendras: KendraWithDistance[];
  shardFound: boolean;
  usedFallback: boolean;
}

type FetchLike = typeof fetch;

let cachedCentroids: CentroidsMap | null = null;
const shardCache = new Map<string, KendraRecord[]>();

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
): Promise<KendraLookupResult> {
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
  const kendras = rankKendras(combined, lat, lng, limit);
  const nearestDist = kendras[0]?.distanceKm ?? 0;

  return {
    kendras,
    shardFound: combined.length > 0,
    usedFallback: combined.length > 0 && nearestDist > 120,
  };
}

export async function findNearestKendrasByPin(
  pin: string,
  limit = 3,
  fetcher: FetchLike = fetch,
): Promise<KendraLookupResult> {
  const cleaned = pin.trim();
  if (!/^\d{6}$/.test(cleaned)) {
    throw new Error('Invalid 6-digit PIN code.');
  }
  const pin2 = cleaned.slice(0, 2);
  const centroids = await loadCentroids(fetcher);
  const primaryShard = await loadPinShard(pin2, fetcher);

  if (primaryShard.length > 0) {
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
      usedFallback: false,
    };
  }

  // Graceful fallback: map unseeded 6-digit PIN prefix to nearest available demo shard.
  const [approxLat, approxLng] = estimateCoordsForPin(cleaned);
  const nearestShards = Object.entries(centroids)
    .map(([key, c]) => ({ key, dist: haversineKm(approxLat, approxLng, c.lat, c.lng) }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 2);

  const fallbackRecords = (
    await Promise.all(nearestShards.map((item) => loadPinShard(item.key, fetcher)))
  ).flat();

  return {
    kendras: rankKendras(fallbackRecords, approxLat, approxLng, limit),
    shardFound: false,
    usedFallback: true,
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
