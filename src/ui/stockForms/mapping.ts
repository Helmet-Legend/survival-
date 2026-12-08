/**
 * Traduction entre les valeurs saisies d'une fiche et les données
 * (articles, armes). Les champs vides restent absents : rien n'est
 * fabriqué. Les dates sont saisies en JJ/MM/AAAA et stockées en ISO.
 */
import type {
  InventoryItem,
  ItemCategory,
  ItemInput,
  LotInput,
  Weapon,
  WeaponInput,
  WeaponKind,
} from '../../inventory';
import { MANUAL_CALIBER } from '../../inventory/armoryRepository';
import { isBestBefore } from '../../inventory/inventoryRepository';
import type { ItemAttributes } from '../../inventory/attributes';
import { isSuspectBagWeight, PET_FOOD_SUBTYPES } from '../../inventory/petFood';
import { frToIso, isoToFr } from '../../lib/dates';
import { parseDecimal } from '../format';
import {
  FORMS,
  IS_FUEL,
  petBagWeight,
  unitOptionFor,
  WATER_TREATED,
  type Values,
} from './config';

/** Erreur de saisie rattachée à un champ de la fiche. */
export class FormError extends Error {
  constructor(readonly field: string, message: string) {
    super(message);
    this.name = 'FormError';
  }
}

const DATE_KEYS = [
  'expiry',
  'treatedAt',
  'checkedAt',
  'lastServiceAt',
  'nextServiceAt',
] as const;

function text(values: Values, key: string): string | undefined {
  const value = values[key]?.trim();
  return value ? value : undefined;
}

function number(values: Values, key: string): number | undefined {
  const raw = text(values, key);
  if (raw === undefined) {
    return undefined;
  }
  const n = parseDecimal(raw);
  if (!Number.isFinite(n) || n <= 0) {
    throw new FormError(key, 'Nombre positif attendu');
  }
  return n;
}

function date(values: Values, key: string): string | undefined {
  const raw = text(values, key);
  if (raw === undefined) {
    return undefined;
  }
  const iso = frToIso(raw);
  if (iso === null) {
    throw new FormError(key, 'Date invalide (JJ/MM/AAAA)');
  }
  return iso;
}

/** Vérifie les dates et champs numériques avant tout enregistrement. */
function checkCommon(values: Values): void {
  DATE_KEYS.forEach(key => date(values, key));
  if (!text(values, 'name')) {
    throw new FormError('name', 'Champ obligatoire');
  }
}

/**
 * Poids d'un sac de nourriture pour animaux : kg par défaut, lu dans le nom
 * s'il n'est pas saisi ; « 7,5 g » est refusé (le kg avait été oublié).
 */
function petWeight(
  values: Values,
  petFood: boolean,
): Pick<ItemAttributes, 'unitWeight' | 'unitWeightUnit'> {
  number(values, 'unitWeight');
  if (!petFood) {
    return {};
  }
  const weight = petBagWeight(values);
  if (
    text(values, 'unitWeight') !== undefined &&
    weight.unitWeight !== undefined &&
    isSuspectBagWeight(weight.unitWeight, weight.unitWeightUnit ?? 'g')
  ) {
    const shown = String(weight.unitWeight).replace('.', ',');
    throw new FormError(
      'unitWeight',
      `Un sac de ${shown} g ? Choisissez kg pour ${shown} kg.`,
    );
  }
  return weight;
}

export interface ItemDraft {
  input: ItemInput;
  /** Premier lot (création seulement). */
  lot: LotInput | null;
}

