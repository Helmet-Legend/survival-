/**
 * Didacticiel (Réglages › Didacticiel) : les fonctions de l'application en
 * tuiles, rangées par famille ; une tuile ouvre la présentation complète
 * (à quoi ça sert, où, étapes, bon à savoir) et un bouton mène à l'écran.
 * Contenu : src/content/tutorial.ts.
 */
import {
  BellRing,
  Boxes,
  Calculator,
  Droplets,
  Gauge,
  House,
  Leaf,
  Lock,
  MapPin,
  PawPrint,
  Pill,
  Plus,
  Package,
  ScanBarcode,
  Settings,
  ShoppingCart,
  Siren,
  Smartphone,
  BookOpen,
  HardDrive,
  Users,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  TUTORIAL,
  TUTORIAL_INTRO,
  TUTORIAL_TOPICS,
  groupOf,
  type TutorialGroupId,
  type TutorialTopic,
} from '../../content/tutorial';
import { Button, ScreenTitle } from '../components/controls';
import { useNavigation } from '../navigation';
import { useBack } from '../useBackHandler';
import { colors, radius, sizes, space, text, tint } from '../theme';

const GROUP_COLOR: Record<TutorialGroupId, string> = {
  start: colors.cyan,
  stock: colors.primary,
  prepare: colors.success,
  field: colors.danger,
  data: colors.energy,
};

const ICONS: Record<string, LucideIcon> = {
  vault: Lock,
  home: House,
  stock: Package,
  add: Plus,
  scan: ScanBarcode,
  boxes: Boxes,
  water: Droplets,
  pets: PawPrint,
  readiness: Gauge,
  purchases: ShoppingCart,
  pharmacy: Pill,
  familyPlan: Users,
  crisis: Zap,
  calculators: Calculator,
  emergency: Siren,
  guides: BookOpen,
  mushrooms: Leaf,
  map: MapPin,
  alerts: BellRing,
  sync: Smartphone,
  backup: HardDrive,
  settings: Settings,
};

/**
 * Fiche ouverte, gardée quand on part vers l'écran présenté : au retour,
 * le didacticiel rouvre la même fiche.
 */
let lastTopic: string | null = null;

