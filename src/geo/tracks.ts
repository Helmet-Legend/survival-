/**
 * Trajets enregistrés au GPS : la trace d'une marche, gardée dans le coffre
 * chiffré, affichée sur la carte et utilisée pour revenir au point de départ
 * (en ligne droite, ou en suivant la trace à l'envers).
 *
 * Partage : un trajet s'exporte en fichier GPX (format standard, lisible par
 * d'autres applications de randonnée) et s'importe de la même façon.
 */
import type { SqlDatabase, SqlRow } from '../db/types';
import { InventoryError, randomUuid } from '../inventory/inventoryRepository';
import { distanceAndBearing, type LatLon } from './geoConverter';

export interface TrackPoint extends LatLon {
  /** Heure de la mesure (ms depuis 1970), si connue. */
  t?: number;
}

export interface TrackSummary {
  id: string;
  name: string;
  pointCount: number;
  distanceM: number;
  startedAt: string | null;
  updatedAt: string;
}

export interface Track extends TrackSummary {
  points: TrackPoint[];
}

/** Écart minimal entre deux points gardés (évite le « bruit » du GPS). */
export const TRACK_MIN_STEP_M = 10;
/** Mesure trop imprécise : ignorée. */
export const TRACK_MAX_ACCURACY_M = 50;
/** Garde-fou : environ 50 km de marche à un point tous les 10 m. */
export const TRACK_MAX_POINTS = 5000;
export const TRACK_NAME_MAX = 120;

/** Longueur d'une trace, en mètres. */
export function trackDistance(points: readonly LatLon[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += distanceAndBearing(points[i - 1], points[i]).distance;
  }
  return total;
}

/**
 * Ajoute une mesure à la trace si elle est assez précise et assez loin du
 * dernier point gardé. Renvoie la nouvelle trace (ou la même).
 */
export function appendFix(
  points: readonly TrackPoint[],
  fix: TrackPoint,
  accuracy: number | null,
): TrackPoint[] {
  if (accuracy !== null && accuracy > TRACK_MAX_ACCURACY_M) {
    return points as TrackPoint[];
  }
  const last = points[points.length - 1];
  if (
    last !== undefined &&
    distanceAndBearing(last, fix).distance < TRACK_MIN_STEP_M
  ) {
    return points as TrackPoint[];
  }
  if (points.length >= TRACK_MAX_POINTS) {
    return points as TrackPoint[];
  }
  return [...points, fix];
}

/** Indice du point de la trace le plus proche d'une position. */
export function nearestIndex(points: readonly LatLon[], at: LatLon): number {
  let best = 0;
  let bestDistance = Infinity;
  points.forEach((p, i) => {
    const d = distanceAndBearing(at, p).distance;
    if (d < bestDistance) {
      best = i;
      bestDistance = d;
    }
  });
  return best;
}

export interface ReturnGuide {
  /** Point vers lequel marcher maintenant. */
  target: LatLon;
  /** Distance restante jusqu'au départ, en mètres. */
  remaining: number;
}

/** Point visé quand on suit la trace à l'envers : un peu en arrière. */
const LOOKBACK_M = 30;

/**
 * Retour au départ : en ligne droite (`line`), ou en suivant la trace à
 * l'envers (`trace`) depuis le point de la trace le plus proche.
 */
export function returnGuide(
  points: readonly LatLon[],
  here: LatLon,
  mode: 'line' | 'trace',
): ReturnGuide | null {
  if (points.length === 0) {
    return null;
  }
  const start = points[0];
  if (mode === 'line' || points.length === 1) {
    return {
      target: start,
      remaining: distanceAndBearing(here, start).distance,
    };
  }
  const i = nearestIndex(points, here);
  const toTrace = distanceAndBearing(here, points[i]).distance;
  const back = trackDistance(points.slice(0, i + 1));
  // Le point visé : en reculant le long de la trace d'au moins LOOKBACK_M.
  let j = i;
  let walked = 0;
  while (j > 0 && walked < LOOKBACK_M) {
    walked += distanceAndBearing(points[j], points[j - 1]).distance;
    j--;
  }
  return { target: points[j], remaining: toTrace + back };
}