export function toItemDraft(
  category: ItemCategory,
  values: Values,
  isEdit: boolean,
): ItemDraft {
  checkCommon(values);
  const config = FORMS[category];
  // Champs à choix obligatoires (ex. catégorie d'un produit médical).
  for (const field of config.fields) {
    if (
      field.type === 'select' &&
      field.required &&
      (!field.visible || field.visible(values)) &&
      !text(values, field.key)
    ) {
      throw new FormError(field.key, 'Champ obligatoire');
    }
  }
  const chosen = config.units.find(x => x.value === values.unit);
  if (config.requireUnit && chosen === undefined) {
    throw new FormError('unit', 'Choisissez un conditionnement');
  }
  const unitOption = chosen ?? config.units[0];
  const recordType =
    category === 'weapon'
      ? values.recordType === 'accessory'
        ? 'accessory'
        : 'ammo'
      : undefined;
  const petFood =
    category === 'pets' &&
    PET_FOOD_SUBTYPES.includes(text(values, 'subtype') ?? '');
  const attributes: ItemAttributes = {
    countUnit: unitOption.countUnit,
    recordType,
    potability: text(values, 'potability') as ItemAttributes['potability'],
    treatment: text(values, 'treatment') as ItemAttributes['treatment'],
    treatedAt: WATER_TREATED(values) ? date(values, 'treatedAt') : undefined,
    checkedAt: date(values, 'checkedAt'),
    ...(category === 'pets'
      ? petWeight(values, petFood)
      : {
          unitWeight: number(values, 'unitWeight'),
          unitWeightUnit:
            text(values, 'unitWeight') !== undefined
              ? ((text(values, 'unitWeightUnit') ?? 'g') as 'g' | 'kg')
              : undefined,
        }),
    energyValue: number(values, 'energyValue'),
    energyBasis:
      text(values, 'energyValue') !== undefined
        ? ((text(values, 'energyBasis') ?? 'per100g') as
            | 'per100g'
            | 'perPortion')
        : undefined,
    storage: text(values, 'storage') as ItemAttributes['storage'],
    dateKind: text(values, 'dateKind') as ItemAttributes['dateKind'],
    // Ration (ancienne saisie) et animaux : seulement pour la nourriture
    // des animaux.
    dailyRation: petFood ? number(values, 'dailyRation') : undefined,
    forPets:
      petFood && text(values, 'forPets') !== 'all'
        ? text(values, 'forPets')
        : undefined,
    dosage: text(values, 'dosage'),
    lotNumber: text(values, 'lotNumber'),
    brandModel: text(values, 'brandModel'),
    condition: text(values, 'condition') as ItemAttributes['condition'],
    lastServiceAt: date(values, 'lastServiceAt'),
    nextServiceAt: date(values, 'nextServiceAt'),
    solarKind:
      values.subtype === 'solar'
        ? (text(values, 'solarKind') as ItemAttributes['solarKind'])
        : undefined,
    peakValue:
      values.subtype === 'solar' ? number(values, 'peakValue') : undefined,
    peakUnit:
      values.subtype === 'solar' && text(values, 'peakValue') !== undefined
        ? ((text(values, 'peakUnit') ?? 'W') as ItemAttributes['peakUnit'])
        : undefined,
    capacityValue: number(values, 'capacityValue'),
    // Compteur du filtre à eau (fiche du stock) : gardé tel quel.
    filteredLiters: number(values, 'filteredLiters'),
    filterSince: text(values, 'filterSince'),
    capacityUnit:
      text(values, 'capacityValue') !== undefined
        ? ((text(values, 'capacityUnit') ??
            'other') as ItemAttributes['capacityUnit'])
        : undefined,
    weightDims: text(values, 'weightDims'),
    // Combustibles seulement : usage et consommation par jour.
    fuelUse:
      category === 'power' && IS_FUEL(values)
        ? (text(values, 'fuelUse') as ItemAttributes['fuelUse'])
        : undefined,
    dailyUse:
      category === 'power' && IS_FUEL(values)
        ? number(values, 'dailyUse')
        : undefined,
  };
  const subtype =
    recordType === 'accessory'
      ? text(values, 'accessoryType')
      : text(values, 'subtype');

  let lot: LotInput | null = null;
  if (!isEdit) {
    const quantity = number(values, 'quantity');
    if (quantity === undefined) {
      throw new FormError(
        'quantity',
        config.integerQuantity ? 'Nombre obligatoire' : 'Quantité obligatoire',
      );
    }
    if (config.integerQuantity && !Number.isInteger(quantity)) {
      throw new FormError('quantity', 'Nombre entier attendu (ex. 3)');
    }
    lot = { quantity, expirationDate: date(values, 'expiry') ?? null };
  }
  const alertDays = text(values, 'alertDays');
  return {
    input: {
      name: text(values, 'name') ?? '',
      category,
      unit: unitOption.unit,
      location: text(values, 'location') ?? null,
      notes: text(values, 'notes') ?? null,
      minStock: number(values, 'minStock') ?? null,
      alertDays: alertDays === undefined ? null : Number(alertDays),
      caliber: category === 'weapon' ? text(values, 'caliber') ?? null : null,
      subtype: subtype ?? null,
      attributes,
      // Contenance : seulement pour les boîtes de munitions. Ailleurs, la
      // clé est omise pour garder une contenance déjà réglée (bidons).
      ...(recordType === 'ammo' && unitOption.countUnit === 'box'
        ? { packageSize: number(values, 'packageSize') ?? null }
        : {}),
      // Eau créée en « Nombre × Contenance » : la contenance d'un contenant
      // est gardée (« 4 bidons de 8 L », ajout par bidons).
      ...(category === 'water' &&
      !isEdit &&
      number(values, 'containerSize') !== undefined
        ? { packageSize: number(values, 'containerSize') ?? null }
        : {}),
    },
    lot,
  };
}

