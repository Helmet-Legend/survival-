/**
 * Détail de l'eau sur l'accueil (case « eau ») : trois lignes en clair.
 * L'eau potable, seule comptée dans l'autonomie ; l'eau à filtrer (pluie,
 * cuve) ; et ce que les filtres peuvent encore filtrer avec de l'eau
 * trouvée sur place. Chaque barre se mesure sur l'objectif d'autonomie.
 */
import { ChevronRight } from 'lucide-react-native';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { WaterTreatmentReport } from '../../resilience/reserves';
import { Gauge } from '../components/controls';
import { formatNumber } from '../format';
import { colors, radius, space, text } from '../theme';

export interface WaterLine {
  id: 'potable' | 'raw' | 'filter';
  icon: string;
  title: string;
  value: string;
  /** Part de l'objectif, de 0 à 1. */
  fill: number;
  color: string;
  text: string;
}

const days = (liters: number, need: number) =>
  need > 0 ? Math.floor(liters / need + 1e-9) : 0;
const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`;
const liters = (n: number) => `${formatNumber(n, 0)} L`;

/** Lignes du détail de l'eau, et total avec l'eau à filtrer (ou null). */
export function waterLines(input: {
  potable: number;
  potableDays: number;
  members: number;
  dailyNeed: number;
  targetDays: number;
  treatment: WaterTreatmentReport;
}): { lines: WaterLine[]; total: string | null } {
  const { treatment: t, dailyNeed } = input;
  const goal = Math.max(1, dailyNeed * input.targetDays);
  const fill = (v: number) => Math.max(0, Math.min(1, v / goal));
  const lines: WaterLine[] = [
    {
      id: 'potable',
      icon: '💧',
      title: 'Eau potable',
      value: plural(input.potableDays, 'jour'),
      fill: fill(input.potable),
      color: colors.water,
      text: `${liters(input.potable)}, prête à boire pour ${plural(
        input.members,
        'personne',
      )}.`,
    },
  ];
  if (t.rawLiters > 0) {
    lines.push(
      t.treatableLiters > 0
        ? {
            id: 'raw',
            icon: '🪣',
            title: 'Eau à filtrer',
            value: `+ ${plural(days(t.treatableLiters, dailyNeed), 'jour')}`,
            fill: fill(t.treatableLiters),
            color: colors.cyan,
            text:
              t.treatableLiters < t.rawLiters
                ? `${liters(t.rawLiters)} de pluie ou de cuve, dont ${liters(
                    t.treatableLiters,
                  )} que vos filtres ou pastilles peuvent rendre potables.`
                : `${liters(
                    t.rawLiters,
                  )} de pluie ou de cuve. Vos filtres ou pastilles peuvent la rendre potable.`,
          }
        : {
            id: 'raw',
            icon: '🪣',
            title: 'Eau à filtrer',
            value: liters(t.rawLiters),
            fill: fill(t.rawLiters),
            color: colors.warning,
            text: 'Pas buvable telle quelle, et aucun filtre ni pastilles en stock.',
          },
    );
  }
  const left = Math.max(0, t.capacityLiters - t.treatableLiters);
  if (left > 0) {
    lines.push({
      id: 'filter',
      icon: '🚰',
      title: 'Filtre',
      value: liters(left),
      fill: fill(left),
      color: colors.success,
      text: `Ce qu’il peut encore filtrer si vous trouvez de l’eau (pluie, rivière) : ${plural(
        days(left, dailyNeed),
        'jour',
      )} de plus.`,
    });
  }
  const total =
    t.treatableLiters > 0
      ? plural(days(input.potable + t.treatableLiters, dailyNeed), 'jour')
      : null;
  return { lines, total };
}

export function WaterCard(props: {
  lines: WaterLine[];
  total: string | null;
  unknown: string[];
  onOpenStock: () => void;
}) {
  return (
    <View style={styles.card}>
      {props.lines.map(line => (
        <View
          key={line.id}
          style={styles.line}
          accessible
          accessibilityLabel={`${line.title} : ${line.value}. ${line.text}`}
        >
          <View style={styles.head}>
            <Text style={styles.icon}>{line.icon}</Text>
            <Text style={styles.title}>{line.title}</Text>
            <Text style={[styles.value, { color: line.color }]}>
              {line.value}
            </Text>
          </View>
          <View style={styles.indent}>
            <Gauge value={line.fill} color={line.color} height={10} />
            <Text style={text.muted}>{line.text}</Text>
          </View>
        </View>
      ))}
      {props.total !== null ? (
        <View style={styles.total}>
          <Text style={[text.body, styles.grow]}>Avec l’eau à filtrer</Text>
          <Text style={styles.totalValue}>{props.total}</Text>
        </View>
      ) : null}
      {props.unknown.length > 0 ? (
        <Text style={text.subtle}>
          Capacité en litres inconnue, non comptée : {props.unknown.join(', ')}.
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        onPress={props.onOpenStock}
        style={({ pressed }) => [styles.link, pressed && styles.pressed]}
      >
        <Text style={styles.linkText}>Voir l’eau dans Stocks</Text>
        <ChevronRight color={colors.cyan} size={18} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: space.m,
    paddingTop: space.m,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  line: { gap: space.xs },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  icon: { width: 26, fontSize: 18, textAlign: 'center' },
  title: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '700' },
  value: { fontSize: 20, fontWeight: '800' },
  indent: { marginLeft: 34, gap: space.xs },
  total: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    padding: space.m,
    borderRadius: radius.card,
    backgroundColor: colors.surfaceRaised,
  },
  grow: { flex: 1 },
  totalValue: { color: colors.cyan, fontSize: 22, fontWeight: '800' },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space.xs,
    minHeight: 44,
  },
  linkText: { color: colors.cyan, fontSize: 15, fontWeight: '700' },
  pressed: { opacity: 0.8 },
});
