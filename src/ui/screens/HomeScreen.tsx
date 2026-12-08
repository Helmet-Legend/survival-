/**
 * Accueil : synthèse de l'autonomie (jauge compacte, objectif, ressource
 * limitante), trois actions prioritaires tirées du coffre, ressources en
 * tuiles, accès rapides et péremptions les plus proches. Le reste de la
 * préparation est dans l'onglet Préparer ; l'urgence est dans l'en-tête.
 */
import {
  BatteryCharging,
  CalendarClock,
  ChevronRight,
  Save,
  CircleAlert,
  CirclePlus,
  Pill,
  ScanBarcode,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  Target,
  Users,
} from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import {
  AppState,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { addDays, localToday } from '../../lib/dates';
import {
  adultsOf,
  countIncompleteFood,
  getExpiryAlerts,
  getResilienceReport,
  loadTargetDays,
  rawWaterLiters,
  type ExpiryAlert,
} from '../../resilience/resilienceCalculator';
import type { SqlDatabase } from '../../db/types';
import { computeEnergy, loadEnergyNeed } from '../../resilience/energy';
import {
  computeFuels,
  computeWaterTreatment,
  type FuelReport,
  type WaterTreatmentReport,
} from '../../resilience/reserves';
import { AlertBanner } from '../components/AlertBanner';
import { AutonomyGauge } from '../components/AutonomyGauge';
import { Notice } from '../components/controls';
import {
  autonomyStatus,
  formatDate,
  formatEuros,
  formatNumber,
  formatSince,
} from '../format';
import {
  petFoodDays,
  petFoodLabel,
  petFoodSummary,
} from '../../inventory/petFood';
import { loadPets, petsRawWater } from '../../resilience/pets';
import { FoodIcon, PetsIcon, WaterIcon } from '../icons';
import { useNavigation, type Navigation } from '../navigation';
import {
  currentMonthIndex,
  loadPurchasePlan,
  monthLabel,
  monthOf,
  type PurchasePlan,
} from '../../plan/purchasePlan';
import { getReadiness, type ReadinessReport } from '../../plan/readiness';
import { useSession } from '../session';
import { lastSyncedAt, listPeers } from '../../sync/pairing';
import { countPendingChanges } from '../../sync/store';
import { runReadinessAction } from './ReadinessScreen';
import {
  colors,
  fonts,
  radius,
  sizes,
  space,
  solidTint,
  text,
  tint,
} from '../theme';
import { useAlerts } from '../useAlerts';
import { useLoader } from '../useLoader';
import { backupAge, getBackupStatus } from '../../backup/lastBackup';
import { HelpBubble } from '../help';
import { WaterCard, waterLines } from './WaterCard';
import { WhatsNewBubble } from '../whatsNew';
import { DraftBanner } from '../formDraft';
import {
  BATTERY_STATE,
  batteryTone,
  type BatterySource,
  type BatteryStatus,
  type BatteryTone,
} from '../../device/battery';
import type { ItemSummary } from '../../inventory';

export function HomeScreen() {
  const { db, repo, documents, bags, battery } = useSession();
  const phone = useBattery(battery);
  const [phoneOpen, setPhoneOpen] = useState(false);
  // Détail de l'eau (case « eau ») : potable, à filtrer, filtre.
  const [waterOpen, setWaterOpen] = useState(false);
  const navigation = useNavigation();
  const { alerts: officialAlerts } = useAlerts();
  const { data, error } = useLoader(async () => {
    const today = localToday();
    const [
      report,
      alerts,
      targetDays,
      incompleteFood,
      items,
      whPerPerson,
      docs,
      bagList,
      plan,
      backup,
      rawWater,
    ] = await Promise.all([
      getResilienceReport(db, today),
      getExpiryAlerts(db, today),
      loadTargetDays(db),
      countIncompleteFood(db, today),
      repo.listItems({ bag: 'none' }),
      loadEnergyNeed(db),
      documents.list(),
      bags.list(),
      loadPurchasePlan(db),
      getBackupStatus(db, today),
      rawWaterLiters(db),
    ]);
    const energy = computeEnergy(items, report.household.members, whPerPerson);
    // Réserves en plus, à part du chiffre d'autonomie : eau traitable,
    // chauffage et cuisson.
    const treatment = computeWaterTreatment(
      items,
      rawWater,
      report.water.dailyNeed,
    );
    const fuels = computeFuels(items, report.household.members);
    // Partage du foyer : état de la synchronisation, si un téléphone est associé.
    const [peer] = await listPeers(db);
    const share = peer
      ? {
          last: await lastSyncedAt(db, peer.device),
          pending: await countPendingChanges(db),
        }
      : null;
    const readiness = await getReadiness(db, {
      items,
      documentCount: docs.length,
      bags: bagList,
      asOf: today,
    });
    return {
      today,
      report,
      alerts,
      targetDays,
      incompleteFood,
      energy,
      reserves: reserveLines(treatment, fuels),
      treatment,
      readiness,
      plan,
      share,
      backup,
      chargers: items.filter(isCharger),
      // Animaux : à part, jamais dans l'autonomie du foyer.
      pets: await petLines(db, items),
    };
  });

  if (error) {
    return (
      <View style={styles.page}>
        <Notice tone="error" message={error} />
      </View>
    );
  }
  if (data === null) {
    return (
      <View style={styles.page}>
        <Text style={[text.subtle, styles.loading]}>
          Calcul de l’autonomie…
        </Text>
      </View>
    );
  }
  const { today, report, targetDays, energy } = data;
  const { household } = report;
  const status = autonomyStatus(report.days, targetDays);
  const limiting = report.limitingFactor === 'water' ? 'eau' : 'vivres';
  // Aucun vivre compté : le dire, plutôt qu'une date d'épuisement.
  const noFood =
    report.limitingFactor === 'food' && report.food.available === 0;
  const members = household.members;
  const todos = buildTodos(data, navigation);

  const progress = Math.min(1, report.days / targetDays);

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <DraftBanner />
      <WhatsNewBubble />
      <HelpBubble id="home" />
      {/* Alerte en cours : en premier, rouge ou orange. */}
      <AlertBanner
        alerts={officialAlerts}
        onPress={() => navigation.open('alerts')}
      />

      {/* Accès rapides : juste sous l'alerte, sans faire défiler. */}
      <View style={styles.quickGrid}>
        <QuickLink
          icon={ShieldCheck}
          label="Préparer"
          accessibilityLabel="Ouvrir Préparer"
          onPress={() => navigation.goTo('prepare')}
        />
        <QuickLink
          icon={Users}
          label="Plan familial"
          accessibilityLabel="Ouvrir le plan familial"
          onPress={() => navigation.open('familyPlan')}
        />
        <QuickLink
          icon={Pill}
          label="Pharmacie"
          accessibilityLabel="Ouvrir la pharmacie familiale"
          onPress={() => navigation.open('pharmacy')}
        />
        <QuickLink
          icon={ScanBarcode}
          label="Scanner"
          accessibilityLabel="Scanner des codes-barres"
          onPress={() => navigation.open('scan')}
        />
      </View>

      {/* Autonomie : jauge, objectif, ressource limitante, puis les
          ressources en pourcentage de l'objectif. */}
      <View style={styles.summary}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Détail du calcul : ouvrir le plan d’action"
          onPress={() => navigation.open('plan')}
          style={({ pressed }) => [
            styles.summaryRow,
            pressed && styles.pressed,
          ]}
        >
          <AutonomyGauge
            compact
            days={report.days}
            targetDays={targetDays}
            color={status.tone === 'danger' ? colors.danger : colors.primary}
          />
          <View style={styles.summaryText}>
            <Text style={text.label}>Autonomie du foyer</Text>
            <View style={styles.goal}>
              <Target color={colors.warning} size={16} strokeWidth={2.2} />
              <Text style={styles.goalText} numberOfLines={1}>
                Objectif {targetDays} j
              </Text>
            </View>
            {noFood ? null : (
              <>
                <Text style={styles.limitingText}>
                  {limiting === 'eau'
                    ? 'L’eau manque en premier'
                    : 'Les vivres manquent en premier'}
                </Text>
                <Text style={text.subtle}>
                  {report.days <= 0
                    ? 'Épuisé aujourd’hui'
                    : `Épuisé ${
                        report.days === 1
                          ? 'demain'
                          : `dans ${report.days} jours`
                      } (${formatDate(addDays(today, report.days)).slice(
                        0,
                        5,
                      )})`}
                </Text>
              </>
            )}
            <View style={styles.bar}>
              <View
                style={[
                  styles.barFill,
                  {
                    width: `${Math.round(progress * 100)}%`,
                    backgroundColor:
                      progress >= 1 ? colors.success : colors.primary,
                  },
                ]}
              />
            </View>
          </View>
          <ChevronRight color={colors.textMuted} size={20} />
        </Pressable>
        {noFood ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Aucun vivre compté. Ajouter des vivres"
            onPress={() => navigation.goTo('stock', { category: 'food' })}
            style={({ pressed }) => [styles.noFood, pressed && styles.pressed]}
          >
            <FoodIcon color={colors.food} size={20} strokeWidth={2} />
            <View style={styles.grow}>
              <Text style={styles.limitingText}>Aucun vivre compté</Text>
              <Text style={text.subtle}>
                Ajoutez vos vivres dans Stocks › Nourriture. L’eau seule couvre{' '}
                {report.water.days} j.
              </Text>
            </View>
            <ChevronRight color={colors.text} size={20} />
          </Pressable>
        ) : null}
        {data.backup.due ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Pensez à sauvegarder votre coffre. Ouvrir la sauvegarde"
            onPress={() => navigation.open('settings')}
            style={({ pressed }) => [styles.backup, pressed && styles.pressed]}
          >
            <Save color={colors.warning} size={20} />
            <View style={styles.grow}>
              <Text style={styles.backupText}>
                Pensez à sauvegarder votre coffre
              </Text>
              <Text style={text.subtle}>
                {data.backup.daysSince === null
                  ? 'Aucune sauvegarde pour l’instant'
                  : `Dernière sauvegarde ${backupAge(data.backup.daysSince)}`}
              </Text>
            </View>
            <ChevronRight color={colors.text} size={20} />
          </Pressable>
        ) : null}
        <View style={styles.stats}>
          <Stat
            icon={Users}
            color={colors.cyan}
            value={String(members)}
            unit="pers."
            sub="foyer ›"
            accessibilityLabel={`Foyer : ${members} personne${
              members > 1 ? 's' : ''
            }. Hypothèses du calcul. Modifier dans Mon foyer`}
            onPress={() => navigation.open('household')}
          />
          <Stat
            icon={WaterIcon}
            color={colors.water}
            value={`${report.water.days} j`}
            unit="eau"
            sub={`${compact(report.water.available)} L ${
              waterOpen ? '▴' : '▾'
            }`}
            accessibilityLabel={`Eau disponible : ${formatNumber(
              report.water.available,
            )} L, ${report.water.days} j d’autonomie. ${
              waterOpen ? 'Masquer' : 'Afficher'
            } le détail de l’eau`}
            expanded={waterOpen}
            onPress={() => setWaterOpen(o => !o)}
          />
          <Stat
            icon={FoodIcon}
            color={colors.food}
            value={`${report.food.days} j`}
            unit="vivres"
            sub={
              report.food.available >= 10_000
                ? `${formatNumber(report.food.available / 1000, 0)}k kcal`
                : `${compact(report.food.available)} kcal`
            }
            accessibilityLabel={`Réserves alimentaires : ${formatNumber(
              report.food.available,
              0,
            )} kcal, ${report.food.days} j d’autonomie`}
            onPress={() => navigation.goTo('stock', { category: 'food' })}
          />
          <Stat
            icon={BatteryCharging}
            color={colors.energy}
            value={energy.days === null ? '+' : `${energy.days} j`}
            unit="énergie"
            sub={
              energy.days === null
                ? 'Ajouter'
                : `${compact(energy.usableWh)} Wh`
            }
            accessibilityLabel={`Énergie stockée : ${formatNumber(
              energy.usableWh,
              0,
            )} Wh utiles, ${
              energy.days === null
                ? 'Capacités non renseignées'
                : `${energy.days} j de recharge`
            }`}
            onPress={() => navigation.goTo('stock', { category: 'power' })}
          />
        </View>
        {waterOpen ? (
          <WaterCard
            {...waterLines({
              potable: report.water.available,
              potableDays: report.water.days,
              members,
              dailyNeed: report.water.dailyNeed,
              targetDays,
              treatment: data.treatment,
            })}
            unknown={data.treatment.unknown}
            onOpenStock={() => navigation.goTo('stock', { category: 'water' })}
          />
        ) : null}
        {data.pets.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Animaux : ${data.pets
              .map(p => p.text)
              .join(' ; ')}. Ouvrir la section Animaux`}
            onPress={() => navigation.goTo('stock', { category: 'pets' })}
            style={({ pressed }) => [styles.pets, pressed && styles.pressed]}
          >
            <PetsIcon color={colors.pets} size={20} />
            <View style={styles.grow}>
              <Text style={styles.petsTitle}>Animaux</Text>
              {data.pets.map(p => (
                <Text
                  key={p.id}
                  style={[text.subtle, p.warn && { color: colors.warning }]}
                >
                  {p.text}
                </Text>
              ))}
            </View>
            <ChevronRight color={colors.text} size={20} />
          </Pressable>
        ) : null}
        {phone ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Batterie du téléphone : ${phone.level} %, ${
              BATTERY_STATE[batteryTone(phone)]
            }. Voir les conseils`}
            onPress={() => setPhoneOpen(true)}
            style={({ pressed }) => [
              styles.phone,
              PHONE_STYLE[batteryTone(phone)],
              pressed && styles.pressed,
            ]}
          >
            <Smartphone color={PHONE_COLOR[batteryTone(phone)]} size={20} />
            <View style={styles.grow}>
              <Text style={styles.backupText}>Téléphone · {phone.level} %</Text>
              <Text
                style={[
                  text.subtle,
                  batteryTone(phone) !== 'ok' && {
                    color: PHONE_COLOR[batteryTone(phone)],
                  },
                ]}
              >
                {BATTERY_STATE[batteryTone(phone)]}
              </Text>
            </View>
            <ChevronRight color={colors.text} size={20} />
          </Pressable>
        ) : null}
        <Text style={[text.subtle, styles.calc]}>
          Jours de chaque réserve ·{' '}
          {formatNumber(household.waterLitersPerPersonDay)} L et{' '}
          {formatNumber(household.kcalPerPersonDay, 0)} kcal par{' '}
          {members > adultsOf(household)
            ? 'adulte (enfants et bébés : valeurs de référence)'
            : 'personne'}{' '}
          et par jour, péremptions comprises.
        </Text>
        {data.reserves.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`En plus : ${data.reserves.join(
              '. ',
            )}. Ouvrir le plan`}
            onPress={() => navigation.open('plan')}
            style={styles.reserves}
          >
            {data.reserves.map(line => (
              <Text key={line} style={styles.reserveText}>
                {line}
              </Text>
            ))}
          </Pressable>
        ) : null}
        {data.share ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Partage du foyer : ${shareLabel(
              data.share,
            )}. Ouvrir le partage`}
            onPress={() => navigation.open('sync')}
            hitSlop={8}
            style={({ pressed }) => [styles.share, pressed && styles.pressed]}
          >
            <Smartphone color={colors.textMuted} size={14} />
            <Text style={[text.subtle, styles.calc, styles.grow]}>
              Partage : {shareLabel(data.share)}
            </Text>
            {data.share.pending > 0 ? <View style={styles.shareDot} /> : null}
          </Pressable>
        ) : null}
      </View>

      {phone ? (
        <PhoneSheet
          visible={phoneOpen}
          status={phone}
          chargers={data.chargers}
          onClose={() => setPhoneOpen(false)}
        />
      ) : null}

      {/* À faire en priorité : gravité en couleur, une action par ligne. */}
      <View style={styles.panel}>
        <View style={styles.panelHead}>
          <Text style={[text.label, styles.grow]}>À faire en priorité</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Voir tout : plan d’action, à racheter et péremptions"
            onPress={() => navigation.open('plan')}
            hitSlop={12}
            style={styles.seeAll}
          >
            <Text style={styles.link}>Voir tout</Text>
          </Pressable>
        </View>
        {todos.length === 0 ? (
          <Text style={text.muted}>
            Rien d’urgent : stock à jour et préparation sans action en attente.
          </Text>
        ) : (
          todos.slice(0, TODO_MAX).map(todo => {
            const Icon = todo.icon;
            return (
              <Pressable
                key={todo.key}
                accessibilityRole="button"
                accessibilityLabel={todo.accessibilityLabel}
                onPress={todo.onPress}
                style={({ pressed }) => [
                  styles.todo,
                  { borderLeftColor: todo.color },
                  pressed && styles.pressed,
                ]}
              >
                <View
                  style={[
                    styles.todoIcon,
                    { backgroundColor: tint(todo.color, '22') },
                  ]}
                >
                  <Icon color={todo.color} size={22} strokeWidth={2.2} />
                </View>
                <View style={styles.grow}>
                  <Text style={styles.todoTitle} numberOfLines={2}>
                    {todo.title}
                  </Text>
                  {todo.detail ? (
                    <Text style={text.subtle} numberOfLines={2}>
                      {todo.detail}
                    </Text>
                  ) : null}
                </View>
                <View
                  style={[
                    styles.todoButton,
                    {
                      borderColor: tint(todo.color, 'cc'),
                      backgroundColor: tint(todo.color, '26'),
                    },
                  ]}
                >
                  <Text style={[styles.todoButtonText, { color: todo.color }]}>
                    {todo.action}
                  </Text>
                </View>
              </Pressable>
            );
          })
        )}
      </View>
    </ScrollView>
  );
}

/** Actions affichées dans « À faire en priorité ». */
const TODO_MAX = 3;

interface Todo {
  key: string;
  icon: typeof WaterIcon;
  color: string;
  title: string;
  detail: string | null;
  action: string;
  accessibilityLabel: string;
  onPress: () => void;
}

type HomeData = {
  alerts: ExpiryAlert[];
  incompleteFood: number;
  readiness: ReadinessReport;
  plan: PurchasePlan | null;
  today: string;
};

/**
 * Les actions les plus utiles maintenant, la plus urgente d'abord : lots
 * périmés, vivres sans calories, achats du mois, prochaine action de
 * l'indice de préparation. Rien n'est inventé : tout vient du coffre.
 */
function buildTodos(data: HomeData, navigation: Navigation): Todo[] {
  const todos: Todo[] = [];
  const expired = data.alerts.filter(a => a.bucket === 'expired');
  if (expired.length > 0) {
    const n = expired.length;
    const s = n > 1 ? 's' : '';
    todos.push({
      key: 'expired',
      icon: CircleAlert,
      color: colors.danger,
      title: `${n} lot${s} périmé${s}`,
      detail: [...new Set(expired.map(a => a.itemName))].join(', '),
      action: 'Voir',
      accessibilityLabel: `${n} lot${s} périmé${s}. Ouvrir le stock`,
      onPress: () => navigation.goTo('stock', { category: 'watch' }),
    });
  }
  const soon = data.alerts.filter(
    a => a.bucket !== 'expired' && a.daysLeft <= 30,
  );
  if (soon.length > 0) {
    const n = soon.length;
    const s = n > 1 ? 's' : '';
    todos.push({
      key: 'soon',
      icon: CalendarClock,
      color: colors.primary,
      title: `${n} lot${s} à consommer sous 30 jours`,
      detail: [...new Set(soon.map(a => a.itemName))].join(', '),
      action: 'Voir',
      accessibilityLabel: `${n} lot${s} à consommer sous 30 jours. Ouvrir le stock`,
      onPress: () => navigation.goTo('stock', { category: 'watch' }),
    });
  }
  if (data.incompleteFood > 0) {
    const n = data.incompleteFood;
    const s = n > 1 ? 's' : '';
    todos.push({
      key: 'incomplete',
      icon: CircleAlert,
      color: colors.danger,
      title: 'Données incomplètes',
      detail: `${n} aliment${s} sans valeur énergétique : non compté${s} dans l’autonomie.`,
      action: 'Compléter',
      accessibilityLabel: `Données incomplètes : ${n} aliment${s} sans calories. Ouvrir la nourriture`,
      onPress: () => navigation.goTo('stock', { category: 'food' }),
    });
  }
  if (data.plan !== null) {
    const month = currentMonthIndex(data.plan, data.today);
    const pending = data.plan.entries.filter(e => !e.done && e.month <= month);
    if (pending.length > 0) {
      const cost = pending.reduce((sum, e) => sum + (e.price ?? 0), 0);
      todos.push({
        key: 'purchases',
        icon: ShoppingCart,
        color: colors.primary,
        title: `${monthLabel(monthOf(data.today))} : ${pending.length} à faire`,
        detail: cost > 0 ? formatEuros(cost) : null,
        action: 'Voir',
        accessibilityLabel: `Achats du mois : ${pending.length} à faire${
          cost > 0 ? `, ${formatEuros(cost)}` : ''
        }. Ouvrir le plan d’achats`,
        onPress: () => navigation.open('purchases'),
      });
    }
  }
  const next = data.readiness.next[0];
  if (next) {
    todos.push({
      key: `readiness-${next.id}`,
      icon: CirclePlus,
      color: colors.success,
      title: next.todo ?? next.label,
      detail: `+${next.max - next.points} pts · indice de préparation ${
        data.readiness.score
      }/100`,
      action: 'Faire',
      accessibilityLabel: `À faire : ${next.todo ?? next.label}`,
      onPress: () => runReadinessAction(navigation, next.action),
    });
  }
  return todos;
}

/**
 * Valeur entière, comme dans les Stocks ; « 1,2 M » au-delà du million pour
 * tenir dans la colonne (le texte rétrécit sinon).
 */
function compact(n: number): string {
  return n >= 1_000_000
    ? `${formatNumber(n / 1_000_000, 1)} M`
    : formatNumber(n, 0);
}

const shortDays = (d: number) => `${d} j`;

/**
 * Lignes du bloc Animaux : une par animal de Mon foyer (jours de croquettes
 * et de pâtée), l'eau de pluie ou de cuve bue par les animaux, ou, sans
 * animal enregistré, les aliments dont la fiche porte une ration.
 */
async function petLines(
  db: SqlDatabase,
  items: readonly ItemSummary[],
): Promise<Array<{ id: string; text: string; warn: boolean }>> {
  const pets = await loadPets(db);
  if (pets.length === 0) {
    return items.flatMap(i => {
      const days = petFoodDays(i, i.usableQuantity, pets);
      return days === null
        ? []
        : [
            {
              id: i.id,
              text: `${i.name} : ${petFoodLabel(days)}`,
              warn: false,
            },
          ];
    });
  }
  const lines = petFoodSummary(items, pets).map(({ pet, lines: food }) => ({
    id: pet.id,
    warn: food.length === 0 || food.some(f => f.days === null),
    text:
      food.length === 0
        ? `${pet.name} : ration à renseigner`
        : `${pet.name} : ${food
            .map(
              f =>
                `${f.subtype === 'wet' ? 'pâtée' : 'croquettes'} ${
                  f.days === null ? 'aucun stock' : shortDays(f.days)
                }`,
            )
            .join(' · ')}`,
  }));
  const raw = await rawWaterLiters(db);
  const need = petsRawWater(pets, raw > 0);
  if (need > 0) {
    lines.push({
      id: 'raw-water',
      warn: false,
      text: `Eau de pluie / cuve : ${shortDays(Math.floor(raw / need))}`,
    });
  }
  return lines;
}

/** Une ressource dans la carte Autonomie : valeur et part de l'objectif. */
/** Ce qui recharge un téléphone : batteries externes, panneaux, groupes. */
const CHARGERS = new Set(['powerbank', 'solar', 'generator']);

function isCharger(item: ItemSummary): boolean {
  return (
    item.category === 'power' &&
    item.subtype !== null &&
    CHARGERS.has(item.subtype) &&
    item.usableQuantity > 0 &&
    item.bagId === null
  );
}

/** Lit la batterie à l'ouverture, chaque minute et au retour dans Fenrir. */
/** Délai avant la seconde lecture après un branchement. */
const PLUG_SETTLE_MS = 1500;

function useBattery(source: BatterySource): BatteryStatus | null {
  const [status, setStatus] = useState<BatteryStatus | null>(null);
  useEffect(() => {
    if (!source.available) {
      return;
    }
    let alive = true;
    const read = () => {
      source
        .read()
        .then(next => {
          if (alive) {
            setStatus(next);
          }
        })
        .catch(() => undefined);
    };
    read();
    const timer = setInterval(read, 60_000);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        read();
      }
    });
    // Branchement : relire tout de suite, puis une fois l'état de charge
    // mis à jour par le système (il suit le branchement de peu).
    let settle: ReturnType<typeof setTimeout> | undefined;
    const unwatch = source.watch?.(() => {
      read();
      clearTimeout(settle);
      settle = setTimeout(read, PLUG_SETTLE_MS);
    });
    return () => {
      alive = false;
      clearInterval(timer);
      clearTimeout(settle);
      subscription.remove();
      unwatch?.();
    };
  }, [source]);
  return status;
}

const PHONE_COLOR: Record<BatteryTone, string> = {
  charging: colors.success,
  low: colors.danger,
  medium: colors.warning,
  ok: colors.textMuted,
};

const PHONE_TIPS = [
  'Activer le mode économie d’énergie du téléphone.',
  'Baisser la luminosité ; la lumière rouge de Fenrir y aide la nuit.',
  'Couper Wi-Fi, Bluetooth et données mobiles quand ils ne servent pas.',
  'Passer en mode avion entre deux contacts ; le réactiver pour appeler.',
  'Garder le téléphone au chaud : le froid vide la batterie plus vite.',
];

/** Volet de la batterie : de quoi recharger dans le stock, et économiser. */
function PhoneSheet(props: {
  visible: boolean;
  status: BatteryStatus;
  chargers: readonly ItemSummary[];
  onClose: () => void;
}) {
  const tone = batteryTone(props.status);
  return (
    <Modal
      visible={props.visible}
      transparent
      animationType="slide"
      onRequestClose={props.onClose}
    >
      <View style={styles.sheetShade}>
        <View style={[styles.sheet, { borderTopColor: PHONE_COLOR[tone] }]}>
          <ScrollView contentContainerStyle={styles.sheetBody}>
            <View style={styles.sheetHead}>
              <Text style={[styles.sheetLevel, { color: PHONE_COLOR[tone] }]}>
                {props.status.level} %
              </Text>
              <View style={styles.grow}>
                <Text style={styles.backupText}>Batterie du téléphone</Text>
                <Text style={text.subtle}>{BATTERY_STATE[tone]}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Fermer"
                onPress={props.onClose}
                style={({ pressed }) => [
                  styles.sheetClose,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.sheetCloseText}>×</Text>
              </Pressable>
            </View>
            <Text style={text.label}>Pour recharger · dans vos stocks</Text>
            {props.chargers.length === 0 ? (
              <Text style={text.subtle}>
                Aucune batterie externe ni panneau solaire dans Stocks ›
                Énergie.
              </Text>
            ) : (
              props.chargers.map(item => (
                <View key={item.id} style={styles.charger}>
                  <View style={styles.chargerDot} />
                  <Text style={[text.body, styles.grow]}>{item.name}</Text>
                  <Text style={text.muted}>
                    {formatNumber(item.usableQuantity, 0)}
                  </Text>
                </View>
              ))
            )}
            <Text style={text.label}>Pour économiser</Text>
            {PHONE_TIPS.map(tip => (
              <View key={tip} style={styles.tip}>
                <Text style={styles.tipMark}>·</Text>
                <Text style={[text.body, styles.grow]}>{tip}</Text>
              </View>
            ))}
            <Text style={text.subtle}>
              Fenrir lit seulement le niveau et la charge : rien n’est envoyé,
              aucune durée n’est estimée.
            </Text>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function Stat(props: {
  icon: typeof WaterIcon;
  color: string;
  value: string;
  unit: string;
  sub: string;
  accessibilityLabel: string;
  onPress: () => void;
  /** Case qui déplie un détail (eau) : ouverte ou non. */
  expanded?: boolean;
}) {
  const Icon = props.icon;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={
        props.expanded === undefined ? undefined : { expanded: props.expanded }
      }
      onPress={props.onPress}
      style={({ pressed }) => [
        styles.stat,
        props.expanded && styles.statOpen,
        pressed && styles.pressed,
      ]}
    >
      <Icon color={props.color} size={20} strokeWidth={2} />
      <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>
        {props.value}
      </Text>
      <Text style={styles.statUnit} numberOfLines={1}>
        {props.unit}
      </Text>
      <Text style={[styles.statSub, { color: props.color }]} numberOfLines={1}>
        {props.sub}
      </Text>
    </Pressable>
  );
}

function QuickLink(props: {
  icon: typeof WaterIcon;
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const Icon = props.icon;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel}
      onPress={props.onPress}
      style={({ pressed }) => [styles.quick, pressed && styles.pressed]}
    >
      <Icon color={colors.primary} size={26} strokeWidth={2} />
      <Text style={styles.quickText} numberOfLines={2}>
        {props.label}
      </Text>
    </Pressable>
  );
}

const PHONE_STYLE: Record<BatteryTone, object> = {
  charging: {
    borderColor: tint(colors.success, '66'),
    backgroundColor: solidTint(colors.success, 0.07),
  },
  low: {
    borderColor: tint(colors.danger, '66'),
    backgroundColor: solidTint(colors.danger, 0.07),
  },
  medium: {
    borderColor: tint(colors.warning, '66'),
    backgroundColor: solidTint(colors.warning, 0.07),
  },
  ok: { borderColor: colors.border, backgroundColor: colors.surfaceRaised },
};

/**
 * Lignes « en plus » sous la carte d'autonomie, seulement si le stock
 * contient un filtre ou un combustible : sinon l'accueil ne change pas.
 */
export function reserveLines(
  treatment: WaterTreatmentReport,
  fuels: FuelReport,
): string[] {
  const lines: string[] = [];
  if (treatment.extraDays > 0) {
    lines.push(
      `Eau : + ${treatment.extraDays} j avec le traitement (${formatNumber(
        treatment.rawLiters,
      )} L à traiter)`,
    );
  }
  const parts: string[] = [];
  if (fuels.heatingDays !== null) {
    parts.push(`chauffage ${fuels.heatingDays} j`);
  }
  if (fuels.cookingDays !== null) {
    parts.push(`cuisson ${fuels.cookingDays} j`);
  }
  if (parts.length > 0) {
    lines.push(`Combustibles : ${parts.join(' · ')}`);
  }
  return lines;
}

const styles = StyleSheet.create({
  // Cible d'au moins 44 px de haut, sans changer la ligne de titre.
  seeAll: { minHeight: 44, justifyContent: 'center', marginVertical: -12 },
  page: {
    paddingHorizontal: sizes.screenPadding,
    paddingBottom: space.xl,
    gap: space.m,
  },
  loading: { textAlign: 'center', marginTop: space.xl },
  // Surfaces opaques : la photo du fond reste décorative.
  summary: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.panel,
    padding: space.l,
    gap: space.m,
  },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: space.l },
  summaryText: { flex: 1, minWidth: 0, gap: space.xs },
  chips: { flexDirection: 'row' },
  targetText: { color: colors.text, fontSize: 14 },
  limitingText: { color: colors.cyanSoft, fontSize: 15, fontWeight: '600' },
  backup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: sizes.touch,
    paddingVertical: space.s,
    paddingHorizontal: space.m,
    borderRadius: radius.button,
    borderWidth: 1,
    borderColor: tint(colors.warning, '66'),
    backgroundColor: solidTint(colors.warning, 0.07),
  },
  backupText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  // Batterie du téléphone : même forme que le rappel de sauvegarde.
  pets: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: sizes.touch,
    paddingVertical: space.s,
    paddingHorizontal: space.m,
    borderRadius: radius.button,
    borderWidth: 1,
    borderColor: tint(colors.pets, '66'),
    backgroundColor: solidTint(colors.pets, 0.07),
  },
  petsTitle: { color: colors.pets, fontSize: 15, fontWeight: '700' },
  phone: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: sizes.touch,
    paddingVertical: space.s,
    paddingHorizontal: space.m,
    borderRadius: radius.button,
    borderWidth: 1,
  },
  sheetShade: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: tint(colors.bg, 'b8'),
  },
  sheet: {
    maxHeight: '85%',
    backgroundColor: colors.surface,
    borderTopWidth: 2,
    borderTopLeftRadius: radius.panel,
    borderTopRightRadius: radius.panel,
  },
  sheetBody: { padding: space.l, gap: space.m },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  sheetLevel: { ...text.value, fontSize: 32 },
  sheetClose: {
    width: sizes.touch,
    height: sizes.touch,
    borderRadius: sizes.touch / 2,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetCloseText: { color: colors.text, fontSize: 22 },
  charger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    minHeight: sizes.touch,
    paddingHorizontal: space.m,
    borderRadius: radius.button,
    backgroundColor: colors.surfaceRaised,
  },
  chargerDot: {
    width: 10,
    height: 10,
    borderRadius: 3,
    backgroundColor: colors.energy,
  },
  tip: { flexDirection: 'row', gap: space.s },
  tipMark: { color: colors.cyan, fontSize: 16, fontWeight: '800' },
  noFood: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: sizes.touch,
    paddingVertical: space.s,
    paddingHorizontal: space.m,
    borderRadius: radius.button,
    borderWidth: 1,
    borderColor: tint(colors.food, '66'),
    backgroundColor: solidTint(colors.food, 0.07),
  },
  goal: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space.xs,
    paddingHorizontal: space.s,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: tint(colors.warning, '1f'),
  },
  goalText: {
    color: colors.warning,
    fontSize: 13,
    fontWeight: '800',
  },
  bar: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.border,
    overflow: 'hidden',
    marginTop: space.xs,
  },
  barFill: { height: 6, borderRadius: 3 },
  stats: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: space.m,
  },
  stat: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 2,
  },
  statValue: {
    color: colors.text,
    fontFamily: fonts.mono,
    fontSize: 15,
    fontWeight: '700',
  },
  statUnit: { color: colors.textMuted, fontSize: 12 },
  statSub: { fontSize: 14, fontWeight: '700' },
  calc: { fontSize: 12 },
  reserves: { gap: 2, paddingTop: space.xs },
  statOpen: {
    borderRadius: radius.button,
    borderWidth: 1,
    borderColor: colors.cyan,
    backgroundColor: colors.surfaceRaised,
  },
  reserveText: { color: colors.textMuted, fontSize: 13, fontWeight: '600' },
  share: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  shareDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  panel: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.panel,
    padding: space.m,
    gap: space.s,
  },
  panelHead: { flexDirection: 'row', alignItems: 'center' },
  todo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: sizes.touch + 12,
    paddingVertical: space.s,
    paddingLeft: space.s,
    paddingRight: space.xs,
    borderLeftWidth: 3,
    borderRadius: radius.s,
    backgroundColor: colors.surfaceRaised,
  },
  todoIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.s,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todoTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  todoButton: {
    borderWidth: 1,
    borderRadius: radius.button,
    paddingHorizontal: space.m,
    paddingVertical: space.s,
  },
  todoButtonText: { fontSize: 14, fontWeight: '700' },
  // Titre posé sur la photo : ombre portée pour rester lisible.
  section: {
    marginTop: space.xs,
    textShadowColor: colors.bg,
    textShadowRadius: 6,
    textShadowOffset: { width: 0, height: 1 },
  },
  quickGrid: { flexDirection: 'row', gap: space.s },
  quick: {
    flex: 1,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    minHeight: 80,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.card,
  },
  quickText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  pressed: { opacity: 0.82 },
  grow: { flex: 1, minWidth: 0 },
  alert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingVertical: space.s,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  link: { color: colors.cyan, fontSize: 14, fontWeight: '600' },
});

/** « synchronisé il y a 2 h · 3 modifications à envoyer ». */
function shareLabel(share: { last: string | null; pending: number }): string {
  const when = share.last
    ? `synchronisé ${formatSince(share.last)}`
    : 'pas encore synchronisé';
  return share.pending > 0
    ? `${when} · ${share.pending} modification${
        share.pending > 1 ? 's' : ''
      } à envoyer`
    : when;
}