/** Nombre entier ≥ 0 (compteurs d'une arme manuelle). */
function count(values: Values, key: string): number | undefined {
  const raw = text(values, key);
  if (raw === undefined) {
    return undefined;
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    throw new FormError(key, 'Nombre entier attendu');
  }
  return n;
}

export function toWeaponInput(values: Values): WeaponInput {
  checkCommon(values);
  const common = {
    model: text(values, 'name') ?? '',
    serialNumber: text(values, 'serial') ?? null,
    notes: text(values, 'notes') ?? null,
  };
  const shared = {
    brandModel: text(values, 'brandModel'),
    condition: text(values, 'condition') as Weapon['attributes']['condition'],
    checkedAt: date(values, 'checkedAt'),
    location: text(values, 'location'),
  };
  if (values.recordType === 'manual') {
    return {
      ...common,
      kind: 'other',
      caliber: MANUAL_CALIBER,
      attributes: {
        ...shared,
        manualKind: (text(values, 'manualKind') ??
          'other') as Weapon['attributes']['manualKind'],
        drawWeight: number(values, 'drawWeight'),
        bladeLength: number(values, 'bladeLength'),
        projectiles: count(values, 'projectiles'),
        spareStrings: count(values, 'spareStrings'),
      },
    };
  }
  if (!text(values, 'caliber')) {
    throw new FormError('caliber', 'Champ obligatoire');
  }
  return {
    ...common,
    kind: (text(values, 'kind') ?? 'other') as WeaponKind,
    caliber: text(values, 'caliber') ?? '',
    attributes: shared,
  };
}

/** Valeurs de départ d'une fiche vide. */
export function initialValues(
  category: ItemCategory,
  recordType?: 'weapon' | 'ammo' | 'accessory' | 'manual',
): Values {
  return {
    // Unité à choisir soi-même quand la fiche l'exige (conditionnement).
    unit: FORMS[category].requireUnit ? '' : FORMS[category].units[0].value,
    ...(category === 'weapon' ? { recordType: recordType ?? 'weapon' } : {}),
  };
}

const fr = (iso: string | undefined | null) => (iso ? isoToFr(iso) : '');
const str = (n: number | null | undefined) =>
  n === null || n === undefined ? '' : String(n).replace('.', ',');

