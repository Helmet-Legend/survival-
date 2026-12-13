/** Formats d'affichage partagés par les écrans. */

import { getLang } from '../i18n';
import type { WeaponKind } from '../inventory/armoryRepository';
import type { ItemCategory, ItemUnit } from '../inventory/types';
import type { ExpiryBucket } from '../resilience/resilienceCalculator';
import {
  AmmoIcon,
  EnergyIcon,
  EquipmentIcon,
  FoodIcon,
  HygieneIcon,
  PetsIcon,
  MedicalIcon,
  ToolIcon,
  WaterIcon,
  type Icon,
} from './icons';
import { colors, type StatusTone } from './theme';

/**
 * Libellés courts (puces, listes). La catégorie technique `energy` est
 * présentée comme « Matériel & équipements » (éclairage, abri…) : les
 * données existantes restent valides. L'énergie (piles, carburant, gaz…)
 * a sa propre catégorie, `power`.
 */
export const CATEGORY_LABELS: Record<ItemCategory, string> = {
  water: 'Eau',
  food: 'Nourriture',
  medical: 'Médical',
  hygiene: 'Hygiène',
  pets: 'Animaux',
  energy: 'Matériel',
  tool: 'Outils',
  weapon: 'Armement',
  power: 'Énergie',
};

/** Exemples sous chaque catégorie, pour savoir où ranger un article. */
export const CATEGORY_EXAMPLES: Record<ItemCategory, string> = {
  water: 'Bouteilles, bidons, cuve…',
  food: 'Riz, pâtes, conserves…',
  medical: 'Médicaments, trousse…',
  hygiene: 'Savon, papier, protections…',
  pets: 'Croquettes, litière…',
  energy: 'Lampes, radio, filtre à eau…',
  tool: 'Couteau, scie, pelle…',
  weapon: 'Armes, munitions, arcs…',
  power: 'Piles, gaz, bois, solaire…',
};

/** Libellés complets (titres de fiches et de catégories). */
export const CATEGORY_TITLES: Record<ItemCategory, string> = {
  water: 'Eau',
  food: 'Nourriture',
  medical: 'Médical',
  hygiene: 'Hygiène',
  pets: 'Animaux',
  energy: 'Matériel & équipements',
  tool: 'Outils',
  weapon: 'Armement & munitions',
  power: 'Énergie',
};

/** Ordre d'affichage des catégories (celui du pack de fiches). */
export const STOCK_ORDER: readonly ItemCategory[] = [
  'water',
  'food',
  'weapon',
  'medical',
  'hygiene',
  'pets',
  'tool',
  'energy',
  'power',
];

export const CATEGORY_ICONS: Record<ItemCategory, Icon> = {
  water: WaterIcon,
  food: FoodIcon,
  medical: MedicalIcon,
  hygiene: HygieneIcon,
  pets: PetsIcon,
  energy: EquipmentIcon,
  tool: ToolIcon,
  weapon: AmmoIcon,
  power: EnergyIcon,
};

export const CATEGORY_COLORS: Record<ItemCategory, string> = {
  water: colors.water,
  food: colors.food,
  medical: colors.health,
  hygiene: colors.hygiene,
  pets: colors.pets,
  energy: colors.equipment,
  tool: colors.tools,
  weapon: colors.weapons,
  power: colors.energy,
};

export const WEAPON_KIND_LABELS: Record<WeaponKind, string> = {
  rifle: 'Arme d’épaule (carabine)',
  shotgun: 'Fusil (canon lisse)',
  handgun: 'Arme de poing',
  other: 'Autre',
};

export const UNIT_LABELS: Record<ItemUnit, string> = {
  L: 'L',
  mL: 'mL',
  kg: 'kg',
  g: 'g',
  unit: 'pièce(s)',
};

export const BUCKET_LABELS: Record<ExpiryBucket, string> = {
  expired: 'Périmé',
  within30: '≤ 30 j',
  within60: '≤ 60 j',
  within90: '≤ 90 j',
  watch: 'Seuil perso',
};

/** Date affichée au format JJ/MM/AAAA. */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** Nombre avec virgule décimale et espaces fines entre milliers. */
export function formatNumber(value: number, decimals = 1): string {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  const [intPart, decPart] = Math.abs(rounded).toString().split('.');
  // En anglais : « 1,500.5 » au lieu de « 1 500,5 ».
  const en = getLang() === 'en';
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, en ? ',' : ' ');
  const decimal = decPart ? `${en ? '.' : ','}${decPart}` : '';
  return `${rounded < 0 ? '−' : ''}${grouped}${decimal}`;
}

/** Montant en euros : « 12,5 € ». */
export function formatEuros(value: number): string {
  return getLang() === 'en'
    ? `€${formatNumber(value, 2)}`
    : `${formatNumber(value, 2)} €`;
}

export function formatRelativeDays(days: number): string {
  if (days < 0) {
    return `périmé depuis ${-days} j`;
  }
  if (days === 0) {
    return 'dernier jour';
  }
  return `dans ${days} j`;
}

/** Lit « 1,5 » comme « 1.5 » ; NaN si la saisie n'est pas un nombre. */
export function parseDecimal(text: string): number {
  const cleaned = text.trim().replace(/\s/g, '').replace(',', '.');
  return cleaned === '' ? NaN : Number(cleaned);
}

export const BUCKET_TONES: Record<ExpiryBucket, StatusTone> = {
  expired: 'danger',
  within30: 'danger',
  within60: 'warn',
  within90: 'neutral',
  watch: 'neutral',
};

/** Seuil en jours sous lequel l'autonomie est critique. */
export const CRITICAL_DAYS = 3;

export function autonomyStatus(
  days: number,
  targetDays: number,
): { tone: StatusTone; label: string } {
  if (days < CRITICAL_DAYS) {
    return { tone: 'danger', label: 'Critique' };
  }
  if (days < targetDays) {
    return { tone: 'warn', label: 'Sous l’objectif' };
  }
  return { tone: 'ok', label: 'Objectif atteint' };
}

/** Paliers proposés pour l'objectif d'autonomie. */
export const TARGET_STEPS = [3, 7, 14, 30, 60, 90, 180, 365] as const;

export function nextTarget(current: number, direction: 1 | -1): number {
  if (direction === 1) {
    return TARGET_STEPS.find(step => step > current) ?? current;
  }
  return [...TARGET_STEPS].reverse().find(step => step < current) ?? current;
}

/** « à l'instant », « il y a 5 min », « il y a 2 h », « il y a 3 j ». */
export function formatSince(iso: string, now: Date = new Date()): string {
  const ms = now.getTime() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 60_000) {
    return 'à l’instant';
  }
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) {
    return `il y a ${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `il y a ${hours} h`;
  }
  return `il y a ${Math.floor(hours / 24)} j`;
}
