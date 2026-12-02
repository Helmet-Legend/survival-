/**
 * Brouillon d'une fiche de stock interrompue : quand on quitte l'application
 * en pleine saisie, les valeurs sont gardées dans le coffre (réglage local,
 * jamais partagé avec le foyer). Si le coffre se verrouille entre-temps,
 * l'accueil propose de reprendre la fiche telle qu'elle était.
 *
 * Les photos prises pendant la saisie ne sont pas gardées (trop lourdes).
 */
import { FilePen } from 'lucide-react-native';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { SqlDatabase } from '../db/types';
import { Button, Panel } from './components/controls';
import { CATEGORY_TITLES } from './format';
import { useNavigation, type StockFormTarget } from './navigation';
import { useSession } from './session';
import { colors, space, text } from './theme';
import { useLoader } from './useLoader';

const KEY = 'form_draft';

export interface FormDraft {
  target: StockFormTarget;
  values: Record<string, string>;
  savedAt: string;
}

export async function saveFormDraft(
  db: SqlDatabase,
  draft: Omit<FormDraft, 'savedAt'>,
): Promise<void> {
  // La reprise elle-même n'est pas gardée : seule la cible de la fiche.
  const target: StockFormTarget = { ...draft.target };
  delete target.draftValues;
  const value: FormDraft = {
    target,
    values: draft.values,
    savedAt: new Date().toISOString(),
  };
  await db.execute(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    [KEY, JSON.stringify(value)],
  );
}

export async function loadFormDraft(
  db: SqlDatabase,
): Promise<FormDraft | null> {
  const { rows } = await db.execute(
    'SELECT value FROM settings WHERE key = ?',
    [KEY],
  );
  const raw = rows[0]?.value;
  if (typeof raw !== 'string') {
    return null;
  }
  try {
    const draft = JSON.parse(raw) as FormDraft;
    return draft && draft.target && draft.values ? draft : null;
  } catch {
    return null;
  }
}

export async function clearFormDraft(db: SqlDatabase): Promise<void> {
  await db.execute('DELETE FROM settings WHERE key = ?', [KEY]);
}

/** Accueil : fiche interrompue par le verrouillage, à reprendre. */
export function DraftBanner() {
  const { db } = useSession();
  const navigation = useNavigation();
  const { data, reload } = useLoader(() => loadFormDraft(db));
  if (!data) {
    return null;
  }
  const name = data.values.name?.trim();
  const what = name
    ? `« ${name} »`
    : `une fiche ${CATEGORY_TITLES[data.target.category] ?? ''}`.trim();
  return (
    <Panel style={styles.panel}>
      <View style={styles.row}>
        <FilePen color={colors.primary} size={20} />
        <Text style={[text.body, styles.grow]}>
          Saisie interrompue : {what}. Vos valeurs ont été gardées.
        </Text>
      </View>
      <View style={styles.row}>
        <Button
          compact
          variant="primary"
          label="Reprendre la saisie"
          onPress={() =>
            navigation.openStockForm({
              ...data.target,
              draftValues: data.values,
            })
          }
        />
        <Button
          compact
          variant="ghost"
          label="Abandonner"
          onPress={() => {
            void clearFormDraft(db).then(reload);
          }}
        />
      </View>
    </Panel>
  );
}

const styles = StyleSheet.create({
  panel: { gap: space.s },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    flexWrap: 'wrap',
  },
  grow: { flex: 1, minWidth: 0 },
});
