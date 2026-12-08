/**
 * Compteur d'un filtre à eau, sur sa fiche du stock : litres déjà filtrés
 * sur sa capacité, pour savoir quand le changer. « J'ai filtré » ajoute de
 * l'eau trouvée dehors ; l'eau à traiter du stock s'y ajoute toute seule
 * quand on la retire « filtrée avec » ce filtre. « Filtre remplacé » remet
 * le compteur à zéro (annulable).
 */
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { InventoryItem } from '../../inventory';
import { localToday } from '../../lib/dates';
import { filterUsage, type FilterUsage } from '../../resilience/reserves';
import { Button, Gauge } from '../components/controls';
import { formatDate, formatNumber } from '../format';
import { useSession } from '../session';
import { colors, radius, space, text } from '../theme';

export const FILTER_STEPS = [1, 5, 10, 50] as const;

/** Couleur, titre et conseil selon l'usure du filtre. */
export function filterState(usage: FilterUsage): {
  color: string;
  title: string;
  advice: string;
} {
  const left = `${formatNumber(usage.left, 0)} L`;
  if (usage.state === 'spent') {
    return {
      color: colors.danger,
      title: 'Capacité atteinte : à remplacer',
      advice:
        'L’eau filtrée n’est plus garantie. Ce filtre ne compte plus dans vos réserves d’eau.',
    };
  }
  if (usage.state === 'soon') {
    return {
      color: colors.warning,
      title: `À changer bientôt · reste ${left}`,
      advice: 'Prévoyez une cartouche ou un filtre de rechange.',
    };
  }
  return {
    color: colors.cyan,
    title: `Reste ${left}`,
    advice: 'Rien à faire.',
  };
}

/** Ajoute des litres au compteur d'un filtre (ou le remet à zéro). */
export async function setFiltered(
  repo: ReturnType<typeof useSession>['repo'],
  item: InventoryItem,
  liters: number,
  since?: string,
): Promise<void> {
  const attributes = { ...item.attributes };
  if (liters > 0) {
    attributes.filteredLiters = Math.round(liters * 10) / 10;
  } else {
    delete attributes.filteredLiters;
  }
  if (since !== undefined) {
    attributes.filterSince = since;
  } else if (attributes.filterSince === undefined && liters > 0) {
    attributes.filterSince = localToday();
  }
  await repo.updateItem(item.id, { attributes });
}

export function WaterFilterPanel(props: {
  item: InventoryItem;
  count: number;
  onChanged: (message: string) => Promise<void>;
}) {
  const { repo } = useSession();
  const { item } = props;
  const usage = filterUsage(item, props.count);
  // Remise à zéro annulable : valeurs d'avant.
  const [undo, setUndo] = useState<{ liters: number; since?: string } | null>(
    null,
  );
  if (usage === null) {
    return null;
  }
  const state = filterState(usage);

  const add = async (liters: number) => {
    setUndo(null);
    await setFiltered(repo, item, usage.filtered + liters);
    await props.onChanged(
      `+ ${formatNumber(liters, 0)} L filtrés avec « ${item.name} ».`,
    );
  };
  const reset = async () => {
    setUndo({ liters: usage.filtered, since: item.attributes.filterSince });
    await setFiltered(repo, item, 0, localToday());
    await props.onChanged(`Compteur de « ${item.name} » remis à zéro.`);
  };
  const cancelReset = async () => {
    if (undo === null) {
      return;
    }
    setUndo(null);
    const attributes = { ...item.attributes };
    if (undo.liters > 0) {
      attributes.filteredLiters = undo.liters;
    }
    if (undo.since !== undefined) {
      attributes.filterSince = undo.since;
    } else {
      delete attributes.filterSince;
    }
    await repo.updateItem(item.id, { attributes });
    await props.onChanged('Remise à zéro annulée.');
  };

  return (
    <View style={[styles.panel, { borderColor: state.color }]}>
      <Text style={styles.label}>Eau filtrée</Text>
      <Text
        style={styles.big}
        accessibilityLabel={`${formatNumber(
          usage.filtered,
          0,
        )} litres filtrés sur ${formatNumber(usage.capacity, 0)}`}
      >
        {formatNumber(usage.filtered, 0)} L{' '}
        <Text style={text.muted}>sur {formatNumber(usage.capacity, 0)} L</Text>
      </Text>
      <Gauge value={Math.min(1, usage.ratio)} color={state.color} height={12} />
      <Text style={[styles.title, { color: state.color }]}>{state.title}</Text>
      <Text style={text.muted}>{state.advice}</Text>
      {item.attributes.filterSince ? (
        <Text style={text.subtle}>
          En service depuis le {formatDate(item.attributes.filterSince)}
        </Text>
      ) : null}
      <Text style={styles.label}>J’ai filtré</Text>
      <View style={styles.row}>
        {FILTER_STEPS.map(n => (
          <View key={n} style={styles.cell}>
            <Button
              compact
              variant="secondary"
              label={`+ ${n} L`}
              accessibilityLabel={`J’ai filtré ${n} litre${n > 1 ? 's' : ''}`}
              onPress={() => {
                void add(n);
              }}
            />
          </View>
        ))}
      </View>
      {undo === null ? (
        usage.filtered > 0 ? (
          <Button
            compact
            variant="ghost"
            label="Filtre remplacé : remettre à zéro"
            onPress={() => {
              void reset();
            }}
          />
        ) : null
      ) : (
        <Button
          compact
          variant="ghost"
          label="Annuler la remise à zéro"
          onPress={() => {
            void cancelReset();
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: space.s,
    padding: space.m,
    borderRadius: radius.card,
    borderWidth: 1,
    backgroundColor: colors.surface,
  },
  label: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  big: { color: colors.text, fontSize: 26, fontWeight: '700' },
  title: { fontSize: 15, fontWeight: '700' },
  row: { flexDirection: 'row', gap: space.s },
  cell: { flex: 1 },
});
