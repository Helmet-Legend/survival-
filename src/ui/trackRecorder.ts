/**
 * Enregistrement d'un trajet : une mesure GPS toutes les quelques secondes
 * tant que Fenrir est ouvert, les points gardés au fur et à mesure dans le
 * coffre (rien n'est perdu si le coffre se verrouille). Un seul
 * enregistrement à la fois ; il continue en changeant d'onglet.
 *
 * Limite : le téléphone met l'application en pause hors de l'écran ; la
 * trace reprend au retour dans Fenrir (un segment droit couvre le trou).
 */
import { getLocale } from '../i18n';
import { useEffect, useState } from 'react';

import type { LocationSource, Position } from '../device/location';
import {
  appendFix,
  type TrackPoint,
  type TrackRepository,
} from '../geo/tracks';

/** Intervalle des mesures pendant l'enregistrement. */
export const RECORD_INTERVAL_MS = 5_000;

export interface RecorderState {
  recording: boolean;
  /** Trajet en cours (ou dernier enregistré). */
  id: string | null;
  name: string;
  points: TrackPoint[];
  /** Dernière mesure reçue, même non gardée. */
  last: Position | null;
  error: string | null;
}

const IDLE: RecorderState = {
  recording: false,
  id: null,
  name: '',
  points: [],
  last: null,
  error: null,
};

let state: RecorderState = IDLE;
let timer: ReturnType<typeof setInterval> | null = null;
let busy = false;
const listeners = new Set<(s: RecorderState) => void>();

function set(next: Partial<RecorderState>): void {
  state = { ...state, ...next };
  listeners.forEach(l => l(state));
}

export function recorderState(): RecorderState {
  return state;
}

/** Nom proposé : « Trajet du 2 déc. à 14:05 ». */
export function defaultTrackName(now = new Date()): string {
  const day = now.toLocaleDateString(getLocale(), {
    day: 'numeric',
    month: 'short',
  });
  const time = now.toLocaleTimeString(getLocale(), {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `Trajet du ${day} à ${time}`;
}

export function startRecording(
  location: LocationSource,
  tracks: TrackRepository,
  options: { intervalMs?: number; now?: () => number } = {},
): void {
  if (state.recording) {
    return;
  }
  const now = options.now ?? Date.now;
  set({
    ...IDLE,
    recording: true,
    name: defaultTrackName(new Date(now())),
  });
  const measure = async () => {
    if (busy || !state.recording) {
      return;
    }
    busy = true;
    try {
      const fix = await location.getPosition();
      if (!state.recording) {
        return;
      }
      const points = appendFix(
        state.points,
        { latitude: fix.latitude, longitude: fix.longitude, t: now() },
        fix.stale ? Infinity : fix.accuracy,
      );
      if (points !== state.points) {
        const id = await tracks.save({
          id: state.id ?? undefined,
          name: state.name,
          points,
        });
        set({ points, id, last: fix, error: null });
      } else {
        set({ last: fix, error: null });
      }
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      busy = false;
    }
  };
  void measure();
  timer = setInterval(() => {
    void measure();
  }, options.intervalMs ?? RECORD_INTERVAL_MS);
}

/** Arrête l'enregistrement ; le trajet reste dans le coffre. */
export function stopRecording(): string | null {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
  const id = state.id;
  set({ recording: false });
  return id;
}

/** Coffre verrouillé : arrêt, et plus rien en mémoire. */
export function resetRecorder(): void {
  stopRecording();
  busy = false;
  set(IDLE);
}

export function useTrackRecorder(): RecorderState {
  const [s, setS] = useState(state);
  useEffect(() => {
    listeners.add(setS);
    setS(state);
    return () => {
      listeners.delete(setS);
    };
  }, []);
  return s;
}