/** Valeurs d'une fiche à partir d'un article existant. */
export function valuesFromItem(item: InventoryItem): Values {
  const a = item.attributes;
  const accessory = a.recordType === 'accessory';
  return {
    recordType:
      item.category === 'weapon' ? (accessory ? 'accessory' : 'ammo') : '',
    name: item.name,
    unit: unitOptionFor(item.category, item.unit, a.countUnit),
    subtype: accessory ? '' : item.subtype ?? '',
    accessoryType: accessory ? item.subtype ?? '' : '',
    caliber: item.caliber ?? '',
    packageSize: str(item.packageSize),
    location: item.location ?? '',
    notes: item.notes ?? '',
    minStock: str(item.minStock),
    alertDays: item.alertDays === null ? '' : String(item.alertDays),
    potability: a.potability ?? '',
    treatment: a.treatment ?? '',
    treatedAt: fr(a.treatedAt),
    checkedAt: fr(a.checkedAt),
    unitWeight: str(a.unitWeight),
    filteredLiters: str(a.filteredLiters),
    filterSince: a.filterSince ?? '',
    unitWeightUnit: a.unitWeightUnit ?? (item.category === 'pets' ? 'kg' : 'g'),
    energyValue: str(a.energyValue),
    energyBasis: a.energyBasis ?? 'per100g',
    storage: a.storage ?? '',
    dateKind:
      item.category === 'food'
        ? a.dateKind ?? (isBestBefore(item) ? 'best_before' : '')
        : '',
    dailyRation: str(a.dailyRation),
    forPets: a.forPets ?? 'all',
    dosage: a.dosage ?? '',
    lotNumber: a.lotNumber ?? '',
    brandModel: a.brandModel ?? '',
    condition: a.condition ?? '',
    lastServiceAt: fr(a.lastServiceAt),
    nextServiceAt: fr(a.nextServiceAt),
    solarKind: a.solarKind ?? '',
    peakValue: str(a.peakValue),
    peakUnit: a.peakUnit ?? 'W',
    capacityValue: str(a.capacityValue),
    capacityUnit: a.capacityUnit ?? 'Wh',
    weightDims: a.weightDims ?? '',
    fuelUse: a.fuelUse ?? '',
    dailyUse: str(a.dailyUse),
  };
}

/** Valeurs d'une fiche à partir d'une arme existante. */
export function valuesFromWeapon(weapon: Weapon): Values {
  const a = weapon.attributes;
  if (a.manualKind !== undefined) {
    return {
      recordType: 'manual',
      unit: 'piece',
      name: weapon.model,
      manualKind: a.manualKind,
      drawWeight: str(a.drawWeight),
      bladeLength: str(a.bladeLength),
      projectiles: a.projectiles === undefined ? '' : String(a.projectiles),
      spareStrings: a.spareStrings === undefined ? '' : String(a.spareStrings),
      serial: weapon.serialNumber ?? '',
      notes: weapon.notes ?? '',
      brandModel: a.brandModel ?? '',
      condition: a.condition ?? '',
      checkedAt: fr(a.checkedAt),
      location: a.location ?? '',
    };
  }
  return {
    recordType: 'weapon',
    unit: 'piece',
    name: weapon.model,
    kind: weapon.kind,
    caliber: weapon.caliber,
    serial: weapon.serialNumber ?? '',
    notes: weapon.notes ?? '',
    brandModel: weapon.attributes.brandModel ?? '',
    condition: weapon.attributes.condition ?? '',
    checkedAt: fr(weapon.attributes.checkedAt),
    location: weapon.attributes.location ?? '',
  };
}

/** Champ de la fiche correspondant à une erreur du dépôt. */
export function formFieldFor(repoField: string): string {
  switch (repoField) {
    case 'model':
      return 'name';
    case 'serialNumber':
      return 'serial';
    case 'expirationDate':
      return 'expiry';
    default:
      return repoField;
  }
}