export function TutorialScreen() {
  const navigation = useNavigation();
  const [topicId, setTopicId] = useState<string | null>(lastTopic);
  const show = (id: string | null) => {
    lastTopic = id;
    setTopicId(id);
  };
  useBack(topicId !== null, () => show(null));

  const topic = TUTORIAL_TOPICS.find(t => t.id === topicId);
  if (topic) {
    return <TopicView topic={topic} onShow={show} />;
  }
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <ScreenTitle
        title="Didacticiel"
        onBack={() => {
          lastTopic = null;
          navigation.close();
        }}
        backLabel={navigation.backLabel}
      />
      <Text style={text.muted}>{TUTORIAL_INTRO}</Text>
      {TUTORIAL.map(group => {
        const color = GROUP_COLOR[group.id];
        return (
          <View key={group.id} style={styles.group}>
            <Text accessibilityRole="header" style={[text.label, { color }]}>
              {group.label}
            </Text>
            <View style={styles.grid}>
              {group.topics.map(t => {
                const Icon = ICONS[t.id] ?? BookOpen;
                return (
                  <Pressable
                    key={t.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${t.title} : ${t.short}`}
                    onPress={() => show(t.id)}
                    style={({ pressed }) => [
                      styles.tile,
                      { borderLeftColor: color },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Icon color={color} size={22} strokeWidth={2} />
                    <Text style={styles.tileTitle}>{t.title}</Text>
                    <Text style={styles.tileShort}>{t.short}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
}

function TopicView({
  topic,
  onShow,
}: {
  topic: TutorialTopic;
  onShow: (id: string | null) => void;
}) {
  const navigation = useNavigation();
  const group = groupOf(topic.id);
  const color = group ? GROUP_COLOR[group.id] : colors.cyan;
  const Icon = ICONS[topic.id] ?? BookOpen;
  const index = TUTORIAL_TOPICS.indexOf(topic);
  const count = TUTORIAL_TOPICS.length;
  const prev = TUTORIAL_TOPICS[(index - 1 + count) % count];
  const next = TUTORIAL_TOPICS[(index + 1) % count];
  const open = () => {
    const target = topic.target;
    if (target.kind === 'tab') {
      lastTopic = null;
      navigation.goTo(target.tab, target.focus);
    } else {
      navigation.open(target.overlay);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <ScreenTitle
        title={`Didacticiel · ${group?.label ?? ''}`}
        onBack={() => onShow(null)}
        backLabel="Retour au didacticiel"
      />
      <View style={styles.head}>
        <View
          style={[
            styles.headIcon,
            { borderColor: color, backgroundColor: tint(color, '1a') },
          ]}
        >
          <Icon color={color} size={26} strokeWidth={2} />
        </View>
        <Text accessibilityRole="header" style={[text.h1, styles.grow]}>
          {topic.title}
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={[text.label, styles.cyanLabel]}>À quoi ça sert</Text>
        <Text style={text.body}>{topic.what}</Text>
        <Text style={text.subtle}>Où : {topic.where}</Text>
      </View>

      <Text style={[text.label, styles.cyanLabel]}>Comment s’en servir</Text>
      {topic.steps.map((step, i) => (
        <View
          key={step}
          style={styles.step}
          accessible
          accessibilityLabel={`Étape ${i + 1} : ${step}`}
        >
          <View style={[styles.stepNumber, { backgroundColor: color }]}>
            <Text style={styles.stepNumberText}>{i + 1}</Text>
          </View>
          <Text style={[text.body, styles.grow]}>{step}</Text>
        </View>
      ))}

      {topic.tips.length > 0 ? (
        <View style={styles.tips}>
          <Text style={[text.label, styles.tipsLabel]}>Bon à savoir</Text>
          {topic.tips.map(tip => (
            <Text key={tip} style={styles.tip}>
              • {tip}
            </Text>
          ))}
        </View>
      ) : null}

      <Button variant="primary" label={topic.cta} onPress={open} />
      <View style={styles.pager}>
        <Button
          compact
          style={styles.grow}
          label={`‹ ${prev.title}`}
          accessibilityLabel={`Fonction précédente : ${prev.title}`}
          onPress={() => onShow(prev.id)}
        />
        <Button
          compact
          style={styles.grow}
          label={`${next.title} ›`}
          accessibilityLabel={`Fonction suivante : ${next.title}`}
          onPress={() => onShow(next.id)}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: {
    paddingHorizontal: sizes.screenPadding,
    paddingBottom: space.xl,
    gap: space.m,
  },
  group: { gap: space.s, marginTop: space.xs },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  tile: {
    flexBasis: '47%',
    flexGrow: 1,
    minHeight: 104,
    gap: space.xs,
    padding: space.m,
    borderRadius: radius.card,
    borderWidth: 1,
    borderLeftWidth: 4,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  tileTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  tileShort: { color: colors.textMuted, fontSize: 12, lineHeight: 16 },
  pressed: { opacity: 0.7 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  headIcon: {
    width: 52,
    height: 52,
    borderRadius: radius.card,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grow: { flex: 1 },
  card: {
    gap: space.s,
    padding: space.l,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  cyanLabel: { color: colors.cyanSoft },
  step: { flexDirection: 'row', gap: space.m, alignItems: 'flex-start' },
  stepNumber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumberText: { color: colors.onPrimary, fontSize: 14, fontWeight: '800' },
  tips: {
    gap: space.s,
    padding: space.l,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: tint(colors.warning, '55'),
    backgroundColor: tint(colors.warning, '12'),
  },
  tipsLabel: { color: colors.warning },
  tip: { color: colors.text, fontSize: 15, lineHeight: 21 },
  pager: { flexDirection: 'row', gap: space.s },
});
