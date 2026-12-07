import { prepareDatabase } from '../../src/db/connection';
import {
  InventoryRepository,
  isBestBefore,
  type ItemInput,
} from '../../src/inventory';
import { NodeSqliteDb } from '../db/sqlite';

const TODAY = '2026-12-07';

const CANNED: ItemInput = {
  name: 'Pois chiches',
  category: 'food',
  unit: 'unit',
  caloriesPerUnit: 350,
  subtype: 'canned',
};
const HAM: ItemInput = {
  name: 'Jambon sous vide',
  category: 'food',
  unit: 'unit',
  caloriesPerUnit: 300,
};

async function setup() {
  const db = new NodeSqliteDb();
  await prepareDatabase(db);
  let seq = 0;
  const repo = new InventoryRepository(db, {
    newId: () => `id-${++seq}`,
    today: () => TODAY,
  });
  return { db, repo };
}

describe('date de préférence (DDM) et date limite (DLC)', () => {
  it('déduit le type de date, sauf choix explicite', () => {
    const base = { category: 'food' as const, attributes: {} };
    expect(isBestBefore({ ...base, subtype: 'canned' })).toBe(true);
    expect(isBestBefore({ ...base, subtype: 'starch' })).toBe(true);
    expect(isBestBefore({ ...base, subtype: 'drink' })).toBe(false);
    expect(isBestBefore({ ...base, subtype: null })).toBe(false);
    expect(
      isBestBefore({
        ...base,
        subtype: null,
        attributes: { dateKind: 'best_before' },
      }),
    ).toBe(true);
    expect(
      isBestBefore({
        ...base,
        subtype: 'canned',
        attributes: { dateKind: 'use_by' },
      }),
    ).toBe(false);
    expect(
      isBestBefore({ category: 'medical', subtype: null, attributes: {} }),
    ).toBe(false);
  });

  it('garde une conserve à DDM dépassée dans le stock utilisable', async () => {
    const { repo } = await setup();
    await repo.createItem(CANNED, {
      quantity: 2,
      expirationDate: '2026-03-31',
    });
    await repo.createItem(HAM, { quantity: 1, expirationDate: '2026-11-30' });
    const items = await repo.listItems();
    const peas = items.find(i => i.name === 'Pois chiches')!;
    const ham = items.find(i => i.name === 'Jambon sous vide')!;
    expect(peas.usableQuantity).toBe(2);
    expect(peas.bestBefore).toBe(true);
    expect(peas.bestBeforePassed).toBe(true);
    expect(ham.usableQuantity).toBe(0);
    expect(ham.bestBeforePassed).toBe(false);
  });

  it('consomme la conserve dépassée et ne la jette pas avec les périmés', async () => {
    const { repo } = await setup();
    const peas = await repo.createItem(CANNED, {
      quantity: 2,
      expirationDate: '2026-03-31',
    });
    await repo.createItem(HAM, { quantity: 1, expirationDate: '2026-11-30' });
    const removed = await repo.discardExpired();
    expect(removed.map(l => l.quantity)).toEqual([1]);
    const result = await repo.consume(peas.id, 1);
    expect(result.remaining).toBe(1);
  });

  it('respecte le choix « jusqu’au » sur une conserve', async () => {
    const { repo } = await setup();
    await repo.createItem(
      { ...CANNED, attributes: { dateKind: 'use_by' } },
      { quantity: 2, expirationDate: '2026-03-31' },
    );
    const [peas] = await repo.listItems();
    expect(peas.usableQuantity).toBe(0);
    expect(peas.bestBefore).toBe(false);
  });
});
