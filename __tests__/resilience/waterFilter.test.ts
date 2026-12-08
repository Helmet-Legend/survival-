import { prepareDatabase } from '../../src/db/connection';
import { InventoryRepository } from '../../src/inventory';
import {
  computeWaterTreatment,
  filterUsage,
  isWaterFilter,
  WATER_TREATMENT_SUBTYPE,
} from '../../src/resilience/reserves';
import { valuesFromItem, toItemDraft } from '../../src/ui/stockForms/mapping';
import { waterLines } from '../../src/ui/screens/WaterCard';
import { NodeSqliteDb } from '../db/sqlite';

const TODAY = '2026-12-08';

async function setup() {
  const db = new NodeSqliteDb();
  await prepareDatabase(db);
  return { db, repo: new InventoryRepository(db, { today: () => TODAY }) };
}

const filter = (filteredLiters?: number) => ({
  name: 'Paille filtrante',
  category: 'energy' as const,
  subtype: WATER_TREATMENT_SUBTYPE,
  attributes: {
    capacityValue: 1500,
    capacityUnit: 'L' as const,
    filteredLiters,
  },
});

describe('compteur du filtre à eau', () => {
  it('mesure l’usure : rien à faire, bientôt, à remplacer', () => {
    expect(filterUsage(filter(), 1)).toMatchObject({
      capacity: 1500,
      filtered: 0,
      left: 1500,
      state: 'ok',
    });
    expect(filterUsage(filter(1200), 1)).toMatchObject({
      left: 300,
      state: 'soon',
    });
    expect(filterUsage(filter(1500), 1)?.state).toBe('spent');
    expect(filterUsage(filter(1500), 2)?.state).toBe('ok');
  });

  it('distingue un filtre des pastilles', () => {
    expect(isWaterFilter(filter())).toBe(true);
    expect(isWaterFilter({ ...filter(), name: 'Pastilles Micropur' })).toBe(
      false,
    );
  });

  it('ne compte que ce que le filtre peut encore filtrer', async () => {
    const { repo } = await setup();
    await repo.createItem({ ...filter(1400), unit: 'unit' }, { quantity: 1 });
    let items = await repo.listItems({ bag: 'none' });
    expect(computeWaterTreatment(items, 300, 15)).toMatchObject({
      capacityLiters: 100,
      treatableLiters: 100,
      limitedBy: 'capacity',
    });
    const [item] = items;
    await repo.updateItem(item.id, {
      attributes: { ...item.attributes, filteredLiters: 1500 },
    });
    items = await repo.listItems({ bag: 'none' });
    expect(computeWaterTreatment(items, 300, 15)).toMatchObject({
      capacityLiters: 0,
      hasTreatment: false,
    });
  });

  it('garde le compteur quand on modifie la fiche', async () => {
    const { repo } = await setup();
    const item = await repo.createItem(
      {
        ...filter(320),
        unit: 'unit',
        attributes: { ...filter(320).attributes, filterSince: '2026-03-12' },
      },
      { quantity: 1 },
    );
    const draft = toItemDraft('energy', valuesFromItem(item), true);
    expect(draft.input.attributes).toMatchObject({
      filteredLiters: 320,
      filterSince: '2026-03-12',
    });
  });
});

describe('détail de l’eau sur l’accueil', () => {
  const base = {
    potable: 69,
    potableDays: 4,
    members: 5,
    dailyNeed: 15,
    targetDays: 14,
  };
  const report = (raw: number, capacity: number) => ({
    capacityLiters: capacity,
    rawLiters: raw,
    treatableLiters: Math.min(raw, capacity),
    extraDays: Math.floor(Math.min(raw, capacity) / 15),
    limitedBy: 'water' as const,
    unknown: [],
    hasTreatment: capacity > 0,
  });

  it('affiche seulement l’eau potable sans filtre ni eau à filtrer', () => {
    const { lines, total } = waterLines({ ...base, treatment: report(0, 0) });
    expect(lines.map(l => l.id)).toEqual(['potable']);
    expect(lines[0].value).toBe('4 jours');
    expect(total).toBeNull();
  });

  it('ajoute l’eau à filtrer, le filtre et le total', () => {
    const { lines, total } = waterLines({
      ...base,
      treatment: report(120, 1500),
    });
    expect(lines.map(l => [l.id, l.value.replace(/\s/g, ' ')])).toEqual([
      ['potable', '4 jours'],
      ['raw', '+ 8 jours'],
      ['filter', '1 380 L'],
    ]);
    expect(total).toBe('12 jours');
  });

  it('signale l’eau à filtrer sans moyen de la traiter', () => {
    const { lines } = waterLines({ ...base, treatment: report(120, 0) });
    expect(lines[1]).toMatchObject({ id: 'raw', value: '120 L' });
    expect(lines[1].text).toMatch(/aucun filtre/);
  });
});
