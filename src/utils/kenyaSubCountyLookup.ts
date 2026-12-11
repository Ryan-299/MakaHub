// Which county, sub-county and ward is this point in?
//
// Uses official IEBC boundaries (2012 delimitation), simplified:
//   /geo/ke-subcounties.json      all 290 sub-counties (constituencies)
//   /geo/wards/<county>.json      wards, one small file per county
// Files live in public/geo and are only downloaded when a lister uses
// "Use my location", drops a pin or picks an estate, so seekers never load
// them. Only the ward file for the county the point is in is downloaded.
//
// Ward lines are the least exact, so when a ward is found its sub-county
// (from the IEBC ward list) is used, keeping the two consistent. The form
// always asks the lister to check the details.

export interface PlaceHit {
    county: string;
    subCounty: string;
    ward?: string;
}

interface SubCountyFile {
    v: number;
    s: Array<{
        n: string; // sub-county (constituency) name
        c: string; // county name
        k: string; // ward file name for this county
        b: [number, number, number, number]; // minLng, minLat, maxLng, maxLat
        p: number[][][]; // polygons -> rings -> flat [lng, lat, lng, lat, ...]
    }>;
}

interface WardFile {
    v: number;
    s: Array<{
        n: string; // ward name
        sc: string; // sub-county the ward belongs to (IEBC list)
        b: [number, number, number, number];
        p: number[][][];
    }>;
}

const SUBCOUNTY_URL = '/geo/ke-subcounties.json';
const wardUrl = (countyFile: string) => `/geo/wards/${countyFile}.json`;

const cache = new Map<string, Promise<unknown | null>>();

const loadJson = <T extends { s: unknown[] }>(url: string): Promise<T | null> => {
    let pending = cache.get(url) as Promise<T | null> | undefined;

    if (!pending) {
        pending = fetch(url)
            .then((response) => (response.ok ? response.json() : null))
            .then((data: T | null) => (data && Array.isArray(data.s) ? data : null))
            .catch(() => null)
            .then((data) => {
                // Let a later tap try again if this download failed.
                if (!data) cache.delete(url);
                return data;
            });

        cache.set(url, pending);
    }

    return pending;
};

// Ray casting on one ring of flat [lng, lat, ...] pairs.
const insideRing = (ring: number[], lng: number, lat: number): boolean => {
    let inside = false;

    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const xi = ring[i];
        const yi = ring[i + 1];
        const xj = ring[j];
        const yj = ring[j + 1];

        if (
            yi > lat !== yj > lat &&
            lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi
        ) {
            inside = !inside;
        }
    }

    return inside;
};

// First ring is the outline, the rest are holes.
const insidePolygon = (rings: number[][], lng: number, lat: number): boolean => {
    if (rings.length === 0 || !insideRing(rings[0], lng, lat)) return false;

    for (let k = 1; k < rings.length; k += 1) {
        if (insideRing(rings[k], lng, lat)) return false;
    }

    return true;
};

const findArea = <A extends { b: [number, number, number, number]; p: number[][][] }>(
    areas: A[],
    lat: number,
    lng: number
): A | null => {
    for (const area of areas) {
        const [minLng, minLat, maxLng, maxLat] = area.b;
        if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) continue;

        if (area.p.some((polygon) => insidePolygon(polygon, lng, lat))) {
            return area;
        }
    }

    return null;
};

export async function findPlaceAt(
    lat: number,
    lng: number
): Promise<PlaceHit | null> {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    const subCounties = await loadJson<SubCountyFile>(SUBCOUNTY_URL);
    if (!subCounties) return null;

    const area = findArea(subCounties.s, lat, lng);
    if (!area) return null;

    const result: PlaceHit = { county: area.c, subCounty: area.n };

    const wards = area.k ? await loadJson<WardFile>(wardUrl(area.k)) : null;
    const ward = wards ? findArea(wards.s, lat, lng) : null;

    if (ward) {
        result.subCounty = ward.sc;
        result.ward = ward.n;
    }

    return result;
}