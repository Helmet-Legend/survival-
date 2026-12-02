import { prepareDatabase } from '../../src/db/connection';
import { AREA_MAX_TILES, AREA_RADII, planArea } from '../../src/geo/tiles';
import {
  appendFix,
  gpxToTrack,
  returnGuide,
  trackDistance,
  trackToGpx,
  TrackRepository,
  TRACK_MIN_STEP_M,
  type TrackPoint,
} from '../../src/geo/tracks';
import {
  recorderState,
  resetRecorder,
  startRecording,
  stopRecording,
} from '../../src/ui/trackRecorder';
import { NodeSqliteDb } from '../db/sqlite';

/** Point à `north` mètres au nord et `east` mètres à l'est d'un départ. */
function at(north: number, east = 0): TrackPoint {
  const lat0 = 45;
  const lon0 = 5;
  return {
    latitude: lat0 + north / 111_195,
    longitude: lon0 + east / (111_195 * Math.cos((lat0 * Math.PI) / 180)),
  };
}

describe('trajets', () => {
  it('mesure une trace et ignore les petits écarts et les mesures imprécises', () => {
    let points: TrackPoint[] = [];
    points = appendFix(points, at(0), 5);
    points = appendFix(points, at(TRACK_MIN_STEP_M - 4), 5);
    expect(points).toHaveLength(1);
    points = appendFix(points, at(100), 80);
    expect(points).toHaveLength(1);
    points = appendFix(points, at(100), 8);
    points = appendFix(points, at(100, 100), null);
    expect(points).toHaveLength(3);
    expect(trackDistance(points)).toBeCloseTo(200, -1);
  });

  it('guide vers le départ en ligne droite ou par la trace', () => {
    // Un L : 300 m au nord, puis 400 m à l'est.
    const points = [
      at(0),
      at(100),
      at(200),
      at(300),
      at(300, 100),
      at(300, 200),
      at(300, 300),
      at(300, 400),
    ];
    const here = at(300, 400);
    const line = returnGuide(points, here, 'line')!;
    expect(line.remaining).toBeCloseTo(500, -1);
    expect(line.target).toEqual(points[0]);
    const trace = returnGuide(points, here, 'trace')!;
    expect(trace.remaining).toBeCloseTo(700, -1);
    // Le point visé est en arrière sur la trace, pas le départ.
    expect(trace.target).toEqual(points[6]);
    expect(returnGuide([], here, 'line')).toBeNull();
  });

  it('exporte et réimporte un trajet en GPX', () => {
    const gpx = trackToGpx({
      name: 'Maison → regroupement & puits',
      points: [{ ...at(0), t: Date.UTC(2026, 11, 2, 8) }, at(250)],
    });
    expect(gpx).toContain('<name>Maison → regroupement &amp; puits</name>');
    const back = gpxToTrack(gpx);
    expect(back.name).toBe('Maison → regroupement & puits');
    expect(back.points).toHaveLength(2);
    expect(back.points[0].t).toBe(Date.UTC(2026, 11, 2, 8));
    expect(back.points[1].latitude).toBeCloseTo(at(250).latitude, 5);
    // Itinéraire (rtept) d'une autre application, sans nom.
    expect(
      gpxToTrack('<gpx><rte><rtept lat="45.1" lon="5.2"/></rte></gpx>'),
    ).toEqual({
      name: 'Trajet importé',
      points: [{ latitude: 45.1, longitude: 5.2 }],
    });
    expect(() => gpxToTrack('<gpx></gpx>')).toThrow('Aucun point');
  });

  it('range les trajets dans le coffre', async () => {
    const db = new NodeSqliteDb();
    await prepareDatabase(db);
    const repo = new TrackRepository(db);
    const id = await repo.save({
      name: 'Tour du lac',
      points: [{ ...at(0), t: 1_800_000_000_000 }, at(500)],
    });
    expect(await repo.list()).toMatchObject([
      { id, name: 'Tour du lac', pointCount: 2, distanceM: 500 },
    ]);
    await repo.save({
      id,
      name: 'Tour du lac',
      points: [at(0), at(500), at(500, 500)],
    });
    expect((await repo.get(id))?.points).toHaveLength(3);
    await repo.rename(id, '  Lac ');
    expect((await repo.get(id))?.name).toBe('Lac');
    await expect(repo.rename(id, ' ')).rejects.toThrow('Donnez un nom');
    await repo.remove(id);
    expect(await repo.list()).toEqual([]);
  });

  it('enregistre au fil des mesures et garde les points dans le coffre', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      const db = new NodeSqliteDb();
      await prepareDatabase(db);
      const repo = new TrackRepository(db);
      const fixes = [at(0), at(3), at(60), at(120)];
      let i = 0;
      const location = {
        available: true,
        getPosition: async () => ({
          ...fixes[Math.min(i++, fixes.length - 1)],
          accuracy: 5,
          stale: false,
        }),
      };
      startRecording(location, repo, { intervalMs: 1000 });
      for (let k = 0; k < 4; k++) {
        await jest.advanceTimersByTimeAsync(1000);
      }
      const state = recorderState();
      expect(state.recording).toBe(true);
      expect(state.points).toHaveLength(3);
      const id = stopRecording();
      expect(id).not.toBeNull();
      expect((await repo.get(id!))?.pointCount).toBe(3);
      resetRecorder();
      expect(recorderState().points).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('propose des zones de 50 et 100 km qui restent téléchargeables', () => {
    for (const km of [50, 100]) {
      const radius = AREA_RADII.find(r => r.km === km)!;
      const plan = planArea(
        { latitude: 45, longitude: 5 },
        radius.km,
        radius.maxZoom,
      );
      expect(plan.tiles).toBeLessThan(AREA_MAX_TILES);
    }
  });
});
