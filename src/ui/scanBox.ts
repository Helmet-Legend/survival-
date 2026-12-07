/**
 * Boîte de rangement choisie au scanner : gardée d'une séance de scan à
 * l'autre sur ce téléphone (réglage local, jamais partagé avec le foyer).
 */
import type { SqlDatabase } from '../db/types';

const KEY = 'scan_box';

export async function loadScanBox(db: SqlDatabase): Promise<string | null> {
  const { rows } = await db.execute(
    'SELECT value FROM settings WHERE key = ?',
    [KEY],
  );
  const value = rows[0]?.value;
  return typeof value === 'string' && value !== '' ? value : null;
}

export async function saveScanBox(
  db: SqlDatabase,
  boxId: string | null,
): Promise<void> {
  await db.execute(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    [KEY, boxId ?? ''],
  );
}
