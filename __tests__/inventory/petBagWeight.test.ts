import { petFoodDays, weightFromName } from '../../src/inventory/petFood';
import { FormError, toItemDraft } from '../../src/ui/stockForms/mapping';

const bag = (unitWeight: number, unitWeightUnit: 'g' | 'kg') => ({
  category: 'pets' as const,
  subtype: 'food',
  unit: 'unit' as const,
  attributes: { dailyRation: 250, unitWeight, unitWeightUnit },
});

const values = (extra: Record<string, string>) => ({
  subtype: 'food',
  name: 'Friskies 7,5 kg',
  unit: 'package',
  quantity: '2',
  ...extra,
});

describe('poids des sacs de croquettes', () => {
  it('lit le poids dans le nom', () => {
    expect(weightFromName('Friskies 7,5 kg')).toEqual({
      value: 7.5,
      unit: 'kg',
    });
    expect(weightFromName('Pâtée 400g')).toEqual({ value: 400, unit: 'g' });
    expect(weightFromName('Croquettes chien')).toBeNull();
  });

  it('compte une ancienne saisie « 7,5 g » comme 7,5 kg', () => {
    expect(petFoodDays(bag(7.5, 'g'), 2, [])).toBe(60);
    expect(petFoodDays(bag(7.5, 'kg'), 2, [])).toBe(60);
    expect(petFoodDays(bag(400, 'g'), 2, [])).toBe(3);
  });

  it('enregistre en kg par défaut, ou d’après le nom', () => {
    const typed = toItemDraft('pets', values({ unitWeight: '7,5' }), false);
    expect(typed.input.attributes).toMatchObject({
      unitWeight: 7.5,
      unitWeightUnit: 'kg',
    });
    const named = toItemDraft('pets', values({}), false);
    expect(named.input.attributes).toMatchObject({
      unitWeight: 7.5,
      unitWeightUnit: 'kg',
    });
  });

  it('refuse un sac de 7,5 g', () => {
    expect(() =>
      toItemDraft(
        'pets',
        values({ unitWeight: '7,5', unitWeightUnit: 'g' }),
        false,
      ),
    ).toThrow(FormError);
  });
});
