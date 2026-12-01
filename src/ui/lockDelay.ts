/**
 * Délai de verrouillage hors de l'application (40 s, 2 min ou 5 min),
 * réglé sur ce téléphone (réglage local, jamais partagé avec le foyer).
 */
import type { SqlDatabase } from '../db/types';
import {
  BACKGROUND_GRACE_MS,
  LOCK_DELAYS,
  setBackgroundGrace,
} from './callGrace';

const KEY = 'lock_delay_ms';

export async function loadLockDelay(db: SqlDatabase): Promise<number> {
  const { rows } = await db.execute(
    'SELECT value FROM settings WHERE key = ?',
    [KEY],
  );
  const value = Number(rows[0]?.value);
  return (LOCK_DELAYS as readonly number[]).includes(value)
    ? value
    : BACKGROUND_GRACE_MS;
}

export async function saveLockDelay(
  db: SqlDatabase,
  ms: number,
): Promise<void> {
  await db.execute(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    [KEY, String(ms)],
  );
  setBackgroundGrace(ms);
}