// --- Fichier GPX --------------------------------------------------------------

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function trackToGpx(track: Pick<Track, 'name' | 'points'>): string {
  const points = track.points
    .map(p => {
      const time =
        p.t !== undefined ? `<time>${new Date(p.t).toISOString()}</time>` : '';
      return `      <trkpt lat="${p.latitude.toFixed(
        6,
      )}" lon="${p.longitude.toFixed(6)}">${time}</trkpt>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Fenrir" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${escapeXml(track.name)}</name>
    <trkseg>
${points}
    </trkseg>
  </trk>
</gpx>
`;
}

/** Lit un fichier GPX (trace ou itinéraire) ; erreur s'il n'a aucun point. */
export function gpxToTrack(text: string): {
  name: string;
  points: TrackPoint[];
} {
  const name =
    /<name>\s*([^<]{1,200}?)\s*<\/name>/
      .exec(text)?.[1]
      ?.replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&') ?? 'Trajet importé';
  const points: TrackPoint[] = [];
  const re =
    /<(?:trkpt|rtept)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:trkpt|rtept)>)/g;
  for (const m of text.matchAll(re)) {
    const lat = Number(/\blat\s*=\s*["']([^"']+)["']/.exec(m[1])?.[1]);
    const lon = Number(/\blon\s*=\s*["']([^"']+)["']/.exec(m[1])?.[1]);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    ) {
      continue;
    }
    const time = m[2] ? /<time>([^<]+)<\/time>/.exec(m[2])?.[1] : undefined;
    const t = time ? Date.parse(time) : NaN;
    points.push({
      latitude: lat,
      longitude: lon,
      ...(Number.isFinite(t) ? { t } : {}),
    });
    if (points.length >= TRACK_MAX_POINTS) {
      break;
    }
  }
  if (points.length === 0) {
    throw new InventoryError(
      'VALIDATION',
      'Aucun point de trajet dans ce fichier',
    );
  }
  return { name: name.slice(0, TRACK_NAME_MAX), points };
}

// --- Coffre ---------------------------------------------------------------------

function toSummary(row: SqlRow): TrackSummary {
  return {
    id: String(row.id),
    name: String(row.name),
    pointCount: Number(row.point_count),
    distanceM: Number(row.distance_m),
    startedAt: row.started_at === null ? null : String(row.started_at),
    updatedAt: String(row.updated_at),
  };
}

function cleanName(name: string): string {
  const t = name.trim();
  if (t === '') {
    throw new InventoryError('VALIDATION', 'Donnez un nom au trajet', {
      field: 'name',
    });
  }
  return t.slice(0, TRACK_NAME_MAX);
}

export class TrackRepository {
  private readonly newId: () => string;

  constructor(
    private readonly db: SqlDatabase,
    options: { newId?: () => string } = {},
  ) {
    this.newId = options.newId ?? randomUuid;
  }

  /** Trajets, le plus récent d'abord (sans les points). */
  async list(): Promise<TrackSummary[]> {
    const { rows } = await this.db.execute(
      `SELECT id, name, point_count, distance_m, started_at, updated_at
         FROM tracks ORDER BY updated_at DESC, name`,
    );
    return rows.map(toSummary);
  }

  async get(id: string): Promise<Track | null> {
    const { rows } = await this.db.execute(
      'SELECT * FROM tracks WHERE id = ?',
      [id],
    );
    if (rows.length === 0) {
      return null;
    }
    let points: TrackPoint[] = [];
    try {
      points = JSON.parse(String(rows[0].points)) as TrackPoint[];
    } catch {
      points = [];
    }
    return { ...toSummary(rows[0]), points };
  }

  /** Crée un trajet ou remplace ses points (enregistrement en cours). */
  async save(input: {
    id?: string;
    name: string;
    points: readonly TrackPoint[];
  }): Promise<string> {
    const id = input.id ?? this.newId();
    const points = input.points.slice(0, TRACK_MAX_POINTS);
    const first = points[0]?.t;
    await this.db.execute(
      `INSERT INTO tracks (id, name, points, point_count, distance_m, started_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE
          SET points = excluded.points, point_count = excluded.point_count,
              distance_m = excluded.distance_m`,
      [
        id,
        cleanName(input.name),
        JSON.stringify(points),
        points.length,
        Math.round(trackDistance(points)),
        first !== undefined ? new Date(first).toISOString() : null,
      ],
    );
    return id;
  }

  async rename(id: string, name: string): Promise<void> {
    await this.db.execute('UPDATE tracks SET name = ? WHERE id = ?', [
      cleanName(name),
      id,
    ]);
  }

  async remove(id: string): Promise<void> {
    await this.db.execute('DELETE FROM tracks WHERE id = ?', [id]);
  }
}
