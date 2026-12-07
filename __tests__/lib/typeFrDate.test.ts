import { frToIso, typeFrDate } from '../../src/lib/dates';

/** Simule la frappe chiffre par chiffre, comme sur le pavé numérique. */
function type(keys: string): string {
  let value = '';
  for (const k of keys) {
    value = typeFrDate(value, value + k);
  }
  return value;
}

describe('typeFrDate', () => {
  it('ajoute les barres pendant la frappe', () => {
    expect(type('1')).toBe('1');
    expect(type('15')).toBe('15');
    expect(type('150')).toBe('15/0');
    expect(type('1506')).toBe('15/06');
    expect(type('15062030')).toBe('15/06/2030');
    expect(frToIso(type('15062030'))).toBe('2030-06-15');
  });

  it('ignore les chiffres en trop et les autres caractères', () => {
    expect(type('150620301')).toBe('15/06/2030');
    expect(typeFrDate('', '15/06/2030')).toBe('15/06/2030');
    expect(typeFrDate('', '15.06.2030')).toBe('15/06/2030');
  });

  it('laisse effacer, barres comprises', () => {
    expect(typeFrDate('15/06', '15/0')).toBe('15/0');
    expect(typeFrDate('15/', '15')).toBe('15');
  });
});
